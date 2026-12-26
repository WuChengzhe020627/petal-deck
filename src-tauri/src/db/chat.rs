//! Local conversations. A saved preview and its canvas writes are one decision.
use super::{media, now_ms, CardRecord, DbState};
use crate::vault::valid_card;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

mod markdown;
mod note;
mod organization;
mod paths;
mod workspace;
pub(crate) use organization::OrganizationDecision;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub title: String,
    pub scope: String,
    pub space_id: String,
    pub page_id: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub content: String,
    pub citations: Value,
    pub stage: Option<Value>,
    pub created_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Proposal {
    space_id: String,
    page_id: String,
    changes: Vec<Change>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Change {
    before: Option<CardRecord>,
    after: CardRecord,
    note_edits: Option<Vec<note::Edit>>,
    remove: Option<HashMap<String, Vec<String>>>,
}

impl Change {
    fn deletion_count(&self) -> usize {
        let paragraphs = self
            .note_edits
            .iter()
            .flatten()
            .filter(|e| matches!(e, note::Edit::Delete { .. }))
            .count();
        paragraphs
            + self
                .remove
                .iter()
                .flat_map(|lists| lists.values())
                .map(Vec::len)
                .sum::<usize>()
    }
}

// Never interpolate model/provider content into an IPC error. In particular,
// errors parsing an imported preview can contain arbitrary strings.
type StorageResult<T> = Result<T, Box<dyn std::error::Error>>;

impl DbState {
    fn chat_db<T>(
        &self,
        work: impl FnOnce(&mut Connection) -> StorageResult<T>,
    ) -> Result<T, String> {
        let mut conn = self.lock_connection()?;
        work(&mut conn).map_err(|_| "Conversation storage failed".into())
    }

    pub fn chat_sessions(&self) -> Result<Vec<Session>, String> {
        self.chat_db(|db| {
            let mut stmt = db.prepare(
                "SELECT id, title, scope, space_id, COALESCE(page_id,''), created_at, updated_at
                 FROM chat_sessions ORDER BY updated_at DESC, rowid DESC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(Session {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    scope: r.get(2)?,
                    space_id: r.get(3)?,
                    page_id: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })?;
            Ok(rows.collect::<rusqlite::Result<_>>()?)
        })
    }

    pub fn chat_messages(&self, session_id: &str) -> Result<Vec<Message>, String> {
        self.chat_db(|db| {
            let mut stmt = db.prepare(
                "SELECT id, role, content, citations_json, staging_payload_json, created_at
                 FROM chat_messages WHERE session_id=?1 AND role IN ('user','assistant')
                 ORDER BY created_at, rowid",
            )?;
            let rows = stmt.query_map([session_id], |r| {
                let role: String = r.get(1)?;
                let stage = r
                    .get::<_, Option<String>>(4)?
                    .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                    .filter(|v| {
                        role == "assistant"
                            && (proposal(v).is_some()
                                || workspace::valid(v)
                                || organization::valid(v))
                    });
                Ok(Message {
                    id: r.get(0)?,
                    session_id: session_id.into(),
                    role,
                    content: r.get(2)?,
                    citations: serde_json::from_str(r.get_ref(3)?.as_str()?)
                        .unwrap_or_else(|_| Value::Array(Vec::new())),
                    stage,
                    created_at: r.get(5)?,
                })
            })?;
            Ok(rows.collect::<rusqlite::Result<_>>()?)
        })
    }

    // A retry must never observe half a turn. Validate both messages before
    // committing the session metadata, question and answer together.
    pub fn append_turn(
        &self,
        session: Session,
        user: Message,
        reply: Message,
        create: bool,
    ) -> Result<(), String> {
        self.chat_db(|db| {
            let tx = db.transaction()?;
            let config = self.load_config()?;
            let key = config.openrouter_api_key.trim();
            if session.id.is_empty()
                || !matches!(session.scope.as_str(), "page" | "global")
                || user.role != "user"
                || user.stage.is_some()
                || user.content.trim().is_empty()
                || reply.role != "assistant"
                || reply.created_at < user.created_at
                || (!key.is_empty() && session.title.contains(key))
            {
                return Err("Invalid turn".into());
            }
            for message in [&user, &reply] {
                if message.id.is_empty() || message.session_id != session.id
                    || (!key.is_empty() && (message.content.contains(key)
                        || contains_key(&message.citations, key)
                        || message.stage.as_ref().is_some_and(|v| contains_key(v, key))))
                {
                    return Err("Invalid message".into());
                }
            }
            if let Some(stage) = &reply.stage {
                let target_matches = proposal(stage).is_some_and(|plan|
                    plan.page_id == session.page_id && plan.space_id == session.space_id)
                    || workspace::initial(stage, &session.space_id)
                    || organization::initial(stage, &session.space_id);
                if stage["status"] != "pending" || reply.citations["stopped"] == true
                    || !target_matches
                {
                    return Err("Invalid proposal target".into());
                }
            }
            // Late turns must not resurrect a deleted conversation or replace
            // a manual rename. New sessions cannot reuse an existing ID.
            if create {
                tx.execute(
                    "INSERT INTO chat_sessions(id, title, scope, space_id, page_id, created_at, updated_at)
                     VALUES (?1,?2,?3,?4,?5,?6,?7)",
                    params![session.id, session.title, session.scope, session.space_id, session.page_id,
                            session.created_at, session.updated_at],
                )?;
            } else if tx.execute(
                "UPDATE chat_sessions SET scope=?1,space_id=?2,page_id=?3,updated_at=MAX(updated_at,?4)
                 WHERE id=?5 AND created_at=?6",
                params![session.scope,session.space_id,session.page_id,session.updated_at,
                        session.id,session.created_at],
            )? != 1 {
                return Err("Conversation changed".into());
            }
            for message in [user, reply] {
                tx.execute(
                    "INSERT INTO chat_messages(id,session_id,role,content,citations_json,staging_payload_json,created_at)
                     VALUES (?1,?2,?3,?4,?5,?6,?7)",
                    params![message.id,message.session_id,message.role,message.content,
                            message.citations.to_string(),message.stage.map(|v|v.to_string()),message.created_at],
                )?;
            }
            tx.commit()?;
            Ok(())
        })
    }

    pub fn rename_chat(&self, session_id: &str, title: &str) -> Result<(), String> {
        self.chat_db(|db| {
            let config = self.load_config()?;
            let key = config.openrouter_api_key.trim();
            if title.trim().is_empty() || (!key.is_empty() && title.contains(key)) {
                return Err("Invalid title".into());
            }
            if db.execute(
                "UPDATE chat_sessions SET title=?1,updated_at=?2 WHERE id=?3",
                params![title.trim(), now_ms(), session_id],
            )? != 1
            {
                return Err("Conversation missing".into());
            }
            Ok(())
        })
    }

    pub fn delete_chat(&self, session_id: &str) -> Result<(), String> {
        self.chat_db(|db| {
            // Older installations may lack the cascading foreign key.
            let tx = db.transaction()?;
            tx.execute(
                "DELETE FROM chat_messages WHERE session_id=?1",
                [session_id],
            )?;
            tx.execute("DELETE FROM chat_sessions WHERE id=?1", [session_id])?;
            tx.commit()?;
            Ok(())
        })
    }

    pub fn resolve_stage(
        &self,
        message_id: &str,
        expected: Value,
        apply: bool,
        confirmed_deletions: usize,
    ) -> Result<String, String> {
        self.chat_db(|db| {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let Some(stored) = matching_stage(&tx, message_id, expected)? else {
                return Ok("conflict".into());
            };
            // Tagged plans have their own lifecycle, including discard.
            if stored.get("kind").is_some() {
                return Ok("conflict".into());
            }
            match stored["status"].as_str() {
                // The renderer can merge the preview only for its own fresh
                // commit. A retry must read later edits and deletions.
                Some("applied") => return Ok("alreadyApplied".into()),
                Some("discarded") => return Ok("discarded".into()),
                Some("pending") => {}
                _ => return Ok("conflict".into()),
            }
            if apply {
                let Some(plan) = proposal(&stored) else {
                    return Ok("conflict".into());
                };
                if plan
                    .changes
                    .iter()
                    .map(Change::deletion_count)
                    .sum::<usize>()
                    != confirmed_deletions
                    || !apply_changes(&tx, plan)?
                {
                    // Drop rolls back all earlier cards, FTS rows and chunks.
                    return Ok("conflict".into());
                }
            }
            finish_stage(tx, message_id, stored, apply)
        })
    }
}

// An ignored UPDATE succeeds in SQLite but records no decision. Keep the
// preview and all related workspace writes on the same side of the commit.
fn update_stage(
    tx: &rusqlite::Transaction<'_>,
    message_id: &str,
    value: &Value,
) -> StorageResult<bool> {
    Ok(tx.execute(
        "UPDATE chat_messages SET staging_payload_json=?1 WHERE id=?2 AND role='assistant'",
        params![value.to_string(), message_id],
    )? == 1)
}

fn finish_stage(
    tx: rusqlite::Transaction<'_>,
    message_id: &str,
    mut stored: Value,
    apply: bool,
) -> StorageResult<String> {
    let status = if apply { "applied" } else { "discarded" };
    stored["status"] = Value::String(status.into());
    if !update_stage(&tx, message_id, &stored)? {
        return Ok("conflict".into());
    }
    tx.commit()?;
    Ok(status.into())
}

// Compare the entire preview, not just the ID. Restores may reuse IDs.
// On a retry the only difference allowed is a completed decision.
fn matching_stage(
    db: &Connection,
    message_id: &str,
    mut expected: Value,
) -> StorageResult<Option<Value>> {
    let raw: Option<String> = db
        .query_row(
            "SELECT staging_payload_json FROM chat_messages
         WHERE id=?1 AND role='assistant' AND staging_payload_json IS NOT NULL",
            [message_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(stored) = raw.and_then(|s| serde_json::from_str::<Value>(&s).ok()) else {
        return Ok(None);
    };
    if !expected.is_object()
        || (expected["status"] != "pending" && expected["status"] != stored["status"])
    {
        return Ok(None);
    }
    expected["status"] = stored["status"].clone();
    Ok(same_json(&expected, &stored).then_some(stored))
}

fn contains_key(value: &Value, key: &str) -> bool {
    match value {
        Value::String(text) => text.contains(key),
        Value::Array(list) => list.iter().any(|v| contains_key(v, key)),
        Value::Object(map) => map
            .iter()
            .any(|(name, v)| name.contains(key) || contains_key(v, key)),
        _ => false,
    }
}

fn proposal(value: &Value) -> Option<Proposal> {
    if value.get("kind").is_some()
        || !matches!(
            value["status"].as_str(),
            Some("pending" | "applied" | "discarded")
        )
        || !(1..=24).contains(&value["changes"].as_array()?.len())
    {
        return None;
    }
    let plan: Proposal = serde_json::from_value(value.clone()).ok()?;
    validate_proposal(plan)
}

fn validate_proposal(plan: Proposal) -> Option<Proposal> {
    let mut ids = HashSet::new();
    for change in &plan.changes {
        let c = &change.after;
        let (min_w, min_h) = if c.card_type == "flowchart" {
            (5, 15)
        } else {
            (3, 12)
        };
        if c.id.is_empty()
            || !ids.insert(&c.id)
            || c.page_id != plan.page_id
            || !(min_w..=12).contains(&c.w)
            || !(0..=12 - c.w).contains(&c.x)
            || !(min_h..=1000).contains(&c.h)
            || !(0..=1_000_000).contains(&c.y)
            || c.title.contains('\0')
            || (change.before.is_none() && contains_key(&c.data, "\0"))
            || !valid_card(&c.card_type, &c.data)
        {
            return None;
        }
        if let Some(old) = &change.before {
            if old.id != c.id
                || old.page_id != c.page_id
                || old.created_at != c.created_at
                || old.card_type != c.card_type
                || old.tint != c.tint
                || old.show_title != c.show_title
                || !valid_card(&old.card_type, &old.data)
            {
                return None;
            }
        }
        let prior = change.before.as_ref().map(|old| &old.data);
        let retained = if let Some(remove) = &change.remove {
            Some(retain_items(&c.card_type, prior?, &c.data, remove)?)
        } else {
            None
        };
        let base = retained.as_ref().or(prior).unwrap_or(&Value::Null);
        if change.note_edits.is_some() && c.card_type != "note"
            || !keeps_structure(&c.card_type, base, &c.data)
            || (c.card_type == "table" && !valid_matrix(base, &c.data))
        {
            return None;
        }
        match c.card_type.as_str() {
            "note" => {
                let old = prior.and_then(|d| d["html"].as_str()).unwrap_or("");
                let html = c.data["html"].as_str()?;
                if let Some(edits) = &change.note_edits {
                    if note::replay(old, edits)? != html {
                        return None;
                    }
                } else if !markdown::blocks(html.strip_prefix(old)?) {
                    return None;
                }
            }
            "media" => {
                // Only the separate upload path can introduce vault references.
                if !prior.map_or_else(
                    || c.data["items"].as_array().is_some_and(Vec::is_empty),
                    |data| data == &c.data,
                ) {
                    return None;
                }
                let mut data = c.data.clone();
                if media::strip_paths(&mut data) {
                    return None;
                }
            }
            _ => {}
        }
    }
    Some(plan)
}

// Manual imports can contain historical free text. Only validate cells that
// the proposal actually changes, including conversions to choice columns.
fn valid_matrix(base: &Value, data: &Value) -> bool {
    let columns = data["columns"].as_array().unwrap();
    let rows = data["rows"].as_array().unwrap();
    if columns.is_empty() || (columns.len().saturating_mul(rows.len()) > 4096 && base != data) {
        return false;
    }
    let mut choices = HashMap::new();
    let mut keys = HashSet::new();
    for (i, col) in columns.iter().enumerate() {
        keys.insert(col["id"].as_str().unwrap());
        if col["kind"] == "status" {
            let allowed: HashSet<&str> = match col["options"].as_array() {
                Some(options) => options.iter().filter_map(Value::as_str).collect(),
                None => [
                    "Active",
                    "Ready",
                    "Complete",
                    "In Review",
                    "Planned",
                    "Paused",
                ]
                .into_iter()
                .collect(),
            };
            choices.insert(
                col["id"].as_str().unwrap(),
                (base["columns"][i]["kind"] == "status", allowed),
            );
        }
    }
    rows.iter().enumerate().all(|(i, row)| {
        row["cells"].as_object().unwrap().iter().all(|(id, value)| {
            if !keys.contains(id.as_str()) {
                return base["rows"][i]["cells"].get(id) == Some(value);
            }
            choices
                .get(id.as_str())
                .is_none_or(|(unchanged_kind, allowed)| {
                    (*unchanged_kind && base["rows"][i]["cells"][id] == *value)
                        || value == ""
                        || value.as_str().is_some_and(|s| allowed.contains(s))
                })
        })
    })
}

// Only the reviewed IDs may disappear. A node removal must explicitly
// account for each incident edge, including edges not in the source chunk.
fn retain_items(
    kind: &str,
    prior: &Value,
    after: &Value,
    remove: &HashMap<String, Vec<String>>,
) -> Option<Value> {
    if remove.is_empty() {
        return None;
    }
    let mut retained = prior.clone();
    for (name, ids) in remove {
        if !matches!(
            (kind, name.as_str()),
            ("table", "rows")
                | ("flowchart", "nodes" | "edges")
                | ("directory" | "accordion", "entries")
                | ("timeline", "events")
        ) {
            return None;
        }
        let removed: HashSet<&str> = ids.iter().map(String::as_str).collect();
        if ids.is_empty()
            || ids.len() != removed.len()
            || after[name]
                .as_array()?
                .iter()
                .any(|v| removed.contains(v["id"].as_str().unwrap_or_default()))
        {
            return None;
        }
        let items = retained[name].as_array_mut()?;
        let old_len = items.len();
        items.retain(|v| !removed.contains(v["id"].as_str().unwrap_or_default()));
        if items.len() + removed.len() != old_len || (name != "edges" && items.is_empty()) {
            return None;
        }
    }
    if kind == "flowchart" && !valid_card(kind, &retained) {
        return None;
    }
    Some(retained)
}

// Apply the same link policy to generated pages and individual edits.
// Unchanged historical strings are left intact by keeps_structure.
fn valid_link(value: &Value) -> bool {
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

// Patches can add records and change fields, but must preserve the identity
// of every retained row, column, event, entry, node and edge.
// Unknown fields, including nested extension data, must be left alone.
fn keeps_structure(kind: &str, before: &Value, after: &Value) -> bool {
    if before == after {
        return true;
    }
    let allowed: &[&str] = match kind {
        "note" => &["html"],
        "metric" => &["value", "label", "caption", "citation", "additional"],
        "bookmark" => &["title", "url", "note", "additional"],
        "metric-item" => &["id", "value", "label", "caption", "citation"],
        "bookmark-item" => &["id", "title", "url", "note"],
        "media" => &["items"],
        "table" => &["columns", "rows"],
        "timeline" => &["events"],
        "flowchart" => &["nodes", "edges"],
        "directory" | "accordion" => &["entries"],
        "columns" => &["id", "label", "kind", "options"],
        "rows" => &["id", "cells"],
        "events" => &["id", "date", "title", "detail"],
        "nodes" => &["id", "x", "y", "label", "tint"],
        "edges" => &["id", "source", "target", "label", "bidirectional", "dashed"],
        "contact" => &["id", "label", "primary", "secondary", "tag"],
        "entry" => &["id", "category", "title", "detail", "source"],
        _ => return false,
    };
    // An all-empty tile is hidden by the reader. Reject implicit deletions
    // and newly appended blank items even if the caller preserved the ID.
    if matches!(
        kind,
        "bookmark" | "metric" | "bookmark-item" | "metric-item"
    ) {
        let visible = |data: &Value| {
            allowed
                .iter()
                .any(|&key| key != "id" && data[key].as_str().is_some_and(|s| !s.trim().is_empty()))
        };
        if !visible(after) && (visible(before) || (before.is_null() && kind.ends_with("-item"))) {
            return false;
        }
    }
    let Some(fields) = after.as_object() else {
        return false;
    };
    if before
        .as_object()
        .is_some_and(|old| old.keys().any(|k| !fields.contains_key(k)))
    {
        return false;
    }
    fields.iter().all(|(key, value)| {
        let old = before.get(key);
        if old == Some(value) {
            return true;
        }
        if !allowed.contains(&key.as_str()) {
            return false;
        }
        if matches!(
            (kind, key.as_str()),
            ("bookmark" | "bookmark-item", "url") | ("entry", "source")
        ) {
            return valid_link(value);
        }
        if key == "options" && kind == "columns" {
            return before.is_null() && after["kind"] == "status";
        }
        if key == "cells" {
            return old
                .and_then(Value::as_object)
                .is_none_or(|cells| cells.keys().all(|k| value.get(k).is_some()));
        }
        let Some(items) = value.as_array() else {
            return true;
        };
        let previous = old
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let row_kind = match kind {
            "metric" => "metric-item",
            "bookmark" => "bookmark-item",
            "directory" => "contact",
            "accordion" => "entry",
            _ => key,
        };
        items.len() >= previous.len()
            && items.iter().enumerate().all(|(i, item)| {
                let prior = previous.get(i);
                prior.is_none_or(|p| p["id"] == item["id"])
                    && keeps_structure(row_kind, prior.unwrap_or(&Value::Null), item)
            })
    })
}

// A JS round trip normalizes 1.0 to 1. Never round a large integer just to
// make a baseline match: it may belong to an extension field.
fn same_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(k, v)| y.get(k).is_some_and(|other| same_json(v, other)))
        }
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(l, r)| same_json(l, r))
        }
        (Value::Number(x), Value::Number(y)) if x.is_f64() != y.is_f64() => x
            .as_f64()
            .is_some_and(|n| n.abs() <= 9_007_199_254_740_991.0 && Some(n) == y.as_f64()),
        _ => a == b,
    }
}

fn matches_baseline(db: &Connection, old: &CardRecord, raw: &Value) -> StorageResult<bool> {
    if old.card_type != "media" {
        return Ok(same_json(raw, &old.data));
    }
    let mut display = raw.clone();
    media::strip_paths(&mut display);
    let Some(items) = display.get_mut("items").and_then(Value::as_array_mut) else {
        return Ok(false);
    };
    let mut lookup = db.prepare_cached("SELECT rel_path, size_bytes FROM assets WHERE id=?1")?;
    for item in items {
        let Some(id) = item["assetId"].as_str() else {
            continue;
        };
        if let Some((rel, size)) = lookup
            .query_row([id], |r| Ok((r.get::<_, String>(0)?, r.get(1)?)))
            .optional()?
        {
            media::resolve_metadata(item, &rel, size);
        }
    }
    Ok(same_json(&display, &old.data))
}

fn apply_changes(db: &Connection, mut plan: Proposal) -> StorageResult<bool> {
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM pages WHERE id=?1 AND space_id=?2)",
        params![plan.page_id, plan.space_id],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(false);
    }
    for change in &mut plan.changes {
        let c = &mut change.after;
        if let Some(old) = &change.before {
            let data: Option<String> = db.query_row(
                "SELECT data_json FROM cards WHERE id=?1 AND page_id=?2 AND type=?3 AND title=?4
                 AND show_title=?5 AND x=?6 AND y=?7 AND w=?8 AND h=?9 AND tint=?10
                 AND created_at=?11 AND updated_at=?12",
                params![old.id, old.page_id, old.card_type, old.title, old.show_title, old.x, old.y,
                    old.w, old.h, old.tint, old.created_at, old.updated_at], |r| r.get(0),
            ).optional()?;
            let Some(raw) = data.and_then(|s| serde_json::from_str(&s).ok()) else {
                return Ok(false);
            };
            if !matches_baseline(db, old, &raw)? {
                return Ok(false);
            }
            if old.data == c.data {
                if old.title == c.title {
                    // A geometry-only update cannot change any index text.
                    db.execute(
                        "UPDATE cards SET x=?1,y=?2,w=?3,h=?4,updated_at=?5 WHERE id=?6",
                        params![c.x, c.y, c.w, c.h, c.updated_at, c.id],
                    )?;
                    continue;
                }
                c.data = raw;
            }
        } else if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM cards WHERE id=?1)",
            [&c.id],
            |r| r.get::<_, bool>(0),
        )? {
            return Ok(false);
        }
        DbState::write_card(db, c)?;
    }
    // Check final positions only, so a batch can swap two cards. Even a new
    // obstacle inserted between preview and commit aborts the whole decision.
    for change in &plan.changes {
        let c = &change.after;
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM cards WHERE page_id=?1 AND id<>?2
             AND x<?3 AND x+w>?4 AND y<?5 AND y+h>?6)",
            params![c.page_id, c.id, c.x + c.w, c.x, c.y + c.h, c.y],
            |r| r.get::<_, bool>(0),
        )? {
            return Ok(false);
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    mod organization;
    mod workspace;

    fn session() -> Session {
        Session {
            id: "thread".into(),
            title: "Question".into(),
            scope: "page".into(),
            space_id: "s".into(),
            page_id: "p".into(),
            created_at: 1,
            updated_at: 1,
        }
    }

    fn message(id: &str, stage: Option<Value>) -> Message {
        Message {
            id: id.into(),
            session_id: "thread".into(),
            role: "assistant".into(),
            content: "Answer [1]".into(),
            citations: json!({"sources":[{"number":1}]}),
            stage,
            created_at: 2,
        }
    }

    fn question(id: &str) -> Message {
        Message {
            role: "user".into(),
            content: "Question".into(),
            citations: json!([]),
            created_at: 1,
            ..message(id, None)
        }
    }

    fn fixture(path: &std::path::Path) -> StorageResult<DbState> {
        let db = DbState::initialize(path.into())?;
        db.conn.lock().unwrap().execute_batch(
            "INSERT INTO spaces(id,name,created_at,updated_at) VALUES ('s','Research',1,1);
             INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES ('p','s','Samples',1,1);"
        )?;
        Ok(db)
    }

    fn note(id: &str, x: i64) -> Value {
        json!({
            "id":id, "pageId":"p", "type":"note", "title":"Draft", "showTitle":true,
            "x":x, "y":0, "w":6, "h":12, "tint":"white",
            "data":{"html":"<p>Source</p>"}, "createdAt":1, "updatedAt":1
        })
    }

    fn stage(changes: Value) -> Value {
        json!({"status":"pending", "spaceId":"s", "pageId":"p", "changes":changes})
    }

    #[test]
    fn history_survives_restart_and_deletion_is_permanent() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        db.save_config(&super::super::AppConfig {
            openrouter_api_key: "local-key-only".into(),
            ..Default::default()
        })?;
        let mut bad = message("leak", None);
        bad.citations = json!({"sources":[{"content":"echo local-key-only"}]});
        assert!(db
            .append_turn(session(), question("user"), bad, true)
            .is_err());
        assert!(db.chat_sessions()?.is_empty());
        db.append_turn(session(), question("user"), message("a", None), true)?;
        assert!(db.rename_chat("thread", "local-key-only").is_err());
        db.rename_chat("thread", "Updated")?;
        // The duplicate reply must also roll back the preceding question.
        assert!(db
            .append_turn(session(), question("other"), message("a", None), false)
            .is_err());
        drop(db);
        let db = DbState::initialize(root.path().into())?;
        assert_eq!(db.chat_sessions()?[0].title, "Updated");
        let history = db.chat_messages("thread")?;
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].role, "user");
        assert_eq!(history[1].citations["sources"][0]["number"], 1);
        db.append_turn(session(), question("next"), message("b", None), false)?;
        assert_eq!(db.chat_sessions()?[0].title, "Updated");
        db.delete_chat("thread")?;
        assert!(db
            .append_turn(session(), question("old"), message("late", None), false)
            .is_err());
        assert!(db.chat_sessions()?.is_empty() && db.chat_messages("thread")?.is_empty());
        Ok(())
    }

    #[test]
    fn failed_second_insert_rolls_back_new_conversation_and_retry_writes_once() -> StorageResult<()>
    {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        db.conn.lock().unwrap().execute_batch(
            "CREATE TRIGGER fail_reply BEFORE INSERT ON chat_messages
             WHEN NEW.role='assistant' BEGIN SELECT RAISE(ABORT, 'forced'); END;",
        )?;
        let send = || db.append_turn(session(), question("user"), message("a", None), true);
        assert!(send().is_err());
        assert!(db.chat_sessions()?.is_empty());
        assert!(db.chat_messages("thread")?.is_empty());
        db.conn
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER fail_reply")?;
        send()?;
        assert!(send().is_err());
        assert_eq!(db.chat_sessions()?.len(), 1);
        assert_eq!(db.chat_messages("thread")?.len(), 2);
        Ok(())
    }

    #[test]
    fn ignored_decision_rolls_back_the_card_and_index() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let plan = stage(json!([{"before":null, "after":note("new", 0)}]));
        db.append_turn(
            session(),
            question("q"),
            message("a", Some(plan.clone())),
            true,
        )?;
        db.conn.lock().unwrap().execute_batch(
            "CREATE TRIGGER skip_decision BEFORE UPDATE OF staging_payload_json ON chat_messages
             BEGIN SELECT RAISE(IGNORE); END;",
        )?;
        assert_eq!(db.resolve_stage("a", plan.clone(), true, 0)?, "conflict");
        assert!(db.load_workspace()?.cards.is_empty());
        assert!(db.search_cards("Source")?.is_empty());
        assert_eq!(db.chat_messages("thread")?[1].stage, Some(plan));
        Ok(())
    }

    #[test]
    fn apply_checks_exact_preview_swaps_and_replays_once() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let mut old = note("a", 0);
        old["data"] = json!({"html":"<p><em>Original</em></p>","extension":{"extra":1}});
        db.upsert_card(&serde_json::from_value(old.clone())?)?;
        let mut next = old.clone();
        next["x"] = json!(6);
        next["data"]["html"] = json!("<p><em>Original</em></p><p>Indexed</p>");
        let plan = stage(json!([
            {"before":null,"after":note("b",0)},
            {"before":old,"after":next}
        ]));
        db.append_turn(
            session(),
            question("user"),
            message("a", Some(plan.clone())),
            true,
        )?;
        assert_eq!(db.load_workspace()?.cards.len(), 1);
        let mut forged = plan.clone();
        forged["changes"][1]["after"]["title"] = json!("Unexpected");
        assert_eq!(db.resolve_stage("a", forged, true, 0)?, "conflict");
        // Fail only the last step, after card and index writes already ran.
        db.conn.lock().unwrap().execute_batch(
            "CREATE TRIGGER fail_decision BEFORE UPDATE ON chat_messages
             BEGIN SELECT RAISE(ABORT, 'forced'); END;",
        )?;
        assert!(db.resolve_stage("a", plan.clone(), true, 0).is_err());
        assert_eq!(db.load_workspace()?.cards.len(), 1);
        assert!(db.search_cards("Indexed")?.is_empty());
        db.conn
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER fail_decision")?;
        drop(db);
        let db = DbState::initialize(root.path().into())?;
        assert_eq!(db.resolve_stage("a", plan.clone(), true, 0)?, "applied");
        for apply in [true, false] {
            assert_eq!(
                db.resolve_stage("a", plan.clone(), apply, 0)?,
                "alreadyApplied"
            );
        }
        let cards = db.load_workspace()?.cards;
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[1].data, next["data"]);
        assert_eq!(db.search_cards("Indexed")?, ["a"]);
        let row = db.chat_messages("thread")?.pop().unwrap();
        assert_eq!(row.stage.unwrap()["status"], "applied");
        Ok(())
    }

    #[test]
    fn a_stale_or_deleted_target_and_new_obstacles_block_the_whole_batch() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let old = note("a", 6);
        let mut next = old.clone();
        next["title"] = json!("Revision");
        let plan = stage(json!([
            {"before":null,"after":note("b",0)},
            {"before":old,"after":next}
        ]));
        db.append_turn(
            session(),
            question("user"),
            message("a", Some(plan.clone())),
            true,
        )?;
        let apply = || db.resolve_stage("a", plan.clone(), true, 0);
        let mut changed = old.clone();
        changed["data"]["html"] = json!("<p>Concurrent edit</p>");
        db.upsert_card(&serde_json::from_value(changed)?)?;
        assert_eq!(apply()?, "conflict");
        assert_eq!(db.search_cards("Concurrent")?, ["a"]);
        let mut touched = old.clone();
        touched["updatedAt"] = json!(2);
        db.upsert_card(&serde_json::from_value(touched)?)?;
        assert_eq!(apply()?, "conflict");
        db.delete_card("a")?;
        assert_eq!(apply()?, "conflict");
        assert!(db.load_workspace()?.cards.is_empty());
        db.upsert_card(&serde_json::from_value(old)?)?;
        db.upsert_card(&serde_json::from_value(note("obstacle", 0))?)?;
        assert_eq!(apply()?, "conflict");
        assert!(db.search_cards("Revision")?.is_empty());
        db.delete_card("obstacle")?;
        assert_eq!(db.resolve_stage("a", plan.clone(), false, 0)?, "discarded");
        assert_eq!(apply()?, "discarded");
        assert_eq!(db.load_workspace()?.cards.len(), 1);
        Ok(())
    }

    #[test]
    fn legacy_media_metadata_and_js_number_normalization_match_the_displayed_snapshot(
    ) -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let mut card = note("m", 0);
        card["type"] = json!("media");
        card["data"] = json!({"items":[]});
        db.upsert_card(&serde_json::from_value(card)?)?;
        db.store_asset(super::super::StoreAssetInput {
            space_id: "s".into(),
            page_id: "p".into(),
            card_id: "m".into(),
            original_name: "Memo.txt".into(),
            before_item_id: None,
            bytes: b"Research notes".to_vec(),
        })?;
        db.conn.lock().unwrap().execute(
            "UPDATE cards SET data_json=json_set(data_json, '$.items[0].mimeType','image/png',
              '$.items[0].sizeBytes',1) WHERE id='m'",
            [],
        )?;
        let mut before = db.load_workspace()?.cards.remove(0);
        media::strip_paths(&mut before.data);
        assert_eq!(before.data["items"][0]["mimeType"], "text/plain");
        let mut after = before.clone();
        after.title = "Findings".into();
        let plan = stage(json!([{"before":before,"after":after}]));
        db.append_turn(
            session(),
            question("user"),
            message("media", Some(plan.clone())),
            true,
        )?;
        assert_eq!(db.resolve_stage("media", plan, true, 0)?, "applied");
        assert_eq!(db.search_cards("Findings")?, ["m"]);
        let raw: String = db.conn.lock().unwrap().query_row(
            "SELECT json_extract(data_json,'$.items[0].mimeType') FROM cards WHERE id='m'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(raw, "image/png");
        assert!(same_json(&json!({"x":[1.0]}), &json!({"x":[1]})));
        assert!(!same_json(
            &json!(9007199254740992.0),
            &json!(9007199254740993_u64)
        ));
        Ok(())
    }

    #[test]
    fn revisions_and_removals_require_exact_consent_and_replay_once() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let mut old = note("a", 0);
        let html = concat!(
            "<h2>Capacity</h2><p>最多 <strong>60 人</strong>，<a href=\"https://example.org/\">more</a></p>",
            "<p>Outdated</p><ul data-type=\"taskList\"><li data-type=\"taskItem\" data-checked=\"true\">",
            "<label><input type=\"checkbox\" checked></label><div><p>Tea &amp; Coffee</p></div></li></ul>"
        );
        old["data"] = json!({"html":html,"extension":{"keep":true}});
        db.upsert_card(&serde_json::from_value(old.clone())?)?;
        let mut after = old.clone();
        after["data"]["html"] = json!(html
            .replace("60 人", "48 人")
            .replace("<p>Outdated</p>", "")
            .replace("Tea &amp; Coffee", "Water &amp; &lt;tea&gt;"));
        let mut table = note("b", 6);
        table["type"] = json!("table");
        table["data"] = json!({"columns":[{"id":"c","label":"Item","kind":"text"},
            {"id":"topic","label":"Topic","kind":"text"}], "rows":[
            {"id":"a","cells":{"c":"Retired","topic":"Optics"},"mergeKeys":{"topic":"pair"}},
            {"id":"b","cells":{"c":"Keep","topic":""},"mergeKeys":{"topic":"pair"},"extra":1}]});
        db.upsert_card(&serde_json::from_value(table.clone())?)?;
        let mut next = table.clone();
        next["data"]["rows"] = json!([{"id":"b","cells":{"c":"Current","topic":"Optics"},
            "mergeKeys":{"topic":"pair"},"extra":1}]);
        let plan = stage(json!([
            {"before":old,"after":after,"noteEdits":[
                {"find":"Tea & Coffee","replace":"Water & <tea>"},
                {"deleteParagraph":"Outdated"},
                {"find":"最多 60 人","replace":"最多 48 人"}
            ]},
            {"before":table,"after":next,"remove":{"rows":["a"]}}
        ]));
        for forged_html in [
            html.replace("https:", "http:"),
            "<p>Wrong</p>".into(),
            "<p><script>hidden</script></p>".into(),
        ] {
            let mut forged = plan.clone();
            forged["changes"][0]["after"]["data"]["html"] = json!(forged_html);
            assert!(proposal(&forged).is_none());
        }
        let mut forged = plan.clone();
        forged["changes"][1]["after"]["data"]["rows"][0]["extra"] = json!(2);
        assert!(proposal(&forged).is_none());
        for remove in [
            json!({"columns":["c"]}),
            json!({"rows":["b"]}),
            json!({"rows":["a","a"]}),
            json!({}),
            json!(null),
        ] {
            let mut forged = plan.clone();
            forged["changes"][1]["remove"] = remove;
            assert!(proposal(&forged).is_none());
        }
        db.append_turn(
            session(),
            question("q"),
            message("reply", Some(plan.clone())),
            true,
        )?;
        drop(db);
        let db = DbState::initialize(root.path().into())?;
        for count in [0, 1, 3] {
            assert_eq!(
                db.resolve_stage("reply", plan.clone(), true, count)?,
                "conflict"
            );
        }
        assert_eq!(db.search_cards("Retired")?, ["b"]);
        assert_eq!(db.search_cards("Outdated")?, ["a"]);
        for status in ["applied", "alreadyApplied"] {
            assert_eq!(db.resolve_stage("reply", plan.clone(), true, 2)?, status);
        }
        assert!(db.search_cards("Retired")?.is_empty());
        assert!(db.search_cards("Outdated")?.is_empty());
        assert_eq!(db.search_cards("Current")?, ["b"]);
        assert_eq!(db.search_cards("Optics")?, ["b"]);
        assert_eq!(db.search_cards("Water")?, ["a"]);
        Ok(())
    }

    #[test]
    fn graph_removals_include_incident_edges_and_keep_existing_nodes() {
        let mut old = note("graph", 0);
        old["type"] = json!("flowchart");
        old["h"] = json!(18);
        old["data"] = json!({
            "nodes":[{"id":"a","x":0,"y":0,"tint":"rose","label":"A"},
                     {"id":"b","x":0,"y":100,"tint":"rose","label":"B"}],
            "edges":[{"id":"e","label":"Next","source":"a","target":"b","bidirectional":false,"dashed":false}]
        });
        let mut after = old.clone();
        after["data"]["nodes"] = json!([old["data"]["nodes"][1]]);
        after["data"]["edges"] = json!([]);
        let removal = |remove: Value| stage(json!([{"before":old,"after":after,"remove":remove}]));
        assert!(proposal(&removal(json!({"nodes":["a"],"edges":["e"]}))).is_some());
        assert!(proposal(&removal(json!({"nodes":["a"]}))).is_none());
        assert!(proposal(&removal(json!({"nodes":["a","b"],"edges":["e"]}))).is_none());
        assert!(proposal(&removal(json!({"nodes":["b"],"edges":["e"]}))).is_none());
        let mut forged = removal(json!({"nodes":["a"]}));
        let mut edge = old["data"]["edges"][0].clone();
        edge["source"] = json!("b");
        forged["changes"][0]["after"]["data"]["edges"] = json!([edge]);
        assert!(proposal(&forged).is_none());
    }

    #[test]
    fn note_edits_reject_ambiguous_quotes_and_code_or_attribute_changes() {
        let mixed = "<p>1\u{a0}kg &amp; 2&nbsp;kg Old!</p>";
        let patch = note::Edit::Inline {
            find: "Old".into(),
            html: "<em>New</em>".into(),
        };
        assert_eq!(
            note::replay(mixed, &[patch]),
            Some(mixed.replace("Old", "<em>New</em>"))
        );
        let edit = |html: &str, values: Value| {
            note::replay(html, &serde_json::from_value::<Vec<_>>(values).unwrap())
        };
        for (html, patches) in [
            (
                "<p>Same</p><p>Same</p>",
                json!([{"find":"Same","replace":"Different"}]),
            ),
            ("<p>Only</p><p></p>", json!([{"deleteParagraph":"Only"}])),
            (
                "<p>Stay</p><ul><li><p>Task</p></li></ul>",
                json!([{"deleteParagraph":"Task"}]),
            ),
            (
                "<p>Old <em>price</em></p>",
                json!([{"find":"Old price","replace":"Cost"}]),
            ),
            (
                "<p>Test</p>",
                json!([{"find":"es","replace":"ix"},{"find":"Test","replace":"Next"}]),
            ),
            (
                "<pre><code>test</code></pre>",
                json!([{"find":"test","replace":"Changed"}]),
            ),
            (
                "<p><a href='https://example.org'>Link</a></p>",
                json!([{"find":"example.org","replace":"example.com"}]),
            ),
        ] {
            assert!(edit(html, patches).is_none());
        }
        assert!(serde_json::from_value::<note::Edit>(
            json!({"find":"abc","replace":"def","deleteParagraph":"abc"})
        )
        .is_err());
    }

    #[test]
    fn markdown_apply_reopens_exactly_and_indexes_formula_sources() -> StorageResult<()> {
        let root = tempdir()?;
        let db = fixture(root.path())?;
        let html = concat!(
            "<h1>Geometry</h1><p>Area<span data-petal-math=\"inline\">r^2</span>units</p>",
            "<table><tbody><tr><th><p>City</p></th><th><p>Value</p></th></tr>",
            "<tr><td><p>Vienna</p></td><td><p>Seven</p></td></tr></tbody></table>",
            "<div data-petal-math=\"block\">\\sqrt{3} &lt; 2</div>"
        );
        let mut card = note("math", 0);
        card["data"]["html"] = json!(html);
        let create = stage(json!([{"before":null, "after":card}]));
        db.append_turn(
            session(),
            question("q"),
            message("a", Some(create.clone())),
            true,
        )?;
        assert!(db.search_cards("Vienna")?.is_empty());
        assert_eq!(db.resolve_stage("a", create, true, 0)?, "applied");
        assert_eq!(db.search_cards("Area r^2 units")?, ["math"]);
        assert_eq!(db.search_cards("City Value Vienna Seven")?, ["math"]);
        assert_eq!(db.search_cards("\\sqrt{3} < 2")?, ["math"]);
        assert!(db.search_cards("petal-math")?.is_empty());

        let mut appended = card.clone();
        let extended = format!("{html}<ul><li><p>Appendix</p></li></ul>");
        appended["data"]["html"] = json!(extended);
        let append = stage(json!([{"before":card, "after":appended}]));
        db.append_turn(
            session(),
            question("q2"),
            message("a2", Some(append.clone())),
            false,
        )?;
        assert_eq!(db.resolve_stage("a2", append, true, 0)?, "applied");

        let replacement = "<strong>Eight</strong> <span data-petal-math=\"inline\">2^3</span>";
        let mut updated = appended.clone();
        updated["data"]["html"] = json!(extended.replace("Seven", replacement));
        let update = stage(json!([{"before":appended, "after":updated,
            "noteEdits":[{"find":"Seven","inlineHtml":replacement}]}]));
        let mut forged = update.clone();
        forged["changes"][0]["after"]["data"]["html"] = json!(extended.replace("Seven", "Wrong"));
        assert!(proposal(&forged).is_none());
        db.append_turn(
            session(),
            question("q3"),
            message("a3", Some(update.clone())),
            false,
        )?;
        drop(db);
        let db = DbState::initialize(root.path().into())?;
        assert_eq!(db.chat_messages("thread")?[5].stage.as_ref(), Some(&update));
        for status in ["applied", "alreadyApplied"] {
            assert_eq!(db.resolve_stage("a3", update.clone(), true, 0)?, status);
        }
        assert_eq!(db.load_workspace()?.cards[0].data, updated["data"]);
        assert!(db.search_cards("Seven")?.is_empty());
        assert_eq!(db.search_cards("Eight 2^3")?, ["math"]);
        Ok(())
    }

    #[test]
    fn markdown_edits_protect_math_atoms_and_surrounding_marks() {
        let html = concat!(
            "<table><colgroup><col style=\"width: 20px\"></colgroup><tbody>",
            "<tr><td colspan=\"1\"><p>Old</p></td></tr></tbody></table>",
            "<p>Start<span data-petal-math=\"inline\">x+1</span>End</p>",
            "<p><code>Code</code> <strong>Keep</strong></p>"
        );
        let edit = |patch: Value| note::replay(html, &[serde_json::from_value(patch).unwrap()]);
        assert_eq!(
            edit(json!({"find":"Old","inlineHtml":"<em>New</em>"})),
            Some(html.replace("Old", "<em>New</em>"))
        );
        for patch in [
            json!({"find":"x+1","replace":"2"}),
            json!({"find":"StartEnd","replace":"Joined"}),
            json!({"deleteParagraph":"StartEnd"}),
            json!({"find":"Code","inlineHtml":"<strong>Text</strong>"}),
            json!({"find":"Code Keep","inlineHtml":"Code <s>Change</s>"}),
            json!({"find":"Keep","inlineHtml":"<p>Escape</p>"}),
            json!({"find":"Keep","inlineHtml":"</strong><em>Escape</em>"}),
            json!({"find":"Keep","inlineHtml":"<strong><br></strong>"}),
            json!({"find":"Keep","inlineHtml":"<em>\n</em>"}),
            json!({"find":"Keep","inlineHtml":"<em>&nbsp;</em>"}),
            json!({"find":"Keep","inlineHtml":"<strong>\u{200b}</strong>"}),
            json!({"find":"Keep","replace":"\u{200b}"}),
            json!({"find":"Keep","inlineHtml":"<img src=x>"}),
        ] {
            assert!(edit(patch).is_none());
        }
    }

    #[test]
    fn staged_entries_keep_ids_and_respect_column_choices() {
        let can_apply = |before: &Value, after: &Value| {
            proposal(&stage(json!([{"before":before,"after":after}]))).is_some()
        };
        let mut links = note("a", 0);
        links["type"] = json!("bookmark");
        links["data"] = json!({"title":"First","url":"https://example.org","note":""});
        let mut added = links.clone();
        added["data"]["additional"] =
            json!([{"id":"l","title":"Next","url":"https://example.org/2","note":""}]);
        assert!(can_apply(&links, &added));
        for unsafe_link in [
            "file:///local",
            "https://user@example.org",
            "https://bad url",
        ] {
            let mut invalid = added.clone();
            invalid["data"]["additional"][0]["url"] = json!(unsafe_link);
            assert!(!can_apply(&added, &invalid));
        }
        let mut cleared = added.clone();
        cleared["data"]["additional"][0] = json!({"id":"l","title":" ","url":"","note":""});
        assert!(!can_apply(&added, &cleared));
        assert!(!can_apply(&links, &cleared));
        cleared["title"] = json!("Renamed card");
        let mut legacy = cleared.clone();
        legacy["title"] = json!("Legacy");
        assert!(can_apply(&legacy, &cleared));
        let mut cleared = added.clone();
        cleared["data"]["title"] = json!("");
        cleared["data"]["url"] = json!("");
        assert!(!can_apply(&added, &cleared));
        added["data"]["primaryIndex"] = json!(1);
        let mut renamed = added.clone();
        renamed["data"]["additional"][0]["title"] = json!("Last");
        assert!(can_apply(&added, &renamed));
        renamed["data"]["primaryIndex"] = json!(0);
        assert!(!can_apply(&added, &renamed));
        renamed["data"]["primaryIndex"] = json!(1);
        renamed["data"]["additional"][0]["id"] = json!("other");
        assert!(!can_apply(&added, &renamed));
        let mut table = note("b", 0);
        table["type"] = json!("table");
        table["data"] = json!({
            "columns":[{"id":"c","label":"City","kind":"status","options":["Oslo","Tokyo"],
                "showDots":false,"presetLabels":[],"dotTones":[5,6]}],
            "rows":[{"id":"r","cells":{"c":"Oslo"}}]
        });
        let mut patch = table.clone();
        patch["data"]["rows"][0]["cells"]["unknown"] = json!("Hidden");
        assert!(!can_apply(&table, &patch));
        let mut patch = table.clone();
        patch["data"]["rows"][0]["cells"]["c"] = json!("Tokyo");
        assert!(can_apply(&table, &patch));
        patch["data"]["columns"][0]["showDots"] = json!(true);
        assert!(!can_apply(&table, &patch));
        patch["data"]["columns"][0]["showDots"] = json!(false);
        patch["data"]["rows"][0]["cells"]["c"] = json!("Ready");
        assert!(!can_apply(&table, &patch));
        patch["data"]["columns"][0]["options"] = json!(["Ready"]);
        assert!(!can_apply(&table, &patch));
    }

    #[test]
    fn rejects_malformed_or_destructive_payloads() {
        let mut old = note("a", 0);
        old["data"]["extension"] = json!("preserve");
        for (field, value) in [
            ("pageId", json!("q")),
            ("x", json!(7)),
            ("h", json!(11)),
            ("id", json!("b")),
            ("data", json!({"html":"<p>Source</p>"})),
            (
                "data",
                json!({"html":"<p>Replaced</p>","extension":"preserve"}),
            ),
            (
                "data",
                json!({"html":"<p>Source</p><p><img src=x></p>","extension":"preserve"}),
            ),
        ] {
            let mut after = old.clone();
            after[field] = value;
            assert!(proposal(&stage(json!([{"before":old,"after":after}]))).is_none());
        }
        let mut data = note("a", 0);
        data["type"] = json!("table");
        data["data"] = json!({"columns":[{"id":"c","label":"Name","kind":"text"}],
                             "rows":[{"id":"r","cells":{"c":"One"},"legacy":1}]});
        let mut patch = data.clone();
        patch["data"]["rows"][0]["cells"]["c"] = json!("Two");
        let valid =
            |after: &Value| proposal(&stage(json!([{"before":data,"after":after}]))).is_some();
        assert!(valid(&patch));
        patch["data"]["rows"][0]["id"] = json!("replacement");
        assert!(!valid(&patch));
        patch["data"]["rows"][0] = json!({"id":"r","cells":{"c":"Two"},"legacy":2});
        assert!(!valid(&patch));
    }
}
