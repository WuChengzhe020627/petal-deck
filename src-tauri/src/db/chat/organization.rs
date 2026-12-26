//! A title-based classification has no content-writing capability. The only
//! allowed workspace mutations are folder additions and exact page placements.
use super::paths::{valid_path, FolderPart, FolderTree};
use super::{contains_key, matching_stage, same_json, DbState, StorageResult};
use crate::db::navigation;
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Target {
    id: String,
    name: String,
    created_at: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Move {
    id: String,
    title: String,
    created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<Vec<FolderPart>>,
    #[serde(rename = "move")]
    selected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    existing_folder: Option<Vec<FolderPart>>,
    path: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Organization {
    kind: String,
    status: String,
    target: Target,
    model: String,
    pages: Vec<Move>,
}

fn leaf(branch: &Option<Vec<FolderPart>>) -> Option<&str> {
    branch.as_ref()?.last().map(|f| f.id.as_str())
}

impl Organization {
    fn parse(value: &Value) -> Option<Self> {
        if value["kind"] != "organization" || !(1..=100).contains(&value["pages"].as_array()?.len())
        {
            return None;
        }
        let plan = Self::deserialize(value).ok()?;
        let identifier = |s: &str| !s.trim().is_empty() && !s.contains('\0');
        let timestamp = |n: i64| (0..=9_007_199_254_740_991).contains(&n);
        let mut ids = HashSet::new();
        if !matches!(plan.status.as_str(), "pending" | "applied" | "discarded")
            || !identifier(&plan.target.id)
            || !identifier(&plan.target.name)
            || !timestamp(plan.target.created_at)
            || !identifier(&plan.model)
            || plan.model.contains(char::is_whitespace)
            || plan.model.chars().count() > 200
            || plan
                .model
                .split(':')
                .skip(1)
                .any(|s| s.eq_ignore_ascii_case("online"))
            || !plan.pages.iter().all(|p| {
                identifier(&p.id)
                    && ids.insert(&p.id)
                    && timestamp(p.created_at)
                    && !p.title.contains('\0')
                    && valid_path(p.source.as_deref(), &[])
                    && valid_path(p.existing_folder.as_deref(), &p.path)
            })
            || !same_json(value, &serde_json::to_value(&plan).ok()?)
        {
            return None;
        }
        Some(plan)
    }

    // A review can change only inclusion and destination. Never let a revised
    // preview refresh its source from the database to bypass a conflict.
    fn same_sources(&self, next: &Self) -> bool {
        self.target == next.target
            && self.model == next.model
            && self.pages.len() == next.pages.len()
            && self.pages.iter().zip(&next.pages).all(|(a, b)| {
                a.id == b.id
                    && a.created_at == b.created_at
                    && a.title == b.title
                    && a.source == b.source
            })
    }

    fn check_or_move(&self, db: &Connection, apply: bool) -> StorageResult<bool> {
        let target = &self.target;
        let Some(mut tree) = FolderTree::read(db, &target.id, &target.name, target.created_at)?
        else {
            return Ok(false);
        };
        let mut selected = HashMap::new();
        let mut destinations = HashSet::new();
        for page in self.pages.iter().filter(|p| p.selected) {
            if !tree.matches(page.source.as_deref(), &[])
                || !tree.matches(page.existing_folder.as_deref(), &page.path)
                || (page.path.is_empty() && page.source == page.existing_folder)
                || !destinations.insert((
                    leaf(&page.existing_folder),
                    page.path.as_slice(),
                    page.title.trim(),
                ))
            {
                return Ok(false);
            }
            selected.insert(page.id.as_str(), page);
        }
        if apply && selected.is_empty() {
            return Ok(false);
        }
        {
            let mut stmt =
                db.prepare("SELECT id,title,created_at,folder_id FROM pages WHERE space_id=?1")?;
            let mut rows = stmt.query([&target.id])?;
            while let Some(row) = rows.next()? {
                let id: String = row.get(0)?;
                let title: String = row.get(1)?;
                let parent: Option<String> = row.get(3)?;
                if let Some(page) = selected.remove(id.as_str()) {
                    if page.title != title
                        || page.created_at != row.get::<_, i64>(2)?
                        || leaf(&page.source) != parent.as_deref()
                    {
                        return Ok(false);
                    }
                } else if destinations.contains(&(parent.as_deref(), &[][..], title.trim())) {
                    // A skipped page still occupies its place. Pages actually
                    // moving away may exchange places in this transaction.
                    return Ok(false);
                }
            }
        }
        if !selected.is_empty() {
            return Ok(false);
        }
        if !apply {
            return Ok(true);
        }
        let mut update = db.prepare(
            "UPDATE pages SET folder_id=?1 WHERE id=?2 AND space_id=?3 AND created_at=?4 AND title=?5 AND folder_id IS ?6",
        )?;
        for page in self.pages.iter().filter(|p| p.selected) {
            let mut parent = leaf(&page.existing_folder).map(str::to_owned);
            if !tree.extend(&mut parent, &page.path, |_| Uuid::new_v4().to_string())
                || update.execute(params![
                    parent,
                    page.id,
                    target.id,
                    page.created_at,
                    page.title,
                    leaf(&page.source)
                ])? != 1
            {
                return Ok(false);
            }
        }
        tree.save(db, &target.id)
    }
}

pub(super) fn valid(value: &Value) -> bool {
    Organization::parse(value).is_some()
}

pub(super) fn initial(value: &Value, origin: &str) -> bool {
    Organization::parse(value).is_some_and(|plan| {
        plan.target.id == origin
            && plan
                .pages
                .iter()
                .all(|p| p.existing_folder.is_none() && p.selected != p.path.is_empty())
    })
}

#[derive(Serialize)]
pub(crate) struct OrganizationDecision {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub navigation: Option<navigation::Snapshot>,
}

fn conflict() -> OrganizationDecision {
    OrganizationDecision {
        status: "conflict".into(),
        navigation: None,
    }
}

impl DbState {
    pub fn decide_organization(
        &self,
        message_id: &str,
        expected: Value,
        mut next: Value,
        action: &str,
    ) -> Result<OrganizationDecision, String> {
        self.chat_db(|db| {
            let (Some(old), Some(plan)) =
                (Organization::parse(&expected), Organization::parse(&next))
            else {
                return Ok(conflict());
            };
            if !matches!(action, "save" | "apply" | "discard")
                || old.status != "pending"
                || plan.status != "pending"
                || !old.same_sources(&plan)
                || (action == "discard" && !same_json(&expected, &next))
            {
                return Ok(conflict());
            }
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            // Apply may include unsaved destination edits. An exact replay of
            // that final decision may read the latest tree, never write again.
            if let Some(stored) = matching_stage(&tx, message_id, next.clone())? {
                if let Some(status @ ("applied" | "discarded")) = stored["status"].as_str() {
                    return Ok(OrganizationDecision {
                        status: status.into(),
                        navigation: (status == "applied")
                            .then(|| navigation::snapshot(&tx))
                            .transpose()?,
                    });
                }
            }
            let Some(stored) = matching_stage(&tx, message_id, expected)? else {
                return Ok(conflict());
            };
            if stored["status"] != "pending" {
                return Ok(conflict());
            }
            if action != "discard" {
                let config = self.load_config()?;
                let key = config.openrouter_api_key.trim();
                if (!key.is_empty() && contains_key(&next, key))
                    || !plan.check_or_move(&tx, action == "apply")?
                {
                    return Ok(conflict());
                }
            }
            let status = match action {
                "apply" => "applied",
                "discard" => "discarded",
                _ => "saved",
            };
            if status != "saved" {
                next["status"] = Value::String(status.into());
            }
            if tx.execute(
                "UPDATE chat_messages SET staging_payload_json=?1 WHERE id=?2 AND role='assistant'",
                params![next.to_string(), message_id],
            )? != 1
            {
                return Ok(conflict());
            }
            let navigation = (status == "applied")
                .then(|| navigation::snapshot(&tx))
                .transpose()?;
            tx.commit()?;
            Ok(OrganizationDecision {
                status: status.into(),
                navigation,
            })
        })
    }
}
