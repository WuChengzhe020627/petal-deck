//! Shared folder rules for new pages and moves. Resolve existing branches by the
//! entire reviewed identity chain. Only newly created edges are shared by name.
use super::StorageResult;
use crate::db::{navigation, FolderRecord};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(super) struct FolderPart {
    pub id: String,
    name: String,
}

pub(super) fn name(s: &str) -> bool {
    !s.is_empty()
        && s.trim() == s
        && s.chars().count() <= 80
        && !s.contains(char::is_control)
        && !s.contains(['\u{2028}', '\u{2029}'])
}

pub(super) fn valid_path(branch: Option<&[FolderPart]>, path: &[String]) -> bool {
    if path.len() > 4 || !path.iter().all(|s| name(s) && !s.contains('/')) {
        return false;
    }
    let Some(branch) = branch else { return true };
    if branch.is_empty() || branch.len() + path.len() > navigation::MAX_FOLDER_DEPTH {
        return false;
    }
    let mut seen = HashSet::new();
    branch.iter().all(|part| {
        !part.id.trim().is_empty()
            && !part.id.contains('\0')
            && seen.insert(&part.id)
            && !part.name.trim().is_empty()
            && !part.name.contains('\0')
    })
}

type Edge = (Option<String>, String);

pub(super) struct FolderTree {
    original: String,
    existing: HashMap<String, FolderRecord>,
    added: Vec<FolderRecord>,
    paths: HashMap<Edge, String>,
}

impl FolderTree {
    pub fn empty() -> Self {
        Self {
            original: "[]".to_owned(),
            existing: HashMap::new(),
            added: Vec::new(),
            paths: HashMap::new(),
        }
    }

    pub fn read(
        db: &Connection,
        id: &str,
        name: &str,
        created: i64,
    ) -> StorageResult<Option<Self>> {
        Ok(db
            .query_row(
                "SELECT folders_json FROM spaces WHERE id=?1 AND name=?2 AND created_at=?3",
                params![id, name, created],
                |r| {
                    Ok(Self {
                        existing: navigation::read(r, 0)?
                            .into_iter()
                            .map(|f| (f.id.clone(), f))
                            .collect(),
                        original: r.get(0)?,
                        ..Self::empty()
                    })
                },
            )
            .optional()?)
    }

    pub fn matches(&self, branch: Option<&[FolderPart]>, path: &[String]) -> bool {
        let mut parent = None;
        for part in branch.unwrap_or_default() {
            let Some(folder) = self.existing.get(&part.id) else {
                return false;
            };
            if folder.name != part.name || folder.parent_id.as_ref() != parent {
                return false;
            }
            parent = Some(&part.id);
        }
        // Only the first edge can clash. Every subsequent parent is new.
        !path.first().is_some_and(|name| {
            self.existing
                .values()
                .any(|f| f.parent_id.as_ref() == parent && f.name.trim() == name)
        })
    }

    pub fn extend(
        &mut self,
        parent: &mut Option<String>,
        path: &[String],
        new_id: impl Fn(usize) -> String,
    ) -> bool {
        for (level, name) in path.iter().enumerate() {
            let edge = (parent.clone(), name.clone());
            if let Some(id) = self.paths.get(&edge) {
                *parent = Some(id.clone());
                continue;
            }
            let id = new_id(level);
            if self.existing.contains_key(&id) || self.added.iter().any(|f| f.id == id) {
                return false;
            }
            self.added.push(FolderRecord {
                id: id.clone(),
                name: name.clone(),
                parent_id: parent.take(),
            });
            self.paths.insert(edge, id.clone());
            *parent = Some(id);
        }
        true
    }

    pub fn save(self, db: &Connection, space_id: &str) -> StorageResult<bool> {
        if self.added.is_empty() {
            return Ok(true);
        }
        // The original was validated as an array. Append without reserializing
        // existing entries, including unknown fields and numeric precision.
        let before = self
            .original
            .trim_end()
            .strip_suffix(']')
            .ok_or("Invalid tree")?;
        let suffix = serde_json::to_string(&self.added)?;
        let comma = if self.existing.is_empty() { "" } else { "," };
        let json = format!("{before}{comma}{}", &suffix[1..]);
        Ok(db.execute(
            "UPDATE spaces SET folders_json=?1 WHERE id=?2",
            params![json, space_id],
        )? == 1)
    }
}
