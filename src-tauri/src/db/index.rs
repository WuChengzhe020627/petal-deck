use super::{extract, media, DbState};
use rusqlite::{params, Connection};
use serde_json::Value;
use std::path::Path;

impl DbState {
    pub fn search_cards(&self, query: &str) -> Result<Vec<String>, String> {
        let query = normalize(query).to_lowercase();
        if query.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        let (sql, term) = if query.chars().nth(2).is_some() {
            // A single quoted trigram phrase gives literal substring matches, including
            // punctuation and text without word boundaries. Never interpret FTS operators.
            (
                "SELECT card_id FROM fts_index WHERE fts_index MATCH ?1
                 ORDER BY bm25(fts_index, 0, 0, 0, 8, 1), card_id",
                format!("\"{}\"", query.replace('"', "\"\"")),
            )
        } else {
            // Trigrams cannot represent one or two characters. Use the same stored
            // fields for short finds, including single CJK characters and symbols.
            (
                "SELECT card_id FROM fts_index
                 WHERE instr(title,?1) OR instr(plain_text,?1)
                 ORDER BY instr(title,?1) = 0, card_id",
                query,
            )
        };
        conn.prepare(sql)
            .and_then(|mut stmt| stmt.query_map([term], |r| r.get(0))?.collect())
            .map_err(|e| e.to_string())
    }

    pub fn reindex(&self) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        rebuild_index(&tx, &self.data_dir)?;
        tx.commit().map_err(|e| e.to_string())
    }
}

// The caller holds one transaction across all changes to the source data and index.
pub(crate) fn rebuild_index(conn: &Connection, data_dir: &Path) -> Result<(), String> {
    let assets = conn
        .prepare("SELECT id, rel_path, original_name, mime_type FROM assets")
        .and_then(|mut s| {
            s.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()
        })
        .map_err(|e| e.to_string())?;
    for (id, rel, name, mime) in assets {
        let path = media::asset_path(data_dir, &id, &rel)?;
        let Ok(metadata) = path.metadata() else {
            continue;
        };
        conn.execute(
            "UPDATE assets SET size_bytes=?1 WHERE id=?2 AND size_bytes<>?1",
            params![metadata.len() as i64, id],
        )
        .map_err(|e| e.to_string())?;
        if !metadata.is_file() {
            continue;
        }
        if let Some(text) = extract::from_file(&name, &mime, &path, metadata.len()) {
            conn.execute(
                "UPDATE assets SET extracted_text=?1 WHERE id=?2",
                params![text, id],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    conn.execute_batch("DELETE FROM fts_index; DELETE FROM fts_rows; DELETE FROM card_assets;")
        .map_err(|e| e.to_string())?;
    let ids = conn
        .prepare("SELECT id FROM cards")
        .and_then(|mut s| {
            s.query_map([], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()
        })
        .map_err(|e| e.to_string())?;
    for id in ids {
        index_card(conn, &id).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub(super) fn index_card(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    let (kind, title, json, page_id, space_id): (String, String, String, String, String) = conn
        .query_row(
            "SELECT c.type, c.title, c.data_json, c.page_id, p.space_id
         FROM cards c JOIN pages p ON p.id=c.page_id WHERE c.id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )?;
    conn.execute("DELETE FROM card_assets WHERE card_id=?1", [id])?;
    let mut data: Value = serde_json::from_str(&json).unwrap_or_default();
    let text = if kind == "media" {
        if media::strip_paths(&mut data) {
            conn.execute(
                "UPDATE cards SET data_json=?1 WHERE id=?2",
                params![data.to_string(), id],
            )?;
        }
        conn.execute(
            "INSERT OR IGNORE INTO card_assets(card_id, asset_id)
             SELECT ?1, a.id FROM json_each(?2, '$.items') i
             JOIN assets a ON a.id = json_extract(i.value, '$.assetId')",
            params![id, json],
        )?;
        let mut names = card_text(&kind, &data);
        let mut stmt = conn.prepare(
            "SELECT a.extracted_text FROM card_assets ca JOIN assets a ON a.id=ca.asset_id
             WHERE ca.card_id=?1 AND a.extracted_text<>'' ORDER BY a.created_at",
        )?;
        let mut rows = stmt.query([id])?;
        while let Some(row) = rows.next()? {
            names.push('\n');
            names.push_str(&normalize(row.get_ref(0)?.as_str()?));
        }
        names
    } else {
        card_text(&kind, &data)
    };
    // card_id is UNINDEXED in FTS5. A stable integer key lets us replace one
    // card by rowid without scanning all documents on every debounced edit.
    conn.execute("INSERT OR IGNORE INTO fts_rows(card_id) VALUES (?1)", [id])?;
    // Fold at write time: SQLite lower() handles ASCII only. This also avoids
    // allocating a folded copy of every document on each short query.
    conn.execute(
        "INSERT OR REPLACE INTO fts_index(rowid, card_id, page_id, space_id, title, plain_text)
         SELECT id, ?1, ?2, ?3, ?4, ?5 FROM fts_rows WHERE card_id=?1",
        params![
            id,
            page_id,
            space_id,
            normalize(&title).to_lowercase(),
            text.to_lowercase()
        ],
    )?;
    Ok(())
}

fn normalize(value: &str) -> String {
    let mut text = String::with_capacity(value.len());
    for word in value.split_whitespace() {
        if !text.is_empty() {
            text.push(' ');
        }
        text.push_str(word);
    }
    text
}

fn note_text(html: &str) -> String {
    let dom = scraper::Html::parse_fragment(html);
    let mut text = String::new();
    for node in dom.root_element().descendants() {
        match node.value() {
            scraper::Node::Text(t) => text.push_str(t),
            scraper::Node::Element(el)
                if matches!(
                    el.name(),
                    "p" | "br" | "li" | "pre" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
                ) =>
            {
                text.push(' ')
            }
            _ => {}
        }
    }
    normalize(&text)
}

fn list<'a>(data: &'a Value, key: &str) -> &'a [Value] {
    data[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

// Match the visible fields in workspaceSearch.ts. Never index node IDs, paths,
// status/tint metadata, HTML tags or embedded images.
fn card_text(kind: &str, data: &Value) -> String {
    let mut fields = Vec::new();
    let mut append = |record: &Value, names: &[&str]| {
        fields.extend(
            names
                .iter()
                .filter_map(|key| record[key].as_str())
                .map(normalize),
        );
    };
    match kind {
        "note" => {
            return note_text(
                data["html"]
                    .as_str()
                    .or_else(|| data["text"].as_str())
                    .unwrap_or_default(),
            )
        }
        "table" => {
            let columns = list(data, "columns");
            for col in columns {
                append(col, &["label"]);
            }
            for row in list(data, "rows") {
                for col in columns {
                    let key = col["id"].as_str().unwrap_or_default();
                    let cell = row["cells"][key].as_str().unwrap_or_default();
                    fields.push(
                        if col["kind"] == "status"
                            && !matches!(
                                cell,
                                "Active"
                                    | "Ready"
                                    | "Complete"
                                    | "In Review"
                                    | "Planned"
                                    | "Paused"
                            )
                        {
                            "Planned".to_owned()
                        } else {
                            normalize(cell)
                        },
                    );
                }
            }
        }
        "media" => {
            for item in list(data, "items") {
                append(item, &["name"]);
            }
        }
        "directory" => {
            for item in list(data, "entries") {
                append(item, &["primary", "secondary", "tag"]);
            }
        }
        "flowchart" => {
            for item in list(data, "nodes").iter().chain(list(data, "edges")) {
                append(item, &["label"]);
            }
        }
        "timeline" => {
            for item in list(data, "events") {
                append(item, &["date", "title", "detail"]);
            }
        }
        "accordion" => {
            for item in list(data, "entries") {
                append(item, &["category", "title", "detail", "source"]);
            }
        }
        "metric" => append(data, &["value", "label", "caption", "citation"]),
        "bookmark" => append(data, &["url", "title", "note"]),
        _ => {}
    }
    fields.join("\n")
}
