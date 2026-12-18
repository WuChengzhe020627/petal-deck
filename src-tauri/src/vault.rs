//! Portable snapshots. The live SQLite file stays open, including on Windows.
use crate::db::{rebuild_index, AppConfig, DbState};
use rusqlite::{
    config::DbConfig, params_from_iter, types::ValueRef, Connection, OpenFlags, OptionalExtension,
    MAIN_DB,
};
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};
use tempfile::{tempdir_in, NamedTempFile};
use uuid::Uuid;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type CommandResult<T> = std::result::Result<T, String>;

const MAX_ENTRIES: usize = 100_000;
const MAX_BYTES: u64 = 32 * 1024 * 1024 * 1024;
const MAX_CONFIG: u64 = 4 * 1024 * 1024;
const FILES: &str = "files";
const CONFIG: &str = "config.json";
const DATABASE: &str = "petal.db";
const TABLES: &[&str] = &[
    "spaces",
    "pages",
    "cards",
    "assets",
    "chunks",
    "chat_sessions",
    "chat_messages",
];

fn require(valid: bool) -> Result<()> {
    if !valid {
        return Err("Invalid or incompatible vault".into());
    }
    Ok(())
}

fn is_zip(path: &Path) -> bool {
    path.extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("zip"))
}

// Admit only the flat paths produced by store_asset, including on Windows
// where a colon, backslash or trailing dot can have a special meaning.
pub(crate) fn asset_id(name: &str) -> Option<&str> {
    let (id, ext) = name.strip_prefix("files/")?.split_once('.')?;
    let uuid = Uuid::parse_str(id).ok()?;
    (uuid.to_string() == id && !ext.is_empty() && ext.bytes().all(|b| b.is_ascii_alphanumeric()))
        .then_some(id)
}

impl DbState {
    fn backups_dir(&self) -> Result<PathBuf> {
        let path = self.data_dir.join("backups");
        fs::create_dir_all(&path)?;
        require(fs::symlink_metadata(&path)?.is_dir())?;
        Ok(path)
    }

    pub fn list_backups(&self) -> CommandResult<Vec<String>> {
        let list = || -> Result<Vec<String>> {
            let mut names = Vec::new();
            for entry in fs::read_dir(self.backups_dir()?)? {
                let entry = entry?;
                if entry.file_type()?.is_file() && is_zip(&entry.path()) {
                    if let Ok(name) = entry.file_name().into_string() {
                        names.push(name);
                    }
                }
            }
            names.sort_unstable_by(|a, b| b.cmp(a));
            Ok(names)
        };
        list().map_err(|e| e.to_string())
    }

    pub fn export_vault(&self, include_key: bool) -> CommandResult<String> {
        self.write_archive(include_key).map_err(|e| e.to_string())
    }

    fn write_archive(&self, include_key: bool) -> Result<String> {
        let backups = self.backups_dir()?;
        let stage = tempdir_in(&self.data_dir)?;
        let db_path = stage.path().join(DATABASE);
        // Asset and config writers share the same lock. SQLite's online backup
        // includes committed WAL pages without copying the WAL or SHM files.
        let conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        conn.backup(MAIN_DB, &db_path, None)?;
        // A system editor can have changed a document's size since ingestion.
        // Refresh the snapshot, and fail export if any tracked file is missing.
        let mut snapshot = Connection::open(&db_path)?;
        snapshot.execute_batch("PRAGMA journal_mode = DELETE")?;
        let tx = snapshot.transaction()?;
        validate_content(&tx, &self.data_dir, true)?;
        tx.commit()?;
        snapshot.close().map_err(|(_, error)| error)?;
        let mut config = serde_json::to_value(self.load_config()?)?;
        if !include_key {
            config
                .as_object_mut()
                .ok_or("Invalid config")?
                .remove("openrouterApiKey");
        }
        let config = serde_json::to_vec_pretty(&config)?;
        let mut remaining = MAX_BYTES;
        require(config.len() as u64 <= MAX_CONFIG)?;
        remaining -= config.len() as u64;
        let tmp = NamedTempFile::new_in(&backups)?;
        let mut zip = ZipWriter::new(tmp);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file(CONFIG, options)?;
        zip.write_all(&config)?;
        zip.add_directory("files/", options)?;
        let mut files = vec![(DATABASE.to_owned(), db_path)];
        for entry in fs::read_dir(&self.files_dir)? {
            let entry = entry?;
            let name = format!("files/{}", entry.file_name().to_string_lossy());
            // Ignore OS metadata like .DS_Store and unrelated local files.
            if asset_id(&name).is_some() {
                require(entry.file_type()?.is_file() && files.len() + 2 < MAX_ENTRIES)?;
                files.push((name, entry.path()));
            }
        }
        for (name, path) in files {
            let mut file = File::open(path)?;
            let size = file.metadata()?.len();
            require(size <= remaining)?;
            remaining -= size;
            zip.start_file(name, options.large_file(size >= u32::MAX as u64))?;
            require(io::copy(&mut file, &mut zip)? == size)?;
        }
        let stamp: String = conn.query_row(
            "SELECT strftime('%Y-%m-%d-%H%M%S', 'now', 'localtime')",
            [],
            |row| row.get(0),
        )?;
        let name = format!("PetalDeck-{stamp}-{}.zip", &Uuid::new_v4().to_string()[..8]);
        let archive = zip.finish()?;
        archive.as_file().sync_all()?;
        archive.persist_noclobber(backups.join(&name))?;
        Ok(name)
    }

    pub fn import_vault(&self, path: &str) -> CommandResult<()> {
        let open = || -> Result<File> {
            let path = Path::new(path.trim().trim_matches('"'));
            require(is_zip(path))?;
            let file = if path.is_absolute() {
                path.to_path_buf()
            } else {
                require(path.file_name() == Some(path.as_os_str()))?;
                self.backups_dir()?.join(path)
            };
            require(fs::symlink_metadata(&file)?.is_file())?;
            Ok(File::open(file)?)
        };
        open()
            .and_then(|file| self.read_archive(file))
            .map_err(|e| e.to_string())
    }

    pub fn import_vault_bytes(&self, bytes: &[u8]) -> CommandResult<()> {
        self.read_archive(Cursor::new(bytes))
            .map_err(|e| e.to_string())
    }

    fn read_archive(&self, input: impl Read + Seek) -> Result<()> {
        let stage = tempdir_in(&self.data_dir)?;
        let root = stage.path();
        unpack(input, root)?;
        let mut conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        recover(&conn, &self.data_dir)?;
        let source = open_snapshot(&root.join(DATABASE), &conn)?;
        let path = root.join(CONFIG);
        let mut config: AppConfig = if path.exists() {
            serde_json::from_slice(&fs::read(&path)?)?
        } else {
            self.load_config()?
        };
        if config.openrouter_api_key.is_empty() {
            config.openrouter_api_key = self.load_config()?.openrouter_api_key;
        }
        config.sidebar_width = config.sidebar_width.clamp(196, 340);
        config.ai_panel_width = config.ai_panel_width.clamp(300, 540);
        if !matches!(config.close_behavior.as_str(), "ask" | "minimize" | "quit") {
            config.close_behavior = AppConfig::default().close_behavior;
        }
        fs::write(path, serde_json::to_vec_pretty(&config)?)?;

        // A small durable journal pairs the file swaps with the SQLite commit.
        // Interruption before commit leaves the original files recoverable.
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO vault_restore (id, committed) VALUES (?1, 0)",
            [&id],
        )?;
        let mut install = || -> Result<()> {
            let tx = conn.transaction()?;
            replace_rows(&source, &tx)?;
            // Restores copy rows only. Read the pitch from the source archive
            // even when the live database has already upgraded its grid.
            let version = source.pragma_query_value(None, "user_version", |r| r.get(0))?;
            crate::db::upgrade_grid(&tx, version)?;
            validate_content(&tx, root, false)?;
            rebuild_index(&tx, root)?;
            tx.execute("UPDATE vault_restore SET committed = 1", [])?;

            let old = self.data_dir.join(format!(".restore-{id}"));
            fs::create_dir(&old)?;
            for name in [FILES, CONFIG] {
                let current = self.data_dir.join(name);
                fs::rename(&current, old.join(name))?;
                fs::rename(root.join(name), current)?;
            }
            tx.commit()?;
            Ok(())
        };
        let result = install();
        let cleanup = recover(&conn, &self.data_dir);
        // After a successful commit the UI must reload the new workspace
        // even if journal cleanup has to be retried on next launch.
        if result.is_err() {
            cleanup?;
        }
        result
    }
}

pub(crate) fn recover(conn: &Connection, root: &Path) -> CommandResult<()> {
    finish_restore(conn, root).map_err(|e| e.to_string())
}

fn finish_restore(conn: &Connection, root: &Path) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS vault_restore (
            id TEXT PRIMARY KEY, committed INTEGER NOT NULL
        )",
    )?;
    let pending = conn
        .query_row("SELECT id, committed FROM vault_restore", [], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?))
        })
        .optional()?;
    let Some((id, committed)) = pending else {
        return Ok(());
    };
    let old = root.join(format!(".restore-{}", Uuid::parse_str(&id)?));
    if !committed {
        for name in [FILES, CONFIG] {
            let original = old.join(name);
            if original.try_exists()? {
                let current = root.join(name);
                if current.try_exists()? {
                    fs::rename(&current, old.join(format!("discard-{name}")))?;
                }
                fs::rename(original, current)?;
            }
        }
    }
    conn.execute("DELETE FROM vault_restore WHERE id=?1", [id])?;
    // A file open in another Windows process can delay cleanup, but cannot
    // invalidate a completed restore or overwrite the newly restored files.
    let _ = fs::remove_dir_all(old);
    Ok(())
}

fn unpack(input: impl Read + Seek, root: &Path) -> Result<()> {
    fs::create_dir(root.join(FILES))?;
    let mut archive = ZipArchive::new(input)?;
    require(archive.len() <= MAX_ENTRIES && !archive.has_overlapping_entries()?)?;
    let mut remaining = MAX_BYTES;
    for i in 0..archive.len() {
        let entry = archive.by_index(i)?;
        let name = entry.name()?.into_owned();
        let size = entry.size();
        if name == "files/" && entry.is_dir() && size == 0 && !entry.is_symlink() {
            continue;
        }
        require(entry.is_file() && size <= remaining)?;
        require(
            name == DATABASE || (name == CONFIG && size <= MAX_CONFIG) || asset_id(&name).is_some(),
        )?;
        remaining -= size;
        let mut out = File::create_new(root.join(name))?;
        require(io::copy(&mut entry.take(size + 1), &mut out)? == size)?;
    }
    Ok(())
}

// Treat the imported database as a read-only data source. Reject unexpected
// schema objects before integrity_check, including views and triggers. Never
// attach an imported schema to the live connection or use its SQL to migrate.
fn open_snapshot(path: &Path, live: &Connection) -> Result<Connection> {
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_VIEW, false)?;
    let schema = |conn: &Connection| -> rusqlite::Result<Vec<(String, String, String)>> {
        conn.prepare("SELECT type, name, coalesce(sql, '') FROM sqlite_schema ORDER BY name, type")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect()
    };
    require(schema(&source)? == schema(live)?)?;
    require(source.query_row("PRAGMA integrity_check(1)", [], |r| r.get::<_, String>(0))? == "ok")?;
    Ok(source)
}

// Only copy application rows into the installed schema. Keep the restore
// journal local and rebuild all derived FTS5 data from the validated rows.
fn replace_rows(source: &Connection, tx: &Connection) -> Result<()> {
    for name in TABLES.iter().rev() {
        tx.execute(&format!("DELETE FROM {name}"), [])?;
    }
    for name in TABLES {
        let types = tx
            .prepare(&format!("PRAGMA table_info({name})"))?
            .query_map([], |r| r.get::<_, String>(2))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut select = source.prepare(&format!("SELECT * FROM {name}"))?;
        require(select.column_count() == types.len())?;
        let marks = vec!["?"; types.len()].join(",");
        let mut insert = tx.prepare(&format!("INSERT INTO {name} VALUES ({marks})"))?;
        let mut rows = select.query([])?;
        while let Some(row) = rows.next()? {
            let mut values = Vec::with_capacity(types.len());
            for (i, column) in types.iter().enumerate() {
                let value = row.get_ref(i)?;
                require(match (column.as_str(), value) {
                    ("TEXT", ValueRef::Text(bytes)) => {
                        let text = std::str::from_utf8(bytes)?;
                        i != 0 || !text.is_empty()
                    }
                    ("INTEGER", ValueRef::Integer(_)) | ("BLOB", ValueRef::Blob(_)) => true,
                    (_, ValueRef::Null) => i != 0,
                    _ => false,
                })?;
                values.push(rusqlite::types::ToSqlOutput::Borrowed(value));
            }
            insert.execute(params_from_iter(values))?;
        }
    }
    Ok(())
}

fn validate_content(conn: &Connection, root: &Path, exporting: bool) -> Result<()> {
    require(fs::symlink_metadata(root.join(FILES))?.is_dir())?;
    // A workspace always has at least one Space and one Page per Space.
    // Reject an empty or partial backup instead of reseeding on next launch.
    require(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM spaces) AND NOT EXISTS(
            SELECT 1 FROM spaces s WHERE NOT EXISTS(SELECT 1 FROM pages p WHERE p.space_id=s.id)
         )",
        [],
        |row| row.get::<_, bool>(0),
    )?)?;
    let mut stmt = conn.prepare("SELECT id, rel_path, size_bytes FROM assets")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let rel: String = row.get(1)?;
        require(asset_id(&rel) == Some(&id))?;
        let file = fs::symlink_metadata(root.join(rel))?;
        require(file.is_file())?;
        let size = i64::try_from(file.len())?;
        if size != row.get::<_, i64>(2)? {
            require(exporting)?;
            conn.execute("UPDATE assets SET size_bytes=?1 WHERE id=?2", (size, &id))?;
        }
    }
    require(!conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM cards WHERE x < 0 OR y < 0 OR w <= 0
         OR h <= 0 OR x + w > 12 OR show_title NOT IN (0, 1))",
        [],
        |r| r.get::<_, bool>(0),
    )?)?;
    let mut cards = conn.prepare("SELECT type, data_json FROM cards")?;
    let mut rows = cards.query([])?;
    while let Some(row) = rows.next()? {
        let kind: String = row.get(0)?;
        let data: Value = serde_json::from_str(row.get_ref(1)?.as_str()?)?;
        require(valid_card(&kind, &data))?;
    }
    Ok(())
}

fn valid_card(kind: &str, data: &Value) -> bool {
    fn strings(v: &Value, fields: &[&str]) -> bool {
        fields.iter().all(|key| v[*key].is_string())
    }
    fn items(list: &Value, test: impl Fn(&Value) -> bool) -> bool {
        let Some(rows) = list.as_array() else {
            return false;
        };
        let mut keys = HashSet::new();
        rows.iter().all(|v| {
            v["id"]
                .as_str()
                .is_some_and(|id| !id.is_empty() && keys.insert(id))
                && test(v)
        })
    }
    match kind {
        "note" => data["html"].is_string(),
        "metric" => strings(data, &["value", "label", "caption", "citation"]),
        "bookmark" => strings(data, &["title", "note", "url"]),
        "timeline" => items(&data["events"], |v| {
            strings(v, &["date", "title", "detail"])
        }),
        "accordion" => items(&data["entries"], |v| {
            strings(v, &["category", "title", "detail", "source"])
        }),
        "directory" => items(&data["entries"], |v| {
            v["primary"].is_string()
                && ["label", "secondary", "tag"]
                    .iter()
                    .all(|k| v.get(*k).is_none_or(Value::is_string))
        }),
        "table" => {
            items(&data["columns"], |v| {
                v["label"].is_string()
                    && matches!(v["kind"].as_str(), Some("text" | "mono" | "status"))
            }) && items(&data["rows"], |v| {
                v["cells"]
                    .as_object()
                    .is_some_and(|c| c.values().all(Value::is_string))
            })
        }
        "flowchart" => {
            let Some(nodes) = data["nodes"].as_array() else {
                return false;
            };
            let ids: HashSet<_> = nodes.iter().filter_map(|v| v["id"].as_str()).collect();
            items(&data["nodes"], |v| {
                strings(v, &["label", "tint"]) && v["x"].is_number() && v["y"].is_number()
            }) && items(&data["edges"], |v| {
                strings(v, &["label", "source", "target"])
                    && v["source"].as_str().is_some_and(|id| ids.contains(id))
                    && v["target"].as_str().is_some_and(|id| ids.contains(id))
                    && v["bidirectional"].is_boolean()
                    && v["dashed"].is_boolean()
            })
        }
        "media" => items(&data["items"], |v| {
            // M1 could leave an attachment label in a duplicated card after
            // deleting the original file. Only live asset rows require bytes.
            strings(v, &["name", "mimeType"])
                && v["sizeBytes"].is_u64()
                && v.get("assetId").is_none_or(Value::is_string)
                && v.get("previewUrl")
                    .is_none_or(|url| url.as_str().is_some_and(|s| s.starts_with("data:image/")))
        }),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    fn seed(db: &DbState) -> Result<String> {
        let conn = db.conn.lock().unwrap();
        conn.execute_batch("
            INSERT INTO spaces(id,name,created_at,updated_at) VALUES ('s','Archive',1,1);
            INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES ('p','s','Research',1,1);
            INSERT INTO chat_sessions(id,title,space_id,created_at,updated_at) VALUES ('a','Session','s',1,1);
            INSERT INTO chat_messages(id,session_id,role,content,created_at) VALUES ('b','a','user','Question',1);
            INSERT INTO chunks(id,space_id,page_id,content,embedding_blob,updated_at) VALUES ('e','s','p','Text',X'0123',1);
        ")?;
        let id = Uuid::new_v4().to_string();
        let name = format!("files/{id}.txt");
        let data = json!({"items":[{
            "id":id, "assetId":id, "name":"notes.txt", "mimeType":"text/plain",
            "sizeBytes":1, "createdAt":1, "absPath":"C:/old/location.txt"
        }]});
        conn.execute(
            "INSERT INTO cards(id,page_id,type,data_json,created_at,updated_at)
             VALUES('c','p','media',?1,1,1)",
            [data.to_string()],
        )?;
        conn.execute(
            "INSERT INTO assets VALUES(?1,'s','p','c','notes.txt','text/plain',?2,'',1,1)",
            [&id, &name],
        )?;
        fs::write(db.data_dir.join(&name), "archived document")?;
        db.save_config(&AppConfig {
            openrouter_api_key: "source-only".into(),
            sidebar_width: 270,
            ..AppConfig::default()
        })?;
        Ok(name)
    }

    #[test]
    fn portable_wal_snapshot_preserves_files_history_and_key_preference() -> Result<()> {
        let a = tempdir()?;
        let b = tempdir()?;
        let source = DbState::initialize(a.path().into())?;
        let dest = DbState::initialize(b.path().into())?;
        let rel = seed(&source)?;
        dest.save_config(&AppConfig {
            openrouter_api_key: "local-only".into(),
            ..AppConfig::default()
        })?;
        let name = source.export_vault(false)?;
        assert_eq!(source.list_backups()?, std::slice::from_ref(&name));
        let path = source.backups_dir()?.join(&name);
        let bytes = fs::read(&path)?;
        let mut archive = ZipArchive::new(Cursor::new(&bytes))?;
        let mut json = String::new();
        archive.by_name(CONFIG)?.read_to_string(&mut json)?;
        assert!(!json.contains("openrouterApiKey") && !json.contains("source-only"));
        assert_eq!(archive.len(), 4);

        dest.import_vault(&format!("\"{}\"", path.display()))?;
        let snap = dest.load_workspace()?;
        assert_eq!(snap.config.openrouter_api_key, "local-only");
        assert_eq!(snap.config.sidebar_width, 270);
        assert_eq!(snap.spaces[0].name, "Archive");
        assert_eq!(
            fs::read_to_string(b.path().join(&rel))?,
            "archived document"
        );
        assert_eq!(snap.assets[0].size_bytes, 17);
        assert_eq!(dest.search_cards("chived")?, ["c"]);
        assert!(!snap.cards[0].data.to_string().contains("C:/old"));
        {
            let conn = dest.conn.lock().unwrap();
            let text: String =
                conn.query_row("SELECT content FROM chat_messages", [], |r| r.get(0))?;
            let blob: Vec<u8> =
                conn.query_row("SELECT embedding_blob FROM chunks", [], |r| r.get(0))?;
            assert_eq!(text, "Question");
            assert_eq!(blob, [1, 35]);
        }

        // The drag-and-drop path can explicitly replace the key. Local
        // backups remain available after importing by filename as well.
        let explicit = source.export_vault(true)?;
        dest.import_vault_bytes(&fs::read(source.backups_dir()?.join(explicit))?)?;
        assert_eq!(dest.load_config()?.openrouter_api_key, "source-only");
        source.import_vault(&name)?;
        assert_eq!(source.list_backups()?.len(), 2);
        assert!(source.import_vault(&format!("backups/../{name}")).is_err());
        Ok(())
    }

    fn archive(files: &[(&str, &[u8])]) -> Result<Vec<u8>> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for &(name, contents) in files {
            zip.start_file(name, SimpleFileOptions::default())?;
            zip.write_all(contents)?;
        }
        Ok(zip.finish()?.into_inner())
    }

    #[test]
    fn mixed_card_backup_rebuilds_search_without_reserializing_content() -> Result<()> {
        let root = tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        seed(&db)?;
        let cards = json!({
            "note": {"html":"<p>local <em>search</em></p>"},
            "table": {"columns":[{"id":"x","label":"Owner","kind":"text"}],"rows":[{"id":"r","cells":{"x":"Alex"}}]},
            "directory": {"entries":[{"id":"d","primary":"Reviewers","tag":"Team"}]},
            "flowchart": {
                "nodes":[{"id":"n","x":0,"y":0.5,"label":"Draft","tint":"#34375F"},
                         {"id":"m","x":190,"y":35,"label":"Review","tint":"sage"}],
                "edges":[{"id":"e","source":"n","target":"m","label":"Discuss","bidirectional":true,"dashed":true}]
            },
            "timeline": {"events":[{"id":"t","date":"Q1","title":"Launch","detail":"Notes"}]},
            "accordion": {"entries":[{"id":"a","category":"Plan","title":"Budget","detail":"Limits","source":""}]},
            "metric": {"value":"42","label":"Views","caption":"Today","citation":"Report"},
            "bookmark": {"title":"Reference","url":"https://example.org","note":"Docs"}
        });
        for (kind, data) in cards.as_object().unwrap() {
            db.conn.lock().unwrap().execute(
                "INSERT INTO cards(id,page_id,type,data_json,created_at,updated_at)
                 VALUES(?1,'p',?1,?2,1,1)",
                (kind, data.to_string()),
            )?;
        }
        let name = db.export_vault(false)?;
        db.delete_space("s")?;
        db.import_vault(&name)?;
        let restored = db.load_workspace()?;
        assert_eq!(restored.cards.len(), 9);
        for card in restored.cards.iter().filter(|c| c.card_type != "media") {
            assert_eq!(card.data, cards[&card.card_type]);
        }
        assert_eq!(db.search_cards("Discuss")?, ["flowchart"]);
        assert_eq!(db.search_cards("local search")?, ["note"]);
        Ok(())
    }

    #[test]
    fn rejects_unsafe_zip_bad_schema_and_invalid_rows_without_replacing_data() -> Result<()> {
        let root = tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        let rel = seed(&db)?;
        for name in [
            "../config.json",
            "files/../petal.db",
            "files/not-a-uuid.exe",
            "/abs",
        ] {
            assert!(db.import_vault_bytes(&archive(&[(name, b"x")])?).is_err());
        }
        let path = root.path().join("modified.db");
        db.conn.lock().unwrap().backup(MAIN_DB, &path, None)?;
        let invalid_backup = || -> Result<Vec<u8>> {
            let content = fs::read(&path)?;
            archive(&[(DATABASE, &content)])
        };
        // The DB still references a file missing from this archive.
        assert!(db.import_vault_bytes(&invalid_backup()?).is_err());
        Connection::open(&path)?.execute_batch(
            "DELETE FROM assets; UPDATE cards SET type='timeline', data_json='{}';",
        )?;
        assert!(db.import_vault_bytes(&invalid_backup()?).is_err());
        Connection::open(&path)?.execute_batch(
            "DELETE FROM cards;
             CREATE TRIGGER unexpected AFTER DELETE ON pages BEGIN DELETE FROM spaces; END;",
        )?;
        assert!(db.import_vault_bytes(&invalid_backup()?).is_err());
        assert_eq!(db.load_workspace()?.cards[0].id, "c");
        assert_eq!(db.load_config()?.openrouter_api_key, "source-only");
        assert_eq!(
            fs::read_to_string(root.path().join(&rel))?,
            "archived document"
        );
        Ok(())
    }

    #[test]
    fn startup_recovers_interrupted_file_swaps_on_both_sides_of_commit() -> Result<()> {
        for committed in [false, true] {
            let root = tempdir()?;
            let db = DbState::initialize(root.path().into())?;
            let id = Uuid::new_v4().to_string();
            db.conn
                .lock()
                .unwrap()
                .execute("INSERT INTO vault_restore VALUES(?1, ?2)", (&id, committed))?;
            let old = root.path().join(format!(".restore-{id}"));
            fs::create_dir(&old)?;
            fs::write(db.files_dir.join("test"), "old")?;
            fs::rename(&db.files_dir, old.join(FILES))?;
            fs::rename(&db.config_path, old.join(CONFIG))?;
            fs::create_dir(&db.files_dir)?;
            fs::write(db.files_dir.join("test"), "new")?;
            db.save_config(&AppConfig {
                sidebar_width: 300,
                ..AppConfig::default()
            })?;
            drop(db);
            let reopened = DbState::initialize(root.path().into())?;
            assert_eq!(
                fs::read_to_string(reopened.files_dir.join("test"))?,
                if committed { "new" } else { "old" }
            );
            assert_eq!(
                reopened.load_config()?.sidebar_width,
                if committed { 300 } else { 236 }
            );
            assert!(!old.exists());
        }
        Ok(())
    }
}
