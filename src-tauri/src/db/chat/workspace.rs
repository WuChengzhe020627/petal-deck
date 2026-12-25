//! Workspace drafts live only on their assistant turn. A generation checkpoint
//! updates that one row. Only the final, reviewed snapshot can create records.
use super::{
    apply_changes, contains_key, matching_stage, same_json, validate_proposal, CardRecord, Change,
    DbState, Proposal, StorageResult,
};
use crate::db::{navigation, FolderRecord};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const SAFE_INTEGER: i64 = 9_007_199_254_740_991;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Plan {
    kind: String,
    status: String,
    target: Target,
    model: String,
    pages: Vec<Page>,
    attempts: usize,
    spent_micros: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    reserved_micros: Option<i64>,
    unpriced: bool,
    limit_micros: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Target {
    fresh: bool,
    id: String,
    name: String,
    created_at: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Page {
    id: String,
    title: String,
    path: Vec<String>,
    count: usize,
    brief: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cards: Option<Vec<CardRecord>>,
}

impl Page {
    // Construct additions ourselves. A saved draft cannot describe an edit
    // to an existing card, even if imported from an untrusted archive.
    fn additions(&self, space_id: &str) -> Option<Proposal> {
        Some(Proposal {
            page_id: self.id.clone(),
            space_id: space_id.into(),
            changes: self
                .cards
                .as_ref()?
                .iter()
                .cloned()
                .map(|after| Change {
                    before: None,
                    after,
                    remove: None,
                    note_edits: None,
                })
                .collect(),
        })
    }
}

fn uuid(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|u| {
        u.get_version_num() == 4 && u.get_variant() == uuid::Variant::RFC4122 && u.to_string() == id
    })
}

fn name(s: &str) -> bool {
    !s.is_empty()
        && s.trim() == s
        && s.chars().count() <= 80
        && !s.contains(char::is_control)
        && !s.contains(['\u{2028}', '\u{2029}'])
}

fn safe(n: i64) -> bool {
    (0..=SAFE_INTEGER).contains(&n)
}

// Imported previews can bypass the webview's provider decoder. Match the
// same restrictions on new links and on sparse matrices before displaying one.
fn safe_content(card: &CardRecord) -> bool {
    fn link(value: &Value) -> bool {
        let Some(raw) = value.as_str() else {
            return false;
        };
        if raw.is_empty() {
            return true;
        }
        let Some((scheme, _)) = raw.split_once("://") else {
            return false;
        };
        (scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
            && !raw.contains('\\')
            && !raw.contains(char::is_whitespace)
            && !raw.contains(char::is_control)
            && tauri::Url::parse(raw).is_ok_and(|url| {
                url.has_host() && url.username().is_empty() && url.password().is_none()
            })
    }
    let data = &card.data;
    if card.title.contains('\0') || contains_key(data, "\0") {
        return false;
    }
    match card.card_type.as_str() {
        "bookmark" => {
            link(&data["url"])
                && data["additional"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .all(|item| link(&item["url"]))
        }
        "accordion" => data["entries"]
            .as_array()
            .is_some_and(|rows| rows.iter().all(|row| link(&row["source"]))),
        "table" => {
            let (Some(columns), Some(rows)) = (data["columns"].as_array(), data["rows"].as_array())
            else {
                return false;
            };
            let keys: HashSet<_> = columns.iter().filter_map(|c| c["id"].as_str()).collect();
            !keys.is_empty()
                && keys.len().saturating_mul(rows.len()) <= 4096
                && rows.iter().all(|row| {
                    row["cells"]
                        .as_object()
                        .is_some_and(|cells| cells.keys().all(|key| keys.contains(key.as_str())))
                })
        }
        _ => true,
    }
}

impl Plan {
    fn parse(value: &Value) -> Option<Self> {
        if value["kind"] != "workspace" {
            return None;
        }
        let plan = Self::deserialize(value).ok()?;
        // Reject extra card fields as well as null optional properties.
        if !same_json(&serde_json::to_value(&plan).ok()?, value)
            || !matches!(plan.status.as_str(), "pending" | "applied" | "discarded")
            || plan.target.name.trim().is_empty()
            || plan.target.name.contains('\0')
            || (plan.target.fresh && !name(&plan.target.name))
            || plan.target.id.trim().is_empty()
            || plan.target.id.contains('\0')
            || plan.target.id.chars().count() > 200
            || (plan.target.fresh && !uuid(&plan.target.id))
            || !safe(plan.target.created_at)
            || plan.model.trim().is_empty()
            || plan.model.chars().count() > 200
            || plan.model.contains('\0')
            || plan.model.contains(char::is_whitespace)
            || plan
                .model
                .trim()
                .split(':')
                .skip(1)
                .any(|s| s.eq_ignore_ascii_case("online"))
            || !(1..=8).contains(&plan.pages.len())
            || plan.attempts > 16
            || !safe(plan.spent_micros)
            || !safe(plan.reserved_micros.unwrap_or_default())
            || !(0..=100_000_000).contains(&plan.limit_micros)
        {
            return None;
        }
        let mut ids = HashSet::from([&plan.target.id]);
        let mut names = HashSet::new();
        let mut count = 0;
        let mut completed = 0;
        for (i, page) in plan.pages.iter().enumerate() {
            if !uuid(&page.id)
                || !ids.insert(&page.id)
                || !name(&page.title)
                || !names.insert((&page.path, &page.title))
                || page.path.len() > 4
                || page.path.iter().any(|s| !name(s) || s.contains('/'))
                || page.brief.trim().is_empty()
                || page.brief.contains('\0')
                || page.brief.chars().count() > 1200
                || !(1..=6).contains(&page.count)
            {
                return None;
            }
            count += page.count;
            if count > 24 {
                return None;
            }
            let Some(cards) = &page.cards else { continue };
            if i != completed || page.count != cards.len() {
                return None;
            }
            // Share the original proposal checks for all nine data formats,
            // including canonical Note markup and empty media containers.
            validate_proposal(page.additions(&plan.target.id)?)?;
            for (index, card) in cards.iter().enumerate() {
                if !uuid(&card.id)
                    || !ids.insert(&card.id)
                    || !card.show_title
                    || !safe(card.created_at)
                    || !safe(card.updated_at)
                    || card.tint != "white"
                    || !safe_content(card)
                    || cards[..index].iter().any(|other| {
                        card.x < other.x + other.w
                            && other.x < card.x + card.w
                            && card.y < other.y + other.h
                            && other.y < card.y + card.h
                    })
                {
                    return None;
                }
            }
            completed += 1;
        }
        if completed > plan.attempts
            || (plan.reserved_micros.is_some()
                && (completed >= plan.attempts || completed == plan.pages.len()))
            || (plan.status == "applied" && !plan.complete())
        {
            return None;
        }
        Some(plan)
    }

    fn complete(&self) -> bool {
        self.reserved_micros.is_none() && self.pages.iter().all(|p| p.cards.is_some())
    }

    fn can_revise(&self, next: &Self, stored: &Value, proposed: &Value) -> bool {
        if self.status != "pending"
            || next.status != "pending"
            || self.target.id != next.target.id
            || self.target.fresh != next.target.fresh
            || self.target.created_at != next.target.created_at
            || (!self.target.fresh && self.target.name != next.target.name)
            || self.model != next.model
            || next.spent_micros < self.spent_micros
            || !(self.attempts..=self.attempts + 1).contains(&next.attempts)
        {
            return false;
        }
        // A provider can report more than the estimate. Always allow that
        // charge to settle. Enforce limits only before a new attempt.
        if next.attempts > self.attempts
            && (next.spent_micros < self.spent_micros + self.reserved_micros.unwrap_or_default()
                || (next.limit_micros != 0
                    && next
                        .reserved_micros
                        .is_some_and(|reserved| next.spent_micros + reserved > next.limit_micros)))
        {
            return false;
        }
        let completed = self
            .pages
            .iter()
            .take_while(|page| page.cards.is_some())
            .count();
        if self.attempts > 0 {
            // Removing unfinished pages can rescue a partial generation without
            // paying for the rest. Never drop or reorder the completed prefix.
            if next.pages.len() < completed {
                return false;
            }
            let mut prior = self.pages.iter();
            for (i, page) in next.pages.iter().enumerate() {
                if !prior.any(|old| old.id == page.id) {
                    return false;
                }
                if i < completed {
                    let old = &self.pages[i];
                    if old.id != page.id
                        || page.count != old.count
                        || page.brief != old.brief
                        || !same_json(&stored["pages"][i]["cards"], &proposed["pages"][i]["cards"])
                    {
                        return false;
                    }
                }
            }
        }
        if next.attempts > self.attempts && self.attempts + next.pages.len() > 16 + completed {
            return false;
        }
        next.pages
            .iter()
            .filter(|page| page.cards.is_some())
            .count()
            <= completed + 1
    }
}

pub(super) fn valid(value: &Value) -> bool {
    Plan::parse(value).is_some()
}

pub(super) fn initial(value: &Value, origin: &str) -> bool {
    Plan::parse(value)
        .is_some_and(|plan| plan.attempts == 0 && (plan.target.fresh || plan.target.id == origin))
}

impl DbState {
    pub fn revise_workspace_plan(
        &self,
        message_id: &str,
        expected: Value,
        next: Value,
    ) -> Result<String, String> {
        self.chat_db(|db| {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let Some(stored) = matching_stage(&tx, message_id, expected)? else {
                return Ok("conflict".into());
            };
            let key = self.load_config()?.openrouter_api_key;
            let key = key.trim();
            let (Some(old), Some(new)) = (Plan::parse(&stored), Plan::parse(&next)) else {
                return Ok("conflict".into());
            };
            if (!key.is_empty() && contains_key(&next, key))
                || !old.can_revise(&new, &stored, &next)
            {
                return Ok("conflict".into());
            }
            tx.execute(
                "UPDATE chat_messages SET staging_payload_json=?1 WHERE id=?2",
                params![next.to_string(), message_id],
            )?;
            tx.commit()?;
            Ok("saved".into())
        })
    }

    pub fn resolve_workspace_plan(
        &self,
        message_id: &str,
        expected: Value,
        apply: bool,
    ) -> Result<String, String> {
        self.chat_db(|db| {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let Some(mut stored) = matching_stage(&tx, message_id, expected)? else {
                return Ok("conflict".into());
            };
            let Some(plan) = Plan::parse(&stored) else {
                return Ok("conflict".into());
            };
            if plan.status != "pending" {
                return Ok(plan.status);
            }
            if apply {
                let key = self.load_config()?.openrouter_api_key;
                let key = key.trim();
                if !plan.complete()
                    || (!key.is_empty() && contains_key(&stored, key))
                    || !append_workspace(&tx, &plan)?
                {
                    return Ok("conflict".into());
                }
            }
            let status = if apply { "applied" } else { "discarded" };
            stored["status"] = Value::String(status.into());
            tx.execute(
                "UPDATE chat_messages SET staging_payload_json=?1 WHERE id=?2",
                params![stored.to_string(), message_id],
            )?;
            tx.commit()?;
            Ok(status.into())
        })
    }
}

// Called only inside an IMMEDIATE transaction. Read the current folder tree
// and append to it so unrelated edits made during generation survive.
fn append_workspace(db: &Connection, plan: &Plan) -> StorageResult<bool> {
    let target = &plan.target;
    let id = &target.id;
    let (mut folders, original) = if target.fresh {
        let mut names = db.prepare("SELECT name FROM spaces")?;
        let names = names.query_map([], |r| r.get::<_, String>(0))?;
        for name in names {
            if name?.trim() == target.name {
                return Ok(false);
            }
        }
        let order: i64 = db.query_row(
            "SELECT MAX(0, COALESCE(MAX(order_index),-1)+1) FROM spaces",
            [],
            |r| r.get(0),
        )?;
        if !safe(order)
            || db.execute(
                "INSERT INTO spaces(id,name,created_at,updated_at,order_index,icon,accent)
             VALUES(?1,?2,?3,?3,?4,'layers','rose') ON CONFLICT(id) DO NOTHING",
                params![id, target.name, target.created_at, order],
            )? != 1
        {
            return Ok(false);
        }
        (vec![], "[]".to_owned())
    } else {
        let existing = db
            .query_row(
                "SELECT folders_json FROM spaces WHERE id=?1 AND name=?2 AND created_at=?3",
                params![id, target.name, target.created_at],
                |r| Ok((navigation::read(r, 0)?, r.get::<_, String>(0)?)),
            )
            .optional()?;
        let Some(existing) = existing else {
            return Ok(false);
        };
        existing
    };
    let mut roots = HashSet::new();
    let mut titles =
        db.prepare("SELECT title FROM pages WHERE space_id=?1 AND folder_id IS NULL")?;
    for title in titles.query_map([id], |r| r.get::<_, String>(0))? {
        roots.insert(title?.trim().to_string());
    }
    let mut order: i64 = db.query_row(
        "SELECT MAX(0, COALESCE(MAX(order_index),-1)+1) FROM pages WHERE space_id=?1",
        [id],
        |r| r.get(0),
    )?;
    let mut paths = HashMap::<&[String], String>::new();
    for page in &plan.pages {
        if page.path.is_empty() && roots.contains(&page.title) {
            return Ok(false);
        }
        let mut parent = None;
        for (level, name) in page.path.iter().enumerate() {
            let path = &page.path[..=level];
            if let Some(existing) = paths.get(path) {
                parent = Some(existing.clone());
                continue;
            }
            let folder_id = format!("{}-f{level}", page.id);
            if folders.iter().any(|f| {
                f.id == folder_id || (f.parent_id.is_none() && level == 0 && f.name.trim() == name)
            }) {
                return Ok(false);
            }
            folders.push(FolderRecord {
                id: folder_id.clone(),
                name: name.clone(),
                parent_id: parent,
            });
            paths.insert(path, folder_id.clone());
            parent = Some(folder_id);
        }
        let Some(created) = page
            .cards
            .as_ref()
            .and_then(|cards| cards.first())
            .map(|c| c.created_at)
        else {
            return Ok(false);
        };
        if !safe(order) || db.execute(
            "INSERT INTO pages(id,space_id,title,icon,created_at,updated_at,order_index,folder_id)
             VALUES(?1,?2,?3,'file-text',?4,?4,?5,?6) ON CONFLICT(id) DO NOTHING",
            params![page.id,id,page.title,created,order,parent],
        )? != 1 {
            return Ok(false);
        }
        order += 1;
        if !apply_changes(db, page.additions(id).ok_or("Missing cards")?)? {
            return Ok(false);
        }
    }
    if !paths.is_empty() {
        // Preserve unknown fields on previously saved folders. Only the new
        // roots and their descendants belong to this draft.
        let mut saved: Vec<Value> = serde_json::from_str(&original)?;
        for folder in &folders[saved.len()..] {
            saved.push(serde_json::to_value(folder)?);
        }
        db.execute(
            "UPDATE spaces SET folders_json=?1 WHERE id=?2",
            params![serde_json::to_string(&saved)?, id],
        )?;
    }
    Ok(true)
}
