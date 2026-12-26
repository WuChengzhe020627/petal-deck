//! Folder trees are small per-space metadata. Never change page IDs or move
//! content between spaces as a side effect of arranging the sidebar.
use super::{Connection, DbState, PageRecord, SpaceRecord};
use rusqlite::{params, types::Type, Error};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

// A page move returns only the committed sidebar. Leave card editors, assets
// and the full-text index alone, including on a large workspace.
#[derive(Serialize)]
pub(crate) struct Snapshot {
    pub spaces: Vec<SpaceRecord>,
    pub pages: Vec<PageRecord>,
}

pub(super) fn snapshot(conn: &Connection) -> rusqlite::Result<Snapshot> {
    let mut spaces_stmt = conn.prepare(
        "SELECT id, name, icon, accent, order_index, created_at, updated_at, folders_json
                 FROM spaces ORDER BY order_index ASC, created_at ASC",
    )?;
    let spaces = spaces_stmt
        .query_map([], |row| {
            Ok(SpaceRecord {
                folders: read(row, 7)?,
                id: row.get(0)?,
                name: row.get(1)?,
                icon: row.get(2)?,
                accent: row.get(3)?,
                order_index: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut pages_stmt = conn.prepare(
        "SELECT id, space_id, title, icon, order_index, created_at, updated_at, folder_id
                 FROM pages ORDER BY order_index ASC, created_at ASC",
    )?;
    let pages = pages_stmt
        .query_map([], |row| {
            Ok(PageRecord {
                folder_id: row.get(7)?,
                id: row.get(0)?,
                space_id: row.get(1)?,
                title: row.get(2)?,
                icon: row.get(3)?,
                order_index: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Snapshot { spaces, pages })
}

pub(super) const MAX_FOLDER_DEPTH: usize = 64;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRecord {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PagePlacement {
    pub id: String,
    pub folder_id: Option<String>,
}

// user_version tracks derived index and layout conversions. These additive
// fields are detected independently, including databases opened by older builds.
pub(super) fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    for (table, column, definition) in [
        ("spaces", "folders_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("pages", "folder_id", "TEXT"),
    ] {
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name=?2)",
            params![table, column],
            |r| r.get(0),
        )?;
        if !exists {
            tx.execute_batch(&format!(
                "ALTER TABLE {table} ADD COLUMN {column} {definition}"
            ))?;
        }
    }
    tx.commit()
}

pub(super) fn read(row: &rusqlite::Row<'_>, index: usize) -> rusqlite::Result<Vec<FolderRecord>> {
    let raw: String = row.get(index)?;
    let folders = serde_json::from_str::<Vec<FolderRecord>>(&raw)
        .map_err(|e| Error::FromSqlConversionFailure(index, Type::Text, Box::new(e)))?;
    validate_tree(&folders)?;
    Ok(folders)
}

fn validate_tree(folders: &[FolderRecord]) -> rusqlite::Result<()> {
    let parents: HashMap<_, _> = folders
        .iter()
        .map(|f| (&f.id, f.parent_id.as_ref()))
        .collect();
    if parents.len() != folders.len() {
        return Err(Error::InvalidQuery);
    }
    for f in folders {
        if f.id.trim().is_empty() || f.name.trim().is_empty() {
            return Err(Error::InvalidQuery);
        }
        let mut parent = f.parent_id.as_ref();
        let mut depth = 1;
        while let Some(id) = parent {
            depth += 1;
            // This bound rejects cycles without recursive traversal.
            if depth > MAX_FOLDER_DEPTH {
                return Err(Error::InvalidQuery);
            }
            parent = *parents.get(id).ok_or(Error::InvalidQuery)?;
        }
    }
    Ok(())
}

pub(crate) fn validate_navigation(conn: &Connection) -> rusqlite::Result<()> {
    let mut spaces = conn.prepare("SELECT id, folders_json FROM spaces")?;
    let mut pages =
        conn.prepare("SELECT space_id,folder_id FROM pages WHERE folder_id IS NOT NULL")?;
    let mut ids = HashSet::new();
    let mut rows = spaces.query([])?;
    while let Some(row) = rows.next()? {
        let space: String = row.get(0)?;
        for folder in read(row, 1)? {
            ids.insert((space.clone(), folder.id));
        }
    }
    let mut rows = pages.query([])?;
    while let Some(row) = rows.next()? {
        if !ids.contains(&(row.get(0)?, row.get(1)?)) {
            return Err(Error::InvalidQuery);
        }
    }
    Ok(())
}

pub(super) fn encode(folders: &[FolderRecord]) -> Result<String, String> {
    validate_tree(folders).map_err(|_| "Invalid folder tree")?;
    serde_json::to_string(folders).map_err(|e| e.to_string())
}

impl DbState {
    pub fn organize_pages(
        &self,
        space_id: &str,
        folders: &[FolderRecord],
        placements: &[PagePlacement],
    ) -> Result<(), String> {
        let json = encode(folders)?;
        let ids: HashSet<_> = folders.iter().map(|f| &f.id).collect();
        let mut seen = HashSet::new();
        if placements.iter().any(|p| {
            !seen.insert(&p.id) || p.folder_id.as_ref().is_some_and(|id| !ids.contains(id))
        }) {
            return Err("Invalid page placement".into());
        }
        let mut conn = self.lock_connection()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM pages WHERE space_id=?1",
                [space_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if count != placements.len() as i64 || count == 0 {
            return Err("Stale page order".into());
        }
        tx.execute(
            "UPDATE spaces SET folders_json=?1 WHERE id=?2",
            params![json, space_id],
        )
        .map_err(|e| e.to_string())?;
        {
            let mut update = tx
                .prepare(
                    "UPDATE pages SET folder_id=?1, order_index=?2 WHERE id=?3 AND space_id=?4",
                )
                .map_err(|e| e.to_string())?;
            for (index, p) in placements.iter().enumerate() {
                let written = update
                    .execute(params![p.folder_id, index as i64, p.id, space_id])
                    .map_err(|e| e.to_string())?;
                if written != 1 {
                    return Err("Stale page order".into());
                }
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn folder_moves_are_atomic_scoped_and_survive_reopen() -> Result<(), String> {
        let dir = tempdir().unwrap();
        let db = DbState::initialize(dir.path().into())?;
        db.conn.lock().unwrap().execute_batch("
          INSERT INTO spaces(id,name,created_at,updated_at) VALUES ('s','Library',1,1),('t','Other',1,1);
          INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES ('a','s','A',1,1),('b','s','B',1,1),('x','t','X',1,1);
        ").unwrap();
        let folder = |id: &str, parent: Option<&str>| FolderRecord {
            id: id.into(),
            name: id.into(),
            parent_id: parent.map(String::from),
        };
        let page = |id: &str, parent: Option<&str>| PagePlacement {
            id: id.into(),
            folder_id: parent.map(String::from),
        };
        let folders = [folder("a", None), folder("b", Some("a"))];
        let order = [page("b", Some("b")), page("a", None)];
        db.organize_pages("s", &folders, &order)?;
        for invalid in [
            vec![page("a", None), page("x", None)],
            vec![page("a", None), page("a", None)],
            vec![page("a", None)],
            vec![page("a", Some("missing")), page("b", None)],
        ] {
            assert!(db.organize_pages("s", &[], &invalid).is_err());
        }
        let cyclic = [folder("a", Some("b")), folder("b", Some("a"))];
        assert!(db.organize_pages("s", &cyclic, &order).is_err());
        drop(db);
        let db = DbState::initialize(dir.path().into())?;
        let snap = db.load_workspace()?;
        let moved = snap.pages.iter().find(|p| p.id == "b").unwrap();
        assert_eq!(moved.folder_id.as_deref(), Some("b"));
        assert_eq!(moved.order_index, 0);
        assert_eq!(
            snap.pages.iter().find(|p| p.id == "a").unwrap().order_index,
            1
        );
        let mut nested = moved.clone();
        nested.id = "new".into();
        db.seed_workspace(&[], &[nested.clone()], &[])?;
        nested.id = "invalid".into();
        nested.space_id = "t".into();
        assert!(db.seed_workspace(&[], &[nested], &[]).is_err());
        let mut wrong = moved.clone();
        wrong.space_id = "t".into();
        wrong.folder_id = None;
        wrong.title = "Wrong owner".into();
        assert!(db.upsert_page(&wrong).is_err());
        let mut renamed = moved.clone();
        renamed.title = "Not committed".into();
        assert!(db.seed_workspace(&[], &[renamed, wrong], &[]).is_err());
        let snap = db.load_workspace()?;
        let after = snap.pages.iter().find(|p| p.id == moved.id).unwrap();
        assert_eq!(after.title, moved.title);
        assert_eq!(after.folder_id, moved.folder_id);
        assert_eq!(db.load_workspace()?.pages.len(), 4);
        Ok(())
    }
}
