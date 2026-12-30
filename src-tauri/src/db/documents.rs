//! Check only documents opened through PetalDeck. A focus event never
//! extracts text or changes a passage. Refresh is a separate user action.
use super::{extract, index, media, DbState};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs, path::Path, time::UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stamp {
    pub size_bytes: u64,
    modified: String,
}

pub fn stamp(path: &Path) -> Result<Stamp, String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Expected a vault document".into());
    }
    let modified = meta
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?;
    Ok(Stamp {
        size_bytes: meta.len(),
        modified: modified.as_nanos().to_string(),
    })
}

impl DbState {
    pub fn document_stamps(&self, ids: Vec<String>) -> HashMap<String, Stamp> {
        ids.into_iter()
            .filter_map(|id| {
                let path = self.openable_asset_path(&id).ok()?;
                Some((id, stamp(&path).ok()?))
            })
            .collect()
    }

    pub fn refresh_document(&self, id: &str, expected: &Stamp) -> Result<bool, String> {
        let path = self.openable_asset_path(id)?;
        let rel = format!(
            "files/{}",
            path.file_name()
                .and_then(|s| s.to_str())
                .ok_or("Invalid path")?
        );
        if stamp(&path)? != *expected {
            return Err("Document changed".into());
        }
        // Do not hold the SQLite lock while parsing PDF or Office contents.
        let text = if extract::supported(&rel) {
            extract::from_file(&rel, &path, expected.size_bytes).ok_or("Unreadable document")?
        } else {
            // Name-only formats still have a refreshable file size.
            String::new()
        };
        let mut conn = self.lock_connection()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let check = || -> Result<(), String> {
            if stamp(&media::asset_path(&self.data_dir, id, &rel)?)? != *expected {
                return Err("Document changed".into());
            }
            Ok(())
        };
        check()?;
        let owners = tx
            .prepare("SELECT card_id FROM card_assets WHERE asset_id=?1")
            .and_then(|mut stmt| {
                stmt.query_map([id], |row| row.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<_>>>()
            })
            .map_err(|e| e.to_string())?;
        if owners.is_empty() || tx.execute(
            "UPDATE assets SET size_bytes=?1, extracted_text=?2 WHERE id=?3 AND rel_path=?4",
            params![i64::try_from(expected.size_bytes).map_err(|e| e.to_string())?, text, id, rel],
        ).map_err(|e| e.to_string())? != 1 {
            return Err("Document removed".into());
        }
        for owner in owners {
            index::index_card(&tx, &owner).map_err(|e| e.to_string())?;
        }
        check()?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(!text.is_empty())
    }
}
