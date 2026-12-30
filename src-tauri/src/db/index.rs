use super::{extract, media, rag::ChunkIndex, DbState};
use rusqlite::{params, Connection};
use serde_json::Value;
use std::path::Path;

impl DbState {
    pub fn search_cards(&self, query: &str) -> Result<Vec<String>, String> {
        self.search_card_matches(query).map(|(ids, _)| ids)
    }

    pub fn search_card_matches(&self, query: &str) -> Result<(Vec<String>, usize), String> {
        let query = normalize(query).to_lowercase();
        if query.is_empty() {
            return Ok((Vec::new(), 0));
        }
        let conn = self.lock_connection()?;
        let has_trigram = |word: &str| word.chars().nth(2).is_some();
        let phrase = |word: &str| format!("\"{}\"", word.replace('"', "\"\""));
        let (sql, term) = if has_trigram(&query) {
            // A single quoted trigram phrase gives literal substring matches, including
            // punctuation and text without word boundaries. Never interpret FTS operators.
            (
                "SELECT card_id FROM fts_index WHERE fts_index MATCH ?1
                 ORDER BY bm25(fts_index, 0, 0, 0, 8, 1), card_id",
                phrase(&query),
            )
        } else {
            // Trigrams cannot represent one or two characters. Use the same stored
            // fields for short finds, including single CJK characters and symbols.
            (
                "SELECT card_id FROM fts_index
                 WHERE instr(title,?1) OR instr(plain_text,?1)
                 ORDER BY instr(title,?1) = 0, card_id",
                query.clone(),
            )
        };
        let mut exact = conn
            .prepare(sql)
            .and_then(|mut stmt| {
                stmt.query_map([term], |r| r.get(0))?
                    .collect::<rusqlite::Result<Vec<String>>>()
            })
            .map_err(|e| e.to_string())?;
        let exact_count = exact.len();

        // Keep in sync with searchWords. Operator-shaped input and long pasted
        // passages remain literal. Limit only the extra per-word work.
        if !query.contains(' ') || query.contains(['"', '*']) {
            return Ok((exact, exact_count));
        }
        let mut words = Vec::new();
        for word in query.split_whitespace() {
            if matches!(word, "and" | "or" | "not" | "near") {
                return Ok((exact, exact_count));
            }
            if !words.contains(&word) {
                words.push(word);
                if words.len() > 16 {
                    return Ok((exact, exact_count));
                }
            }
        }
        if words.len() < 2 {
            return Ok((exact, exact_count));
        }

        // One FTS row per card. Narrow candidates with all available trigrams
        // before testing short words in either field, without joining large texts.
        let (long, short): (Vec<_>, Vec<_>) = words.into_iter().partition(|word| has_trigram(word));
        let fts = (!long.is_empty()).then(|| {
            long.into_iter()
                .map(phrase)
                .collect::<Vec<_>>()
                .join(" AND ")
        });
        let sql = if fts.is_none() {
            "SELECT card_id, 0.0, title, plain_text FROM fts_index"
        } else if short.is_empty() {
            "SELECT card_id, bm25(fts_index, 0, 0, 0, 8, 1) FROM fts_index WHERE fts_index MATCH ?1"
        } else {
            "SELECT card_id, bm25(fts_index, 0, 0, 0, 8, 1), title, plain_text
             FROM fts_index WHERE fts_index MATCH ?1"
        };
        // Match escaped literals on borrowed, already folded UTF-8. Only the
        // score and ID enter the sort, even for multi-megabyte attachments.
        let checks = short
            .into_iter()
            .map(|word| regex::bytes::Regex::new(&regex::escape(word)))
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        let seen: std::collections::HashSet<_> = exact.iter().map(String::as_str).collect();
        let mut extra = conn
            .prepare(sql)
            .and_then(|mut stmt| {
                let mut rows = stmt.query(rusqlite::params_from_iter(fts))?;
                let mut hits = Vec::new();
                while let Some(row) = rows.next()? {
                    let id = row.get_ref(0)?.as_str()?;
                    if seen.contains(id) {
                        continue;
                    }
                    if !checks.is_empty() {
                        let title = row.get_ref(2)?.as_bytes()?;
                        let text = row.get_ref(3)?.as_bytes()?;
                        if !checks.iter().all(|p| p.is_match(title) || p.is_match(text)) {
                            continue;
                        }
                    }
                    hits.push((row.get::<_, f64>(1)?, id.to_owned()));
                }
                Ok(hits)
            })
            .map_err(|e| e.to_string())?;
        extra.sort_unstable_by(|(a, aid), (b, bid)| a.total_cmp(b).then_with(|| aid.cmp(bid)));
        exact.extend(extra.into_iter().map(|(_, id)| id));
        Ok((exact, exact_count))
    }

    pub fn reindex(&self) -> Result<(), String> {
        let mut conn = self.lock_connection()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        rebuild_index(&tx, &self.data_dir)?;
        tx.commit().map_err(|e| e.to_string())?;
        self.invalidate_embedding_jobs();
        Ok(())
    }
}

// The caller holds one transaction across all changes to the source data and index.
pub(crate) fn rebuild_index(conn: &Connection, data_dir: &Path) -> Result<(), String> {
    let assets = conn
        .prepare("SELECT id, rel_path FROM assets")
        .and_then(|mut s| {
            s.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()
        })
        .map_err(|e| e.to_string())?;
    for (id, rel) in assets {
        let path = media::asset_path(data_dir, &id, &rel)?;
        let Some(metadata) = path.metadata().ok().filter(|m| m.is_file()) else {
            conn.execute("UPDATE assets SET extracted_text='' WHERE id=?1", [&id])
                .map_err(|e| e.to_string())?;
            continue;
        };
        conn.execute(
            "UPDATE assets SET size_bytes=?1 WHERE id=?2 AND size_bytes<>?1",
            params![metadata.len() as i64, id],
        )
        .map_err(|e| e.to_string())?;
        // The UUID file's extension is authoritative, even for old browser
        // uploads with an incorrect MIME type. Do not retain an old text layer
        // when a supported file has become unreadable or is now a scan.
        if media::asset_type(&path).is_some() {
            let text = extract::from_file(&rel, &path, metadata.len()).unwrap_or_default();
            conn.execute(
                "UPDATE assets SET extracted_text=?1 WHERE id=?2",
                params![text, id],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    // Imported vectors are untrusted. Legacy chunks with no card reference
    // are opaque backup data and never participate in retrieval.
    conn.execute_batch(
        "DELETE FROM fts_index; DELETE FROM fts_rows; DELETE FROM card_assets;
         DELETE FROM chunks WHERE card_id IS NOT NULL;",
    )
    .map_err(|e| e.to_string())?;
    reindex_cards(conn, None)
}

pub(super) fn reindex_cards(conn: &Connection, kind: Option<&str>) -> Result<(), String> {
    let ids = conn
        .prepare("SELECT id FROM cards WHERE ?1 IS NULL OR type=?1")
        .and_then(|mut s| {
            s.query_map([kind], |row| row.get::<_, String>(0))?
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
    let mut chunks = ChunkIndex::new(conn, &space_id, &page_id, id)?;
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
        let caption = media_caption(&title, &data);
        chunks.document(None, &caption, "")?;
        let mut stmt = conn.prepare(
            "SELECT a.id, a.original_name, a.rel_path, a.extracted_text
             FROM card_assets ca JOIN assets a ON a.id=ca.asset_id
             WHERE ca.card_id=?1 ORDER BY a.created_at, a.id",
        )?;
        let mut rows = stmt.query([id])?;
        while let Some(row) = rows.next()? {
            if media::asset_type(Path::new(row.get_ref(2)?.as_str()?)).is_none() {
                continue;
            }
            let text = normalize(row.get_ref(3)?.as_str()?);
            chunks.document(
                Some(row.get_ref(0)?.as_str()?),
                row.get_ref(1)?.as_str()?,
                &text,
            )?;
            names.push('\n');
            names.push_str(&text);
        }
        names
    } else {
        let text = card_text(&kind, &data);
        chunks.document(None, &normalize(&title), &text)?;
        text
    };
    chunks.finish()?;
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

pub(super) fn media_caption(title: &str, data: &Value) -> String {
    let mut caption = normalize(title);
    for item in list(data, "items")
        .iter()
        .filter(|item| item["assetId"].is_null())
    {
        if let Some(name) = item["name"].as_str() {
            caption.push('\n');
            caption.push_str(name);
        }
    }
    caption
}

pub(super) fn normalize(value: &str) -> String {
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
            scraper::Node::Text(t) => {
                // Store only the original LaTeX, never KaTeX's visual tree.
                let math = node.parent().is_some_and(|parent| {
                    parent
                        .value()
                        .as_element()
                        .is_some_and(|el| el.attr("data-petal-math").is_some())
                });
                if math {
                    text.push(' ');
                }
                text.push_str(t);
                if math {
                    text.push(' ');
                }
            }
            scraper::Node::Element(el)
                if matches!(
                    el.name(),
                    "p" | "br"
                        | "li"
                        | "pre"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "h5"
                        | "h6"
                        | "th"
                        | "td"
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
pub(super) fn card_text(kind: &str, data: &Value) -> String {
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
                    fields.push(normalize(cell));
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
                // Early cards copied primary into label. Index it only once.
                if item["label"] != item["primary"]
                    && item["label"].as_str().is_some_and(|s| !s.is_empty())
                {
                    append(item, &["label"]);
                }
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
        "metric" | "bookmark" => {
            let extra = list(data, "additional");
            let at = data["primaryIndex"]
                .as_u64()
                .unwrap_or_default()
                .min(extra.len() as u64) as usize;
            let names: &[&str] = if kind == "metric" {
                &["value", "label", "caption", "citation"]
            } else {
                &["title", "url", "note"]
            };
            for item in &extra[..at] {
                append(item, names);
            }
            // Retain the original root URL order for existing embeddings.
            append(
                data,
                if kind == "bookmark" {
                    &["url", "title", "note"]
                } else {
                    names
                },
            );
            for item in &extra[at..] {
                append(item, names);
            }
        }
        _ => {}
    }
    fields.join("\n")
}
