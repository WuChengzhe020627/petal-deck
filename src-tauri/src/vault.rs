//! Portable snapshots. The live SQLite file stays open, including on Windows.
use crate::db::{config_file, rebuild_index, AppConfig, DbState};
use rusqlite::{
    config::DbConfig, params_from_iter, types::ValueRef, Connection, OpenFlags, OptionalExtension,
    MAIN_DB,
};
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};
use tempfile::{NamedTempFile, TempDir};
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

fn staging_dir(root: &Path) -> io::Result<TempDir> {
    let mut builder = tempfile::Builder::new();
    builder.prefix(".vault-");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(fs::Permissions::from_mode(0o700));
    }
    builder.tempdir_in(root)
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

    pub fn backup_to_reveal(&self, name: &str) -> CommandResult<PathBuf> {
        // Only direct, regular ZIP entries from the managed backups directory.
        if !self.list_backups()?.iter().any(|n| n == name) {
            return Err("Backup not found".into());
        }
        Ok(self.data_dir.join("backups").join(name))
    }

    pub fn export_vault(&self, include_key: bool) -> CommandResult<String> {
        self.write_archive(include_key).map_err(|e| e.to_string())
    }

    fn write_archive(&self, include_key: bool) -> Result<String> {
        let backups = self.backups_dir()?;
        let stage = staging_dir(&self.data_dir)?;
        let db_path = stage.path().join(DATABASE);
        // Asset and config writers share the same lock. SQLite's online backup
        // includes committed WAL pages without copying the WAL or SHM files.
        let conn = self.lock_connection()?;
        conn.backup(MAIN_DB, &db_path, None)?;
        // A system editor can have changed a document's size since ingestion.
        // Refresh the snapshot, and fail export if any tracked file is missing.
        let mut snapshot = Connection::open(&db_path)?;
        snapshot.execute_batch("PRAGMA journal_mode = DELETE")?;
        let tx = snapshot.transaction()?;
        let tracked = validate_content(&tx, &self.data_dir, true)?;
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
        // Write exactly the snapshot manifest. A directory rescan could leak
        // untracked files or silently omit a document deleted during export.
        let database = (DATABASE.to_owned(), fs::metadata(&db_path)?);
        for (name, expected) in std::iter::once(database).chain(tracked) {
            let path = if name == DATABASE {
                db_path.clone()
            } else {
                require(fs::symlink_metadata(&self.files_dir)?.is_dir())?;
                self.data_dir.join(&name)
            };
            let check = |meta: fs::Metadata| {
                require(
                    meta.is_file()
                        && meta.len() == expected.len()
                        && meta.modified().ok() == expected.modified().ok(),
                )
            };
            check(export_file(&conn, &name, fs::symlink_metadata(&path))?)?;
            let mut file = export_file(&conn, &name, File::open(&path))?;
            check(file.metadata()?)?;
            let size = expected.len();
            require(size <= remaining)?;
            remaining -= size;
            zip.start_file(&name, options.large_file(size >= u32::MAX as u64))?;
            require(io::copy(&mut Read::by_ref(&mut file).take(size + 1), &mut zip)? == size)?;
            check(file.metadata()?)?;
            check(export_file(&conn, &name, fs::symlink_metadata(path))?)?;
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
        let stage = staging_dir(&self.data_dir)?;
        let root = stage.path();
        unpack(input, root)?;
        let mut conn = self.lock_connection()?;
        recover(&conn, &self.data_dir)?;
        let source = open_snapshot(&root.join(DATABASE), &conn)?;
        let path = root.join(CONFIG);
        let local = self.load_config()?;
        let mut config: AppConfig = if path.exists() {
            serde_json::from_slice(&fs::read(&path)?)?
        } else {
            local.clone()
        };
        // A backup cannot grant consent to send local text for embeddings.
        config.semantic_search = local.semantic_search;
        if config.openrouter_api_key.is_empty() {
            config.openrouter_api_key = local.openrouter_api_key;
        }
        config.sidebar_width = config.sidebar_width.clamp(196, 340);
        config.ai_panel_width = config.ai_panel_width.clamp(300, 540);
        if !matches!(config.close_behavior.as_str(), "ask" | "minimize" | "quit") {
            config.close_behavior = AppConfig::default().close_behavior;
        }
        config_file::write(&path, &config)?;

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
            let version: i64 = source
                .db
                .pragma_query_value(None, "user_version", |r| r.get(0))?;
            // M1 could lose the asset row when an original card was deleted
            // while a copy survived. Recover only verified UUID paths inside
            // the staged archive, before reindexing strips legacy paths.
            if version < 2 {
                crate::db::recover_m1_assets(&tx, root)?;
            }
            if version < crate::db::FINE_GRID_VERSION {
                crate::db::upgrade_grid(&tx)?;
            }
            validate_content(&tx, root, false)?;
            rebuild_index(&tx, root)?;
            tx.execute("UPDATE vault_restore SET committed = 1", [])?;

            let old = self.data_dir.join(format!(".restore-{id}"));
            #[cfg(unix)]
            std::os::unix::fs::DirBuilderExt::mode(&mut fs::DirBuilder::new(), 0o700)
                .create(&old)?;
            #[cfg(not(unix))]
            fs::create_dir(&old)?;
            for name in [FILES, CONFIG] {
                let current = self.data_dir.join(name);
                fs::rename(&current, old.join(name))?;
                fs::rename(root.join(name), current)?;
            }
            tx.commit()?;
            self.invalidate_embedding_jobs();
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
        let mut out = if name == CONFIG {
            config_file::create_new(&root.join(name))?
        } else {
            File::create_new(root.join(name))?
        };
        require(io::copy(&mut entry.take(size + 1), &mut out)? == size)?;
    }
    Ok(())
}

struct Snapshot {
    db: Connection,
    projections: Vec<Projection>,
}

struct Projection {
    table: &'static str,
    columns: Vec<Column>,
}

struct Column {
    name: String,
    kind: String,
    primary: bool,
    required: bool,
}

// Never attach the imported database to the app or replay its DDL. Check
// objects before integrity_check can evaluate expressions from the schema.
fn open_snapshot(path: &Path, live: &Connection) -> Result<Snapshot> {
    let source = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_VIEW, false)?;
    source.set_db_config(DbConfig::SQLITE_DBCONFIG_DQS_DML, false)?;
    // Pin one read transaction from validation through the last copied row.
    source.execute_batch("PRAGMA query_only = ON; BEGIN")?;
    validate_objects(&source)?;
    let mut projections = Vec::new();
    for &table in TABLES {
        let mut incoming = columns(&source, table)?;
        let mut shared = Vec::new();
        for column in columns(live, table)? {
            if let Some(i) = incoming
                .iter()
                .position(|c| c.name.eq_ignore_ascii_case(&column.name))
            {
                let old = incoming.swap_remove(i);
                require(old.kind == column.kind && old.primary == column.primary)?;
                shared.push(column);
            } else {
                // Omit newer optional columns so SQLite applies the live defaults.
                require(!column.required)?;
            }
        }
        // Do not silently discard data from an unknown newer schema.
        require(incoming.is_empty() && !shared.is_empty())?;
        projections.push(Projection {
            table,
            columns: shared,
        });
    }
    require(source.query_row("PRAGMA integrity_check(1)", [], |r| r.get::<_, String>(0))? == "ok")?;
    Ok(Snapshot {
        db: source,
        projections,
    })
}

fn validate_objects(db: &Connection) -> Result<()> {
    const DERIVED: &[&str] = &[
        "card_assets",
        "fts_rows",
        "vault_restore",
        "fts_index_config",
        "fts_index_content",
        "fts_index_data",
        "fts_index_docsize",
        "fts_index_idx",
    ];
    let mut stmt =
        db.prepare("SELECT type, name, tbl_name, rootpage, sql FROM main.sqlite_schema")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let kind = row.get_ref(0)?.as_str()?;
        let name = row.get_ref(1)?.as_str()?;
        let owner = row.get_ref(2)?.as_str()?;
        let root: i64 = row.get(3)?;
        let sql = row.get::<_, Option<String>>(4)?.unwrap_or_default();
        // Only the two built-in PetalDeck FTS5 layouts can load a virtual
        // module. The index itself may be absent; it is never copied.
        if kind == "table" && name == "fts_index" {
            let ddl = sql
                .split_ascii_whitespace()
                .collect::<String>()
                .to_ascii_lowercase();
            let options = ddl
                .strip_prefix("createvirtualtablefts_indexusingfts5(")
                .and_then(|args| {
                    args.strip_prefix(
                        "card_idunindexed,page_idunindexed,space_idunindexed,title,plain_text",
                    )
                });
            require(
                root == 0 && owner == name && matches!(options, Some(")" | ",tokenize='trigram')")),
            )?;
            continue;
        }
        require(root > 0 && (TABLES.contains(&owner) || DERIVED.contains(&owner)))?;
        match kind {
            "table" => {
                require(name == owner && sql.starts_with("CREATE TABLE "))?;
                // SQLite's column metadata omits CHECK expressions.
                require(
                    !sql.split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                        .any(|word| word.eq_ignore_ascii_case("check")),
                )?;
            }
            "index" => require(
                sql.is_empty()
                    || sql.starts_with("CREATE INDEX ")
                    || sql.starts_with("CREATE UNIQUE INDEX "),
            )?,
            _ => return Err("Unsupported schema object".into()),
        }
    }
    // Introspect only after unknown tables and virtual modules are excluded.
    // Permit ordinary indexes regardless of name, order or existence.
    for &name in TABLES.iter().chain(DERIVED) {
        let expression_index: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_index_list(?1,'main') i
              WHERE i.partial OR EXISTS(SELECT 1 FROM pragma_index_xinfo(i.name,'main') WHERE cid=-2))",
            [name], |r| r.get(0)
        )?;
        require(!expression_index)?;
        let mut columns =
            db.prepare("SELECT hidden,dflt_value FROM pragma_table_xinfo(?1,'main')")?;
        let mut rows = columns.query([name])?;
        while let Some(row) = rows.next()? {
            require(row.get::<_, i64>(0)? == 0)?;
            if let Some(default) = row.get::<_, Option<String>>(1)? {
                // Only numeric, string, Boolean and NULL literals. Do not
                // accept computed defaults even for a column we won't copy.
                require(
                    default.parse::<f64>().is_ok()
                        || ["null", "true", "false"]
                            .iter()
                            .any(|v| default.eq_ignore_ascii_case(v))
                        || default
                            .strip_prefix('\'')
                            .and_then(|s| s.strip_suffix('\''))
                            .is_some_and(|s| !s.replace("''", "").contains('\'')),
                )?;
            }
        }
    }
    Ok(())
}

fn columns(db: &Connection, name: &str) -> Result<Vec<Column>> {
    let mut stmt = db.prepare(
        "SELECT name, upper(type), pk, \"notnull\" AND dflt_value IS NULL
         FROM pragma_table_info(?1,'main') ORDER BY cid",
    )?;
    let columns = stmt
        .query_map([name], |r| {
            let primary: bool = r.get(2)?;
            Ok(Column {
                name: r.get(0)?,
                kind: r.get(1)?,
                primary,
                required: primary || r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    require(!columns.is_empty())?;
    Ok(columns)
}

// Only copy application rows into the installed schema. Keep the restore
// journal local and rebuild all derived FTS5 data from the validated rows.
fn replace_rows(source: &Snapshot, tx: &Connection) -> Result<()> {
    for name in TABLES.iter().rev() {
        tx.execute(&format!("DELETE FROM {name}"), [])?;
    }
    for Projection { table, columns } in &source.projections {
        // Interpolate only the app's own identifiers. Read table records
        // directly, never trusting snapshot indexes for the data transfer.
        let names = columns
            .iter()
            .map(|c| format!("\"{}\"", c.name.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(",");
        let mut select = source
            .db
            .prepare(&format!("SELECT {names} FROM main.{table} NOT INDEXED"))?;
        let marks = vec!["?"; columns.len()].join(",");
        let mut insert = tx.prepare(&format!("INSERT INTO {table} ({names}) VALUES ({marks})"))?;
        let mut rows = select.query([])?;
        while let Some(row) = rows.next()? {
            let mut values = Vec::with_capacity(columns.len());
            for (i, column) in columns.iter().enumerate() {
                let value = row.get_ref(i)?;
                require(match (column.kind.as_str(), value) {
                    ("TEXT", ValueRef::Text(bytes)) => {
                        let text = std::str::from_utf8(bytes)?;
                        !column.primary || !text.is_empty()
                    }
                    ("INTEGER", ValueRef::Integer(_))
                    | ("REAL", ValueRef::Real(_))
                    | ("BLOB", ValueRef::Blob(_)) => true,
                    (_, ValueRef::Null) => !column.primary,
                    _ => false,
                })?;
                values.push(rusqlite::types::ToSqlOutput::Borrowed(value));
            }
            insert.execute(params_from_iter(values))?;
        }
    }
    Ok(())
}

// Only the original display name and a current owner reach the error UI.
// Never surface raw filesystem, SQL or configuration errors there.
fn export_file<T>(conn: &Connection, rel: &str, result: io::Result<T>) -> Result<T> {
    let error = match result {
        Ok(file) => return Ok(file),
        Err(error) => error,
    };
    if error.kind() == io::ErrorKind::NotFound && asset_id(rel).is_some() {
        let detail = conn.query_row(
            "SELECT a.original_name, coalesce(p.title,''), coalesce(c.title,'')
             FROM assets a LEFT JOIN card_assets ca ON ca.asset_id=a.id
             LEFT JOIN cards c ON c.id=coalesce(ca.card_id,a.card_id)
             LEFT JOIN pages p ON p.id=coalesce(c.page_id,a.page_id)
             WHERE a.rel_path=?1 ORDER BY c.id LIMIT 1",
            [rel],
            |row| {
                let name: String = row.get(0)?;
                let page: String = row.get(1)?;
                let card: String = row.get(2)?;
                Ok(serde_json::json!({ "name": name, "page": page, "card": card }))
            },
        )?;
        return Err(format!("missing-asset:{detail}").into());
    }
    Err(error.into())
}

fn validate_content(
    conn: &Connection,
    root: &Path,
    exporting: bool,
) -> Result<Vec<(String, fs::Metadata)>> {
    crate::db::validate_navigation(conn)?;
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
    let mut tracked = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let rel: String = row.get(1)?;
        require(asset_id(&rel) == Some(&id))?;
        let meta = fs::symlink_metadata(root.join(&rel));
        let file = if exporting {
            export_file(conn, &rel, meta)?
        } else {
            meta?
        };
        require(file.is_file())?;
        let size = i64::try_from(file.len())?;
        if size != row.get::<_, i64>(2)? {
            require(exporting)?;
            conn.execute("UPDATE assets SET size_bytes=?1 WHERE id=?2", (size, &id))?;
        }
        if exporting {
            require(tracked.len() + 3 < MAX_ENTRIES)?;
            tracked.push((rel, file));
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
    Ok(tracked)
}

pub(crate) fn valid_card(kind: &str, data: &Value) -> bool {
    fn dimension(v: &Value, key: &str, min: u64, max: u64) -> bool {
        v.get(key)
            .is_none_or(|n| n.as_u64().is_some_and(|n| (min..=max).contains(&n)))
    }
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
        "metric" | "bookmark" => {
            let fields: &[&str] = if kind == "metric" {
                &["value", "label", "caption", "citation"]
            } else {
                &["title", "note", "url"]
            };
            strings(data, fields)
                && data.get("primaryIndex").is_none_or(|at| {
                    at.as_u64().is_some_and(|n| {
                        n <= data["additional"].as_array().map_or(0, Vec::len) as u64
                    })
                })
                && data
                    .get("additional")
                    .is_none_or(|list| items(list, |entry| strings(entry, fields)))
        }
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
                    && dimension(v, "width", 80, 640)
                    && v.get("showDots").is_none_or(Value::is_boolean)
                    && v.get("presetLabels").is_none_or(|names| {
                        names
                            .as_array()
                            .is_some_and(|values| values.iter().all(Value::is_string))
                    })
                    && v.get("dotTones").is_none_or(|tones| {
                        tones
                            .as_array()
                            .is_some_and(|values| values.iter().all(Value::is_u64))
                    })
                    && v.get("options").is_none_or(|options| {
                        let mut seen = HashSet::new();
                        options.as_array().is_some_and(|values| {
                            values.iter().all(|item| {
                                item.as_str()
                                    .is_some_and(|s| !s.trim().is_empty() && seen.insert(s))
                            })
                        })
                    })
            }) && items(&data["rows"], |v| {
                v.get("mergeKeys").is_none_or(|keys| {
                    keys.as_object().is_some_and(|keys| {
                        keys.values()
                            .all(|id| id.as_str().is_some_and(|s| !s.is_empty()))
                    })
                }) && v["cells"]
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
                strings(v, &["label", "tint"])
                    && v["x"].is_number()
                    && v["y"].is_number()
                    && dimension(v, "width", 80, 640)
                    && dimension(v, "height", 36, 480)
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

    #[cfg(unix)]
    fn private(path: &Path) -> io::Result<()> {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(path)?.permissions().mode() & 0o777, 0o600);
        Ok(())
    }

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
        drop(conn);
        db.save_config(&AppConfig {
            openrouter_api_key: "source-only".into(),
            sidebar_width: 270,
            ..AppConfig::default()
        })?;
        Ok(name)
    }

    #[test]
    fn tracked_exports_ignore_strays_and_locate_missing_attachments() -> Result<()> {
        let root = tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        let rel = seed(&db)?;
        let stray = format!("files/{}.md", Uuid::new_v4());
        fs::write(root.path().join(&stray), "do not copy")?;
        let name = db.export_vault(false)?;
        let path = db.backup_to_reveal(&name)?;
        assert_eq!(path, db.backups_dir()?.join(&name));
        for invalid in [
            "../petal.db",
            "../../hidden.zip",
            "missing.zip",
            "config.json",
        ] {
            assert!(db.backup_to_reveal(invalid).is_err());
        }
        let mut archive = ZipArchive::new(File::open(&path)?)?;
        assert!(archive.by_name(&stray).is_err());
        assert!(archive.by_name(&rel).is_ok());
        db.conn.lock().unwrap().execute_batch(
            "UPDATE cards SET title='项目 资料'; UPDATE assets SET original_name='图表 一.txt';",
        )?;
        fs::remove_file(root.path().join(&rel))?;
        let error = db.export_vault(true).unwrap_err();
        assert_eq!(
            serde_json::from_str::<Value>(error.strip_prefix("missing-asset:").unwrap())?,
            json!({"name":"图表 一.txt","page":"Research","card":"项目 资料"})
        );
        assert_eq!(db.list_backups()?, [name]);
        assert_eq!(fs::read_dir(db.backups_dir()?)?.count(), 1);
        Ok(())
    }

    #[test]
    fn legacy_zip_recovers_only_present_vault_copies_before_the_next_export() -> Result<()> {
        let a = tempdir()?;
        let b = tempdir()?;
        let source = DbState::initialize(a.path().into())?;
        let dest = DbState::initialize(b.path().into())?;
        let rel = seed(&source)?;
        let orphan = Uuid::new_v4().to_string();
        let old = a.path().join("old.db");
        {
            let conn = source.lock_connection()?;
            conn.execute_batch("PRAGMA user_version=1; DELETE FROM assets;")?;
            let item = json!({
                "id":orphan, "assetId":orphan, "name":"absent.txt", "mimeType":"text/plain",
                "sizeBytes":100, "createdAt":1, "absPath":a.path().join(&rel),
                "relPath":format!("files/{orphan}.txt")
            });
            conn.execute(
                "UPDATE cards SET data_json=json_set(data_json,'$.items[0].relPath',?1,'$.items[#]',json(?2))",
                [&rel, &item.to_string()],
            )?;
            conn.backup(MAIN_DB, &old, None)?;
        }
        let zip = archive(&[(DATABASE, &fs::read(old)?), (&rel, b"recoverable text")])?;
        dest.import_vault_bytes(&zip)?;
        let snap = dest.load_workspace()?;
        assert_eq!(snap.assets.len(), 1);
        assert_eq!(snap.assets[0].rel_path, rel);
        assert_eq!(dest.search_cards("recoverable")?, ["c"]);
        assert!(snap.cards[0].data["items"][1].get("absPath").is_none());
        let next = dest.export_vault(false)?;
        let mut saved = ZipArchive::new(File::open(dest.backup_to_reveal(&next)?)?)?;
        let mut body = String::new();
        saved.by_name(&rel)?.read_to_string(&mut body)?;
        assert_eq!(body, "recoverable text");
        Ok(())
    }

    #[test]
    fn large_zip_uses_the_selected_unicode_path_without_an_ipc_buffer() -> Result<()> {
        let a = tempdir()?;
        let b = tempdir()?;
        let source = DbState::initialize(a.path().into())?;
        let dest = DbState::initialize(b.path().into())?;
        let rel = seed(&source)?;
        let name = source.export_vault(false)?;
        let path = a.path().join("资料 备份.ZIP");
        // A sparse self-extracting ZIP prefix exercises real offsets beyond
        // the WebView limit without requiring a large fixture or allocation.
        let mut out = File::create_new(&path)?;
        out.seek(io::SeekFrom::Start(256 * 1024 * 1024))?;
        io::copy(&mut File::open(source.backup_to_reveal(&name)?)?, &mut out)?;
        assert!(out.metadata()?.len() > 256 * 1024 * 1024);
        drop(out);
        dest.import_vault(path.to_str().unwrap())?;
        assert_eq!(fs::read_to_string(b.path().join(rel))?, "archived document");
        assert_eq!(dest.load_workspace()?.pages[0].title, "Research");
        Ok(())
    }

    #[test]
    fn portable_wal_snapshot_preserves_files_history_and_key_preference() -> Result<()> {
        let a = tempdir()?;
        let b = tempdir()?;
        let source = DbState::initialize(a.path().into())?;
        let dest = DbState::initialize(b.path().into())?;
        let rel = seed(&source)?;
        let folders = serde_json::from_value::<Vec<crate::db::FolderRecord>>(json!([
            {"id":"root","name":"Books"},
            {"id":"child","name":"Music","parentId":"root"}
        ]))?;
        let placements = serde_json::from_value::<Vec<crate::db::PagePlacement>>(json!([
            {"id":"p","folderId":"child"}
        ]))?;
        source.organize_pages("s", &folders, &placements)?;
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
        #[cfg(unix)]
        private(&dest.config_path)?;
        let snap = dest.load_workspace()?;
        assert_eq!(snap.config.openrouter_api_key, "local-only");
        assert_eq!(snap.config.sidebar_width, 270);
        assert_eq!(snap.spaces[0].name, "Archive");
        assert_eq!(snap.spaces[0].folders[1].parent_id.as_deref(), Some("root"));
        assert_eq!(snap.pages[0].folder_id.as_deref(), Some("child"));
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
        #[cfg(unix)]
        private(&source.backups_dir()?.join(&explicit))?;
        dest.import_vault_bytes(&fs::read(source.backups_dir()?.join(explicit))?)?;
        #[cfg(unix)]
        private(&dest.config_path)?;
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
    fn m2_zip_preserves_grid_content_and_conversations_in_m3() -> Result<()> {
        let old = tempdir()?;
        let new = tempdir()?;
        let source = DbState::initialize(old.path().into())?;
        let name = seed(&source)?;
        let snapshot_path = old.path().join("m2.db");
        let file = fs::read(old.path().join(&name))?;
        {
            let conn = source.conn.lock().unwrap();
            // M2 has the same seven authoritative tables and a fine grid.
            // No computed index in a backup is trusted to describe the cards.
            conn.execute_batch(
                "PRAGMA user_version=3;
                 ALTER TABLE spaces DROP COLUMN folders_json;
                 ALTER TABLE pages DROP COLUMN folder_id;
                 DROP INDEX chunks_by_model;
                 UPDATE cards SET y=7,h=15;
                 UPDATE assets SET size_bytes=17;
                 DELETE FROM chunks;
                 INSERT INTO chunks(id,space_id,page_id,card_id,content,embedding_blob,model,updated_at)
                 VALUES('forged','s','p','c','Obsolete',X'0000803F','old-model',1);",
            )?;
            conn.backup(MAIN_DB, &snapshot_path, None)?;
        }
        let bytes = archive(&[
            (DATABASE, &fs::read(snapshot_path)?),
            (
                CONFIG,
                br#"{"embeddingModel":"old-model","sidebarWidth":259}"#,
            ),
            (&name, &file),
        ])?;
        let target = DbState::initialize(new.path().into())?;
        target.import_vault_bytes(&bytes)?;
        let snap = target.load_workspace()?;
        assert_eq!((snap.cards[0].y, snap.cards[0].h), (7, 15));
        assert_eq!(snap.config.sidebar_width, 259);
        assert!(!snap.config.semantic_search);
        assert_eq!(fs::read(&snap.assets[0].abs_path)?, file);
        assert_eq!(snap.cards[0].data["items"][0]["assetId"], snap.assets[0].id);
        assert!(target.valid_chunks(vec!["forged".into()])?.is_empty());
        let hit = target
            .retrieve("archived", Some("p"), "", vec![])?
            .remove(0);
        assert_eq!(hit.asset_id.as_ref(), Some(&snap.assets[0].id));
        assert_eq!(target.chat_sessions()?[0].title, "Session");
        assert_eq!(target.chat_messages("a")?[0].content, "Question");
        {
            let conn = target.conn.lock().unwrap();
            assert_eq!(
                conn.pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))?,
                crate::db::CARD_FIELDS_INDEX_VERSION
            );
            assert!(conn.query_row(
                "SELECT model='' AND embedding_blob IS NULL FROM chunks",
                [],
                |row| row.get::<_, bool>(0)
            )?);
        }
        // Even an M3 backup with semantic indexing enabled cannot opt in
        // another installation or make the old cache authoritative.
        target.save_config(&AppConfig {
            semantic_search: true,
            ..snap.config
        })?;
        let job = target.pending_chunks(None, "old-model")?.remove(0);
        target.store_embeddings(
            "old-model",
            vec![crate::db::rag::Embedding {
                id: job.id,
                vector: vec![1.0],
            }],
        )?;
        let current = target.export_vault(false)?;
        let path = target.backups_dir()?.join(current);
        // The old installation must run its normal startup migration before
        // receiving a backup that contains the two newer navigation columns.
        drop(source);
        let source = DbState::initialize(old.path().into())?;
        let upgraded = source.load_workspace()?;
        assert!(upgraded.spaces[0].folders.is_empty());
        assert!(upgraded.pages[0].folder_id.is_none());
        source.import_vault_bytes(&fs::read(path)?)?;
        assert!(!source.load_config()?.semantic_search);
        let owners = source.valid_chunks(vec![hit.id.clone()])?;
        assert_eq!(owners.len(), 1);
        assert_eq!(owners[0].id, hit.id);
        assert_eq!(owners[0].page_id, hit.page_id);
        assert_eq!(owners[0].card_id, hit.card_id);
        assert!(source.conn.lock().unwrap().query_row(
            "SELECT model='' AND embedding_blob IS NULL FROM chunks",
            [],
            |row| row.get::<_, bool>(0)
        )?);
        Ok(())
    }

    #[test]
    fn legacy_archive_restores_by_name_into_an_indexed_schema() -> Result<()> {
        let old = tempdir()?;
        let new = tempdir()?;
        let source = DbState::initialize(old.path().into())?;
        let dest = DbState::initialize(new.path().into())?;
        seed(&source)?;
        // Reorder a column, remove new indexes and omit derived tables. The
        // destination owns its defaults, indexes and grid migration.
        source.conn.lock().unwrap().execute_batch(
            "DROP INDEX chunks_by_space;
             DROP INDEX chunks_by_page;
             DROP INDEX chunks_by_card;
             DROP INDEX messages_by_session;
             DROP TABLE card_assets;
             DROP TABLE fts_rows;
             DROP TABLE fts_index;
             ALTER TABLE pages DROP COLUMN icon;
             ALTER TABLE pages ADD COLUMN icon TEXT NOT NULL DEFAULT 'legacy';
             CREATE INDEX old_pages ON pages(title);
             UPDATE cards SET y=4, h=5;
             PRAGMA user_version=2;",
        )?;
        dest.conn.lock().unwrap().execute_batch(
            "ALTER TABLE pages ADD COLUMN revision INTEGER NOT NULL DEFAULT 7;
             ALTER TABLE pages ADD COLUMN description TEXT;
             PRAGMA user_version=4;",
        )?;
        let name = source.export_vault(false)?;
        dest.import_vault_bytes(&fs::read(source.backups_dir()?.join(name))?)?;
        let restored = dest.load_workspace()?;
        assert_eq!(restored.pages[0].icon, "legacy");
        assert_eq!((restored.cards[0].y, restored.cards[0].h), (12, 15));
        assert_eq!(dest.search_cards("archived document")?, ["c"]);
        let conn = dest.conn.lock().unwrap();
        assert_eq!(
            conn.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
            4
        );
        assert!(conn.query_row(
            "SELECT revision=7 AND description IS NULL FROM pages",
            [],
            |r| r.get::<_, bool>(0)
        )?);
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name='old_pages'",
                [],
                |r| r.get::<_, i64>(0)
            )?,
            0
        );
        for (table, column) in [
            ("chunks", "space_id"),
            ("chunks", "page_id"),
            ("chunks", "card_id"),
            ("chat_messages", "session_id"),
        ] {
            assert!(conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_index_list(?1) AS i
                 JOIN pragma_index_info(i.name) AS c ON c.seqno=0 AND c.name=?2)",
                (table, column),
                |r| r.get::<_, bool>(0)
            )?);
        }
        Ok(())
    }

    #[test]
    fn mixed_card_backup_rebuilds_search_without_reserializing_content() -> Result<()> {
        let root = tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        seed(&db)?;
        let cards = json!({
            "note": {"html":"<p>local <em>search</em></p><table><tbody><tr><td rowspan=\"2\" data-petal-parts=\"1,0\"><p>Plan</p></td><td><p>A</p></td></tr><tr><td><p>B</p></td></tr></tbody></table>"},
            "table": {"columns":[{"id":"x","label":"Owner","kind":"status","options":["Alex","Lee"],
                "width":175,"showDots":false,"presetLabels":[],"dotTones":[0,1]}],"rows":[
                {"id":"r","cells":{"x":"Alex"},"mergeKeys":{"x":"pair"}},
                {"id":"r2","cells":{"x":"Lee"},"mergeKeys":{"x":"pair"}}]},
            "directory": {"entries":[{"id":"d","primary":"Reviewers","tag":"Team"}]},
            "flowchart": {
                "nodes":[{"id":"n","x":0,"y":0.5,"width":201,"height":94,"label":"Draft","tint":"#34375F"},
                         {"id":"m","x":190,"y":35,"label":"Review","tint":"sage"}],
                "edges":[{"id":"e","source":"n","target":"m","label":"Discuss","bidirectional":true,"dashed":true}]
            },
            "timeline": {"events":[{"id":"t","date":"Q1","title":"Launch","detail":"Notes"}]},
            "accordion": {"entries":[{"id":"a","category":"Plan","title":"Budget","detail":"Limits","source":""}]},
            "metric": {"value":"42","label":"Views","caption":"Today","citation":"Report","primaryIndex":1,
                "additional":[{"id":"kpi","value":"106","label":"Followers","caption":"","citation":""}]},
            "bookmark": {"title":"Reference","url":"https://example.org","note":"Docs","primaryIndex":1,
                "additional":[{"id":"doc","title":"Guide","url":"https://example.org/setup","note":"Checklist","extension":{"x":1}}]}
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
        assert_eq!(db.search_cards("Followers")?, ["metric"]);
        assert_eq!(db.search_cards("Checklist")?, ["bookmark"]);
        assert_eq!(db.search_cards("Alex")?, ["table"]);
        for (first, second) in [("Followers", "Views"), ("Checklist", "Reference")] {
            let hit = db.retrieve(first, None, "", vec![])?.remove(0);
            assert!(hit.content.find(first).unwrap() < hit.content.find(second).unwrap());
        }
        for at in [json!(-1), json!(1.2), json!(2), json!("0")] {
            let mut invalid = cards["metric"].clone();
            invalid["primaryIndex"] = at;
            assert!(!valid_card("metric", &invalid));
        }
        for (key, value) in [
            ("showDots", json!("no")),
            ("dotTones", json!([0, -1])),
            ("presetLabels", json!([false])),
            ("width", json!(641)),
        ] {
            let mut invalid = cards["table"].clone();
            invalid["columns"][0][key] = value;
            assert!(!valid_card("table", &invalid));
        }
        let mut invalid = cards["bookmark"].clone();
        invalid["additional"] = json!([invalid["additional"][0], invalid["additional"][0]]);
        assert!(!valid_card("bookmark", &invalid));
        let mut invalid = cards["table"].clone();
        invalid["rows"][0]["mergeKeys"] = json!({"x":false});
        assert!(!valid_card("table", &invalid));
        let mut invalid = cards["flowchart"].clone();
        invalid["nodes"][0]["height"] = json!(-1);
        assert!(!valid_card("flowchart", &invalid));
        let mut invalid = cards["table"].clone();
        invalid["columns"][0]["options"] = json!(["Alex", "Alex"]);
        assert!(!valid_card("table", &invalid));
        Ok(())
    }

    #[test]
    fn rejects_active_schema_objects_and_incompatible_columns_even_on_empty_tables() -> Result<()> {
        let root = tempdir()?;
        let live = Connection::open_in_memory()?;
        DbState::configure_and_migrate(&live)?;
        for (i, ddl) in [
            "CREATE VIEW unexpected AS SELECT * FROM pages",
            "CREATE TRIGGER unexpected AFTER INSERT ON pages BEGIN DELETE FROM spaces; END",
            "CREATE VIRTUAL TABLE fts_index USING fts5(unexpected)",
            "CREATE VIRTUAL TABLE unknown USING fts5(content)",
            "CREATE INDEX expr ON pages(lower(title))",
            "CREATE INDEX filtered ON pages(title) WHERE length(title)>0",
            "ALTER TABLE pages DROP COLUMN icon;
             ALTER TABLE pages ADD COLUMN icon TEXT AS (upper(title))",
            "ALTER TABLE pages DROP COLUMN icon;
             ALTER TABLE pages ADD COLUMN icon TEXT CHECK(length(icon)>0)",
            "ALTER TABLE pages DROP COLUMN icon;
             ALTER TABLE pages ADD COLUMN icon TEXT DEFAULT (upper('icon'))",
            "ALTER TABLE pages DROP COLUMN icon;
             ALTER TABLE pages ADD COLUMN icon INTEGER DEFAULT 1",
            "ALTER TABLE pages DROP COLUMN title",
            "DROP TABLE chat_messages",
        ]
        .iter()
        .enumerate()
        {
            let path = root.path().join(format!("invalid-{i}.db"));
            live.backup(MAIN_DB, &path, None)?;
            if i == 0 {
                open_snapshot(&path, &live)?;
            }
            Connection::open(&path)?.execute_batch(ddl)?;
            assert!(open_snapshot(&path, &live).is_err(), "accepted {ddl}");
        }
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
        Connection::open(&path)?
            .execute_batch("DELETE FROM assets; UPDATE pages SET folder_id='missing';")?;
        assert!(db.import_vault_bytes(&invalid_backup()?).is_err());
        Connection::open(&path)?.execute_batch(
            r#"UPDATE pages SET folder_id=NULL;
               UPDATE spaces SET folders_json='[{"id":"loop","name":"Loop","parentId":"loop"}]';"#,
        )?;
        assert!(db.import_vault_bytes(&invalid_backup()?).is_err());
        Connection::open(&path)?.execute_batch(
            "UPDATE spaces SET folders_json='[]'; UPDATE cards SET type='timeline', data_json='{}';",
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
            #[cfg(unix)]
            private(&reopened.config_path)?;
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
