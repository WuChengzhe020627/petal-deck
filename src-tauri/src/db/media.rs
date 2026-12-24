use super::{extract, index, now_ms, AssetRecord, CardRecord, DbState, StoreAssetInput};
use rusqlite::{params, Connection, Transaction};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{self, Cursor, Read},
    path::{Path, PathBuf},
    sync::LazyLock,
};
use tempfile::NamedTempFile;
use uuid::Uuid;

// Shared with the browser picker. Never use a caller-supplied MIME type to
// decide whether a file can be stored, parsed or launched.
pub(super) static ASSET_TYPES: LazyLock<HashMap<&str, &str>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../src/lib/assetTypes.json"))
        .expect("Invalid built-in asset types")
});

pub(super) fn asset_type(path: &Path) -> Option<(String, &'static str)> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let mime = *ASSET_TYPES.get(ext.as_str())?;
    Some((ext, mime))
}

fn document_type(path: &Path) -> Result<(String, &'static str), String> {
    // Images stay in the in-app Lightbox, including SVGs.
    asset_type(path)
        .filter(|(_, mime)| !mime.starts_with("image/"))
        .ok_or_else(|| "Unsupported document".into())
}

#[cfg(windows)]
fn system_notepad() -> Result<String, String> {
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;

    // Resolve the trusted OS directory, never the current directory or PATH.
    let mut buf = [0u16; 260];
    // SAFETY: buf is writable for the stated number of UTF-16 code units.
    let len = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
    if len == 0 || len >= buf.len() {
        return Err("Cannot locate the system directory".into());
    }
    let directory = String::from_utf16(&buf[..len]).map_err(|e| e.to_string())?;
    Ok(format!(r"{directory}\notepad.exe"))
}

pub(super) fn asset_path(root: &Path, id: &str, rel: &str) -> Result<PathBuf, String> {
    if crate::vault::asset_id(rel) != Some(id) {
        return Err("Invalid vault path".into());
    }
    let path = root.join(rel);
    if path.is_symlink() || root.join("files").is_symlink() {
        return Err("Unexpected vault symlink".into());
    }
    Ok(path)
}

// In M1, deleting an original media card removed its assets rows, even when
// another card still referenced the files. Only recover a surviving file
// from a matching UUID and relative vault path, never a saved absolute path.
pub(super) fn recover_m1_assets(conn: &Connection, root: &Path) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.page_id, p.space_id, i.value
         FROM cards c JOIN pages p ON p.id=c.page_id
         JOIN json_each(c.data_json, '$.items') i
         WHERE c.type='media' AND json_valid(c.data_json) AND i.type='object'
           AND json_extract(i.value, '$.assetId') IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM assets WHERE id=json_extract(i.value, '$.assetId'))",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let Ok(item) = serde_json::from_str::<Value>(row.get_ref(3)?.as_str()?) else {
            continue;
        };
        let (Some(id), Some(rel), Some(name), Some(mime)) = (
            item["assetId"].as_str(),
            item["relPath"].as_str(),
            item["name"].as_str(),
            item["mimeType"].as_str(),
        ) else {
            continue;
        };
        let Ok(path) = asset_path(root, id, rel) else {
            continue;
        };
        let Ok(meta) = path.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        conn.execute(
            "INSERT OR IGNORE INTO assets
             (id,space_id,page_id,card_id,original_name,mime_type,rel_path,size_bytes,created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![
                id,
                row.get_ref(2)?.as_str()?,
                row.get_ref(1)?.as_str()?,
                row.get_ref(0)?.as_str()?,
                name,
                mime,
                rel,
                meta.len() as i64,
                item["createdAt"].as_i64().unwrap_or_default()
            ],
        )?;
    }
    Ok(())
}

// Never persist machine-specific paths or accept paths from imported card JSON.
// Retain the two M1 gallery previews, which have no corresponding vault files.
pub(super) fn strip_paths(data: &mut Value) -> bool {
    let mut changed = false;
    if let Some(items) = data.get_mut("items").and_then(Value::as_array_mut) {
        for item in items.iter_mut().filter_map(Value::as_object_mut) {
            changed |= item.remove("absPath").is_some();
            changed |= item.remove("relPath").is_some();
            let sample = matches!(
                item.get("id").and_then(Value::as_str),
                Some("media-sample-1" | "media-sample-2")
            ) && item
                .get("previewUrl")
                .and_then(Value::as_str)
                .is_some_and(|url| url.starts_with("data:image/svg+xml;charset=utf-8,"));
            if !sample {
                changed |= item.remove("previewUrl").is_some();
            }
        }
    }
    changed
}

// Old drops could carry a browser's generic or wrong MIME type. Use the
// same display metadata in workspace snapshots and staging comparisons.
pub(super) fn resolve_metadata(item: &mut Value, rel_path: &str, size_bytes: i64) {
    if let Some((_, mime)) = asset_type(Path::new(rel_path)) {
        item["mimeType"] = json!(mime);
    }
    item["sizeBytes"] = json!(size_bytes);
}

pub(super) fn resolve_paths(cards: &mut [CardRecord], assets: &[AssetRecord]) {
    let by_id: HashMap<_, _> = assets.iter().map(|a| (a.id.as_str(), a)).collect();
    for card in cards.iter_mut().filter(|c| c.card_type == "media") {
        strip_paths(&mut card.data);
        if let Some(items) = card.data.get_mut("items").and_then(Value::as_array_mut) {
            for item in items {
                if let Some(a) = item["assetId"].as_str().and_then(|id| by_id.get(id)) {
                    resolve_metadata(item, &a.rel_path, a.size_bytes);
                    item["absPath"] = json!(a.abs_path);
                    item["relPath"] = json!(a.rel_path);
                }
            }
        }
    }
}

pub(super) fn external_file(path: &Path, data_dir: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() || !fs::symlink_metadata(path).is_ok_and(|m| m.is_file()) {
        return Err("Expected an absolute path to a regular file".into());
    }
    let source = path.canonicalize().map_err(|e| e.to_string())?;
    let root = data_dir.canonicalize().map_err(|e| e.to_string())?;
    // Compare full components, including through directory aliases, on
    // case-insensitive Windows and macOS file systems.
    let folded = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
    if folded(&source).starts_with(folded(&root)) {
        return Err("Cannot attach application data".into());
    }
    Ok(source)
}

impl DbState {
    // Only open a known vault document. Neither the absolute path nor the
    // extension used for this decision comes from the card's display fields.
    pub fn openable_asset_path(&self, asset_id: &str) -> Result<PathBuf, String> {
        let conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        let rel: String = conn
            .query_row(
                "SELECT rel_path FROM assets WHERE id=?1",
                [asset_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        let path = asset_path(&self.data_dir, asset_id, &rel)?;
        document_type(&path)?;
        if !path.is_file() {
            return Err("Missing document".into());
        }
        Ok(path)
    }

    // Source files may have executable, video or missing file associations.
    // Keep their suffixes for portability while opening them strictly as text.
    pub fn asset_opener(path: &Path) -> Result<(String, Option<String>), String> {
        let (ext, mime) = document_type(path)?;
        let target = path.to_str().ok_or("Invalid vault path")?;
        if mime == "text/plain" && ext != "txt" {
            #[cfg(windows)]
            // The opener passes lpParameters verbatim to ShellExecuteExW.
            return Ok((format!("\"{target}\""), Some(system_notepad()?)));
            #[cfg(target_os = "macos")]
            return Ok((
                target.into(),
                Some("/System/Applications/TextEdit.app".into()),
            ));
        }
        Ok((target.into(), None))
    }

    pub fn store_asset_path(
        &self,
        path: &str,
        space_id: String,
        page_id: String,
        card_id: String,
        before_item_id: Option<String>,
    ) -> Result<AssetRecord, String> {
        let path = Path::new(path.trim().trim_matches('"'));
        let source = external_file(path, &self.data_dir)?;
        let name = source
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("Invalid file name")?;
        let file = fs::File::open(&source).map_err(|e| e.to_string())?;
        self.save_asset(
            space_id,
            page_id,
            card_id,
            name.to_owned(),
            before_item_id,
            file,
        )
    }

    pub fn store_asset(&self, input: StoreAssetInput) -> Result<AssetRecord, String> {
        self.save_asset(
            input.space_id,
            input.page_id,
            input.card_id,
            input.original_name,
            input.before_item_id,
            Cursor::new(input.bytes),
        )
    }

    fn save_asset(
        &self,
        space_id: String,
        page_id: String,
        card_id: String,
        original_name: String,
        before_item_id: Option<String>,
        mut reader: impl Read,
    ) -> Result<AssetRecord, String> {
        if original_name.contains(['/', '\\', ':']) || original_name.chars().any(char::is_control) {
            return Err("Invalid file name".into());
        }
        let (ext, mime_type) =
            asset_type(Path::new(&original_name)).ok_or("Unsupported file type")?;
        // Stage on the same volume. Path imports stream the original bytes
        // directly and extraction always sees the exact copy being committed.
        let mut file = NamedTempFile::new_in(&self.data_dir).map_err(|e| e.to_string())?;
        let size = io::copy(&mut reader, &mut file).map_err(|e| e.to_string())?;
        drop(reader); // Release the IPC buffer before allocating parser buffers.
        file.as_file().sync_all().map_err(|e| e.to_string())?;
        let text = extract::from_file(&original_name, file.path(), size).unwrap_or_default();
        let id = Uuid::new_v4().to_string();
        let rel_path = format!("files/{id}.{ext}");
        let created_at = now_ms();
        let mut conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        let path = asset_path(&self.data_dir, &id, &rel_path)?;

        // Confirm ownership again after parsing. The destination may have been
        // deleted while the file was being read.
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let raw: String = tx
            .query_row(
                "SELECT c.data_json FROM cards c JOIN pages p ON p.id=c.page_id
             WHERE c.id=?1 AND p.id=?2 AND p.space_id=?3 AND c.type='media'",
                params![card_id, page_id, space_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let mut data: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        let record = AssetRecord {
            id,
            space_id,
            page_id,
            card_id,
            original_name,
            mime_type: mime_type.into(),
            rel_path,
            abs_path: path.to_string_lossy().into_owned(),
            has_text: !text.is_empty(),
            size_bytes: size as i64,
            created_at,
        };
        let items = data
            .get_mut("items")
            .and_then(Value::as_array_mut)
            .ok_or("Invalid media card")?;
        // Validate the anchor in the same transaction as the file reference.
        // A deleted entry must not silently turn an insertion into an append.
        let index = match before_item_id {
            Some(anchor) => items
                .iter()
                .position(|item| item["id"].as_str() == Some(&anchor))
                .ok_or("Media insertion target no longer exists")?,
            None => items.len(),
        };
        items.insert(index, json!({
            "id": record.id, "assetId": record.id, "name": record.original_name,
            "mimeType": record.mime_type, "sizeBytes": record.size_bytes, "createdAt": created_at,
        }));
        tx.execute(
            "INSERT INTO assets (id, space_id, page_id, card_id, original_name, mime_type, rel_path, extracted_text, size_bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![record.id, record.space_id, record.page_id, record.card_id, record.original_name,
                record.mime_type, record.rel_path, text, record.size_bytes, created_at]
        ).map_err(|e| e.to_string())?;
        drop(text);
        tx.execute(
            "UPDATE cards SET data_json=?1, updated_at=?2 WHERE id=?3",
            params![data.to_string(), created_at, record.card_id],
        )
        .map_err(|e| e.to_string())?;
        index::index_card(&tx, &record.card_id).map_err(|e| e.to_string())?;
        file.persist_noclobber(&path).map_err(|e| e.to_string())?;
        if let Err(error) = tx.commit() {
            let _ = fs::remove_file(path);
            return Err(error.to_string());
        }
        Ok(record)
    }

    // A duplicated card shares immutable bytes. Remove a file only after its last
    // reference is gone and the transaction is committed. Reassign the original
    // owner to a surviving copy when necessary.
    pub(super) fn commit_media(
        &self,
        tx: Transaction<'_>,
        scope: &'static str,
        owner: &str,
    ) -> Result<(), String> {
        let unlinked = format!(
            "assets.{scope}=?1 AND NOT EXISTS
            (SELECT 1 FROM card_assets WHERE asset_id=assets.id)"
        );
        let removed = tx
            .prepare(&format!(
                "DELETE FROM assets WHERE {unlinked} RETURNING id, rel_path"
            ))
            .and_then(|mut s| {
                s.query_map([owner], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()
            })
            .map_err(|e| e.to_string())?;
        tx.execute(
            &format!(
                "UPDATE assets SET (card_id, page_id, space_id) = (
                SELECT ca.card_id, c.page_id, p.space_id FROM card_assets ca
                JOIN cards c ON c.id=ca.card_id JOIN pages p ON p.id=c.page_id
                WHERE ca.asset_id=assets.id LIMIT 1
             ) WHERE assets.{scope}=?1 AND NOT EXISTS (
                SELECT 1 FROM card_assets WHERE asset_id=assets.id AND card_id=assets.card_id
             )"
            ),
            [owner],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        for (id, rel) in removed {
            if let Ok(path) = asset_path(&self.data_dir, &id, &rel) {
                let _ = fs::remove_file(path);
            }
        }
        Ok(())
    }
}
