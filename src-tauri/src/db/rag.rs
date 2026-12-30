//! The source rows, FTS rows and their passages always change in one transaction.
//! Network requests hold no SQLite lock. Only a matching generation and a still
//! live content ID can accept the result of an outstanding embedding request.
use super::{index, media, now_ms, DbState};
use aho_corasick::{AhoCorasick, MatchKind};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{hash_map::Entry, HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::Ordering;

mod groups;
pub(crate) use groups::{GroupPage, PageGroups};

const PASSAGE: usize = 1000;
const OVERLAP: usize = 100;
const BATCH: usize = 16;
const CANDIDATES: usize = 64;
const RESULTS: usize = 8;

#[derive(Serialize)]
pub struct PendingChunk {
    pub id: String,
    pub content: String,
}

#[derive(Deserialize)]
pub struct Embedding {
    pub id: String,
    pub vector: Vec<f32>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub id: String,
    pub space_id: String,
    pub page_id: String,
    pub card_id: String,
    pub asset_id: Option<String>,
    pub content: String,
}

// The caller must compare the complete owner, even if two cards refer to
// the same file. Do not return the text layer during historical checks.
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChunkOwner {
    pub id: String,
    pub space_id: String,
    pub page_id: String,
    pub card_id: String,
    pub asset_id: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Retrieval {
    pub hits: Vec<Hit>,
    pub partial: bool,
    pub fallback: bool,
}

// Split at word boundaries when available, with a hard limit even for long
// unbroken text. Offsets and overlap count Unicode scalar values, not bytes.
fn passages(mut text: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        text = text.trim_start();
        if text.is_empty() {
            return None;
        }
        let Some((limit, _)) = text.char_indices().nth(PASSAGE) else {
            return Some(std::mem::take(&mut text).trim_end());
        };
        let end = text[..limit]
            .char_indices()
            .rev()
            .take(PASSAGE / 4)
            .find(|(_, c)| c.is_whitespace())
            .map_or(limit, |(pos, _)| pos);
        let part = &text[..end];
        let next = part.char_indices().rev().nth(OVERLAP - 1).unwrap().0;
        text = &text[next..];
        Some(part.trim_end())
    })
}

pub(super) struct ChunkIndex<'a> {
    conn: &'a Connection,
    space: &'a str,
    page: &'a str,
    card: &'a str,
    previous: HashSet<String>,
}

impl<'a> ChunkIndex<'a> {
    pub fn new(
        conn: &'a Connection,
        space: &'a str,
        page: &'a str,
        card: &'a str,
    ) -> rusqlite::Result<Self> {
        let previous = conn
            .prepare_cached("SELECT id FROM chunks WHERE card_id=?1")?
            .query_map([card], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Self {
            conn,
            space,
            page,
            card,
            previous,
        })
    }

    pub fn document(
        &mut self,
        asset: Option<&str>,
        title: &str,
        text: &str,
    ) -> rusqlite::Result<()> {
        // Length-prefix fields so arbitrary user text cannot change boundaries.
        // Identical passages within one document share a citation and vector.
        let mut owner = Sha256::new();
        for field in [self.space, self.page, self.card, asset.unwrap_or_default()] {
            owner.update((field.len() as u64).to_le_bytes());
            owner.update(field.as_bytes());
        }
        let mut insert = self.conn.prepare_cached(
            "INSERT OR IGNORE INTO chunks (id, space_id, page_id, card_id, asset_id, content, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7)"
        )?;
        let combined;
        let source = if title.is_empty() {
            text
        } else {
            combined = format!("{title}\n{text}");
            &combined
        };
        let stamp = now_ms();
        for content in passages(source) {
            let key = owner.clone().chain_update(content.as_bytes()).finalize();
            let id = URL_SAFE_NO_PAD.encode(key);
            if !self.previous.remove(&id) {
                insert.execute(params![
                    id, self.space, self.page, self.card, asset, content, stamp
                ])?;
            }
        }
        Ok(())
    }

    pub fn finish(self) -> rusqlite::Result<()> {
        let mut delete = self.conn.prepare_cached("DELETE FROM chunks WHERE id=?1")?;
        for id in self.previous {
            delete.execute([id])?;
        }
        Ok(())
    }
}

// Recheck the current owner even for historical citations or duplicate media
// cards. The original file owner can be different from the citing card.
const LIVE: &str = "FROM chunks k
    JOIN cards c ON c.id=k.card_id AND c.page_id=k.page_id
    JOIN pages p ON p.id=k.page_id AND p.space_id=k.space_id
    WHERE (k.asset_id IS NULL OR EXISTS(
        SELECT 1 FROM card_assets a WHERE a.card_id=k.card_id AND a.asset_id=k.asset_id
    ))";

// An explicitly attached document can supply excerpts from several passages.
// Bind the complete text layer to this particular reference, including when
// the same file is shared by copies of its original media card.
fn file_revision(
    conn: &Connection,
    card: &str,
    asset: &str,
) -> rusqlite::Result<Option<ChunkOwner>> {
    let mut stmt = conn.prepare_cached(
        "SELECT a.rel_path, a.extracted_text, p.space_id, c.page_id FROM assets a
         JOIN card_assets ca ON ca.asset_id=a.id
         JOIN cards c ON ca.card_id=c.id
         JOIN pages p ON p.id=c.page_id
         WHERE ca.card_id=?1 AND a.id=?2",
    )?;
    let mut rows = stmt.query([card, asset])?;
    let Some(row) = rows.next()? else {
        return Ok(None);
    };
    let text = row.get_ref(1)?.as_str()?;
    if text.trim().is_empty() || media::asset_type(Path::new(row.get_ref(0)?.as_str()?)).is_none() {
        return Ok(None);
    }
    let id = format!(
        "file:{}:{}:{}",
        URL_SAFE_NO_PAD.encode(card),
        URL_SAFE_NO_PAD.encode(asset),
        URL_SAFE_NO_PAD.encode(Sha256::digest(text.as_bytes())),
    );
    Ok(Some(ChunkOwner {
        id,
        space_id: row.get(2)?,
        page_id: row.get(3)?,
        card_id: card.to_owned(),
        asset_id: Some(asset.to_owned()),
    }))
}

fn file_owner(id: &str) -> Option<(String, String)> {
    let mut parts = id.strip_prefix("file:")?.split(':');
    let decode = |s: &str| String::from_utf8(URL_SAFE_NO_PAD.decode(s).ok()?).ok();
    let card = decode(parts.next()?)?;
    let asset = decode(parts.next()?)?;
    // SHA-256 is 43 base64 characters without padding.
    (parts.next()?.len() == 43 && parts.next().is_none()).then_some((card, asset))
}

// Model changes clear the complete cache. Each accepted batch must also
// match the first stored vector, so checking the format takes one index seek.
fn vector_format(conn: &Connection) -> Result<Option<(String, i64)>, String> {
    conn.query_row(
        "SELECT model, length(embedding_blob) FROM chunks
         WHERE model>'' AND card_id IS NOT NULL LIMIT 1",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
    .map_err(|e| e.to_string())
}

impl DbState {
    pub(crate) fn invalidate_embedding_jobs(&self) {
        self.embedding_generation.fetch_add(1, Ordering::Relaxed);
    }

    pub(super) fn reset_vectors(&self, conn: &Connection) -> Result<(), String> {
        conn.execute(
            "UPDATE chunks SET embedding_blob=NULL, model=''
             WHERE model>'' AND card_id IS NOT NULL",
            [],
        )
        .map_err(|e| e.to_string())?;
        self.invalidate_embedding_jobs();
        Ok(())
    }

    fn active_embedding(&self, model: &str) -> Result<bool, String> {
        let config = self.load_config()?;
        Ok(config.semantic_search && !model.trim().is_empty() && model == config.embedding_model)
    }

    pub fn pending_chunks(
        &self,
        page_id: Option<&str>,
        model: &str,
    ) -> Result<Vec<PendingChunk>, String> {
        let conn = self.lock_connection()?;
        if !self.active_embedding(model)? {
            return Ok(Vec::new());
        }
        // Also handle configuration files edited outside the app.
        if vector_format(&conn)?.is_some_and(|(stored, _)| stored != model) {
            self.reset_vectors(&conn)?;
        }
        let generation = self.embedding_generation.load(Ordering::Relaxed);
        // The index on (model,page_id) seeks directly to the next empty
        // batch, even at the end of a very large document.
        let scope = if page_id.is_some() {
            "AND k.page_id=?1"
        } else {
            ""
        };
        let sql = format!("SELECT k.id, k.content {LIVE} AND k.model='' {scope} LIMIT {BATCH}");
        conn.prepare_cached(&sql)
            .and_then(|mut stmt| {
                stmt.query_map(rusqlite::params_from_iter(page_id), |row| {
                    Ok(PendingChunk {
                        id: format!("{generation}:{}", row.get_ref(0)?.as_str()?),
                        content: row.get(1)?,
                    })
                })?
                .collect()
            })
            .map_err(|e| e.to_string())
    }

    pub fn store_embeddings(&self, model: &str, rows: Vec<Embedding>) -> Result<usize, String> {
        let Some(first) = rows.first() else {
            return Ok(0);
        };
        let dimensions = first.vector.len();
        if rows.len() > BATCH
            || rows
                .iter()
                .any(|row| row.vector.len() != dimensions || !valid_vector(&row.vector))
        {
            return Err("Invalid embedding batch".into());
        }
        let mut conn = self.lock_connection()?;
        if !self.active_embedding(model)? {
            return Ok(0);
        }
        let prefix = format!("{}:", self.embedding_generation.load(Ordering::Relaxed));
        if rows.iter().all(|row| !row.id.starts_with(&prefix)) {
            return Ok(0);
        }
        if vector_format(&conn)?
            .is_some_and(|(stored, bytes)| stored != model || bytes != (dimensions * 4) as i64)
        {
            // A late or inconsistent batch must not erase a working index.
            // Stop this pass. A subsequent query can confirm a new width.
            return Ok(0);
        }
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut written = 0;
        {
            let mut update = tx
                .prepare_cached(
                    "UPDATE chunks SET model=?1, embedding_blob=?2
                     WHERE id=?3 AND card_id IS NOT NULL AND model=''",
                )
                .map_err(|e| e.to_string())?;
            for row in rows {
                let Some(id) = row.id.strip_prefix(&prefix) else {
                    continue;
                };
                let bytes: Vec<u8> = row.vector.into_iter().flat_map(f32::to_le_bytes).collect();
                written += update
                    .execute(params![model, bytes, id])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(written)
    }

    pub fn asset_revision(&self, card_id: &str, asset_id: &str) -> Result<String, String> {
        let conn = self.lock_connection()?;
        file_revision(&conn, card_id, asset_id)
            .map_err(|e| e.to_string())?
            .map(|source| source.id)
            .ok_or_else(|| "Missing attachment text".into())
    }

    pub fn valid_chunks(&self, ids: Vec<String>) -> Result<Vec<ChunkOwner>, String> {
        let conn = self.lock_connection()?;
        let mut stmt = conn
            .prepare_cached(&format!(
                "SELECT k.space_id,k.page_id,k.card_id,k.asset_id {LIVE} AND k.id=?1"
            ))
            .map_err(|e| e.to_string())?;
        let mut valid = Vec::new();
        let mut files = HashMap::new();
        for id in ids {
            if let Some(owner) = file_owner(&id) {
                let revision = match files.entry(owner) {
                    Entry::Occupied(e) => e.into_mut(),
                    Entry::Vacant(e) => {
                        let (card, asset) = e.key();
                        let revision =
                            file_revision(&conn, card, asset).map_err(|e| e.to_string())?;
                        e.insert(revision)
                    }
                };
                if let Some(source) = revision.as_ref().filter(|s| s.id == id) {
                    valid.push(source.clone());
                }
            } else if let Some(source) = stmt
                .query_row([&id], |row| {
                    Ok(ChunkOwner {
                        id: id.clone(),
                        space_id: row.get(0)?,
                        page_id: row.get(1)?,
                        card_id: row.get(2)?,
                        asset_id: row.get(3)?,
                    })
                })
                .optional()
                .map_err(|e| e.to_string())?
            {
                valid.push(source);
            }
        }
        Ok(valid)
    }

    // An explicit overview needs breadth even if a card happens to contain
    // the word "summary". Reconstruct each opening passage using the same
    // text as indexing. Row order is unreliable after an incremental edit.
    pub fn page_overview(&self, page: &str) -> Result<Vec<Hit>, String> {
        let conn = self.lock_connection()?;
        overview(&conn, page).map_err(|e| e.to_string())
    }

    #[cfg(test)]
    pub fn retrieve(
        &self,
        query: &str,
        page_id: Option<&str>,
        model: &str,
        vector: Vec<f32>,
    ) -> Result<Vec<Hit>, String> {
        Ok(self
            .retrieve_with_status(query, page_id, model, vector)?
            .hits)
    }

    pub fn retrieve_with_status(
        &self,
        query: &str,
        page_id: Option<&str>,
        model: &str,
        vector: Vec<f32>,
    ) -> Result<Retrieval, String> {
        let conn = self.lock_connection()?;
        let keywords = keyword_matches(&conn, page_id, query).map_err(|e| e.to_string())?;
        let mut partial = false;
        let mut fallback = !vector.is_empty();
        let semantic = if valid_vector(&vector) && self.active_embedding(model)? {
            // If a provider changes dimensions under a stable model ID, keep
            // keyword results and queue fresh embeddings for the next pass.
            let format = vector_format(&conn)?;
            if format.as_ref().is_some_and(|(stored, bytes)| {
                stored != model || *bytes != (vector.len() * 4) as i64
            }) {
                self.reset_vectors(&conn)?;
            } else {
                fallback = false;
            }
            // Check coverage under the same lock as ranking, after any reset.
            // A pending chunk in a different space must not affect page status.
            let scope = if page_id.is_some() {
                "AND k.page_id=?1"
            } else {
                ""
            };
            partial = conn
                .query_row(
                    &format!("SELECT EXISTS(SELECT 1 {LIVE} AND k.model='' {scope})"),
                    rusqlite::params_from_iter(page_id),
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            if partial && format.is_none() {
                fallback = true;
            }
            semantic_matches(&conn, page_id, model, &vector).map_err(|e| e.to_string())?
        } else {
            vec![]
        };
        let hits = fuse(&conn, page_id, keywords, semantic).map_err(|e| e.to_string())?;
        Ok(Retrieval {
            hits,
            partial,
            fallback,
        })
    }
}

fn overview(conn: &Connection, page: &str) -> rusqlite::Result<Vec<Hit>> {
    let mut cards = conn.prepare(
        "SELECT id, type, title, show_title, data_json FROM cards
         WHERE page_id=?1 ORDER BY y,x,created_at,id",
    )?;
    let mut rows = cards.query([page])?;
    let mut lookup = conn.prepare_cached(&format!(
        "SELECT k.id, k.space_id {LIVE}
         AND k.page_id=?1 AND k.card_id=?2 AND k.asset_id IS NULL AND k.content=?3"
    ))?;
    let mut hits = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let kind = row.get_ref(1)?.as_str()?;
        let title = index::normalize(row.get_ref(2)?.as_str()?);
        let visible: bool = row.get(3)?;
        let Ok(data) = serde_json::from_str(row.get_ref(4)?.as_str()?) else {
            continue;
        };
        let source = if kind == "media" {
            index::media_caption(&title, &data)
        } else {
            format!("{title}\n{}", index::card_text(kind, &data))
        };
        let Some(first) = passages(&source).next() else {
            continue;
        };
        let content = if visible || title.is_empty() {
            first
        } else {
            first.strip_prefix(&title).unwrap_or_default().trim_start()
        };
        if content.is_empty() {
            continue;
        }
        let hit = lookup
            .query_row(params![page, id, first], |r| {
                Ok(Hit {
                    id: r.get(0)?,
                    space_id: r.get(1)?,
                    page_id: page.to_owned(),
                    card_id: id.clone(),
                    asset_id: None,
                    content: content.to_owned(),
                })
            })
            .optional()?;
        if let Some(hit) = hit {
            hits.push(hit);
            if hits.len() == RESULTS {
                break;
            }
        }
    }
    Ok(hits)
}

fn valid_vector(values: &[f32]) -> bool {
    (1..=16384).contains(&values.len())
        && values.iter().all(|x| x.is_finite())
        && values.iter().any(|x| *x != 0.0)
}

fn is_cjk(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{9fff}' | '\u{ac00}'..='\u{d7af}'
        | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{323af}')
}

// Keep complete runs for ordinary questions. Bound both term sets for pasted
// text and retain both ends if we do sample. See lumenTerms.ts.
fn sample(terms: Vec<String>, limit: usize) -> Vec<String> {
    if terms.len() <= limit {
        return terms;
    }
    (0..limit)
        .map(|i| terms[i * (terms.len() - 1) / (limit - 1)].clone())
        .collect()
}

fn terms(query: &str) -> (Vec<String>, Vec<String>) {
    static STOP_WORDS: std::sync::LazyLock<HashSet<&str>> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../src/lib/lumenStopWords.json"))
            .expect("invalid Lumen stop words")
    });
    let folded = query
        .trim()
        .chars()
        .take(2048)
        .collect::<String>()
        .to_lowercase();
    let (mut long, mut short) = (Vec::new(), Vec::new());
    let mut seen = HashSet::new();
    let mut add = |chars: &[char]| {
        let term: String = chars.iter().collect();
        // A script boundary can leave a lone particle, e.g. the 的 in AI的API.
        if (term != folded && STOP_WORDS.contains(term.as_str())) || !seen.insert(term.clone()) {
            return;
        }
        if chars.len() < 3 {
            short.push(term);
        } else {
            long.push(term);
        }
    };
    for word in folded
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
    {
        let chars: Vec<char> = word.chars().collect();
        for run in chars.chunk_by(|a, b| is_cjk(*a) == is_cjk(*b)) {
            if is_cjk(run[0]) && run.len() >= 3 {
                run.windows(3).chain(run.windows(2)).for_each(&mut add);
            } else {
                add(&run[..run.len().min(64)]);
            }
        }
    }
    (sample(long, 96), sample(short, 96))
}

// Match the longest term at each location so 工作区 does not also count
// as 工作 and 作区. Repetition within one document adds no extra votes.
fn matched_terms(matcher: &AhoCorasick, fields: &[&[u8]]) -> Vec<usize> {
    let mut seen = vec![false; matcher.patterns_len()];
    let mut hits = Vec::new();
    for m in fields.iter().flat_map(|field| matcher.find_iter(*field)) {
        let term = m.pattern().as_usize();
        if !seen[term] {
            seen[term] = true;
            hits.push(term);
        }
        if hits.len() == seen.len() {
            break;
        }
    }
    hits
}

fn term_score(hits: &[usize], frequencies: &[usize]) -> f64 {
    hits.iter()
        .map(|&i| 1.0 / frequencies[i].max(1) as f64)
        .sum()
}

fn keyword_matches(
    conn: &Connection,
    page: Option<&str>,
    query: &str,
) -> rusqlite::Result<Vec<i64>> {
    let (long, short) = terms(query);
    if long.is_empty() && short.is_empty() {
        return Ok(Vec::new());
    }
    let matcher = AhoCorasick::builder()
        .match_kind(MatchKind::LeftmostLongest)
        .build(long.iter().chain(&short))
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    let mut frequencies = vec![0; matcher.patterns_len()];
    let mut cards = Vec::new();
    if !long.is_empty() {
        let phrase = long
            .iter()
            .map(|s| format!("\"{s}\""))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut stmt = conn.prepare_cached(
            "SELECT card_id FROM fts_index WHERE fts_index MATCH ?1
             AND (?2 IS NULL OR page_id=?2)
             ORDER BY bm25(fts_index, 0, 0, 0, 8, 1), card_id LIMIT ?3",
        )?;
        cards = stmt
            .query_map(params![phrase, page, CANDIDATES as i64], |row| {
                row.get::<_, String>(0)
            })?
            .collect::<rusqlite::Result<_>>()?;
    }
    // FTS5 trigrams cannot represent short subjects. Scan each folded field
    // once for all terms, even when common trigrams filled the BM25 shortlist.
    // Count documents per term to downweight recurring background phrases.
    if !short.is_empty() {
        // In page scope seek by rowid to avoid fetching the large text
        // columns of attachments in other spaces.
        let mut stmt = conn.prepare_cached(if page.is_some() {
            "SELECT card_id, title, plain_text FROM fts_index WHERE page_id=?1 AND rowid IN
                (SELECT f.id FROM cards c JOIN fts_rows f ON f.card_id=c.id WHERE c.page_id=?1)"
        } else {
            "SELECT card_id, title, plain_text FROM fts_index"
        })?;
        let mut rows = stmt.query(rusqlite::params_from_iter(page))?;
        let mut extra = Vec::new();
        while let Some(row) = rows.next()? {
            let hits = matched_terms(
                &matcher,
                &[row.get_ref(1)?.as_bytes()?, row.get_ref(2)?.as_bytes()?],
            );
            let mut keep = false;
            for &term in &hits {
                frequencies[term] += 1;
                // Bound candidates per term so one frequent match cannot
                // exhaust the budget before a rare subject is encountered.
                keep |= term >= long.len() && frequencies[term] <= CANDIDATES;
            }
            if keep {
                let id = row.get::<_, String>(0)?;
                if !cards.contains(&id) {
                    extra.push((id, hits));
                }
            }
        }
        extra.sort_by(|a, b| {
            term_score(&b.1, &frequencies).total_cmp(&term_score(&a.1, &frequencies))
        });
        cards.extend(extra.into_iter().take(CANDIDATES).map(|(id, _)| id));
    }
    // BM25 ranks whole cards. Within each hit select the passages that
    // actually contain query terms, even at the end of a large attachment.
    let cjk_only = long.iter().chain(&short).all(|s| s.chars().all(is_cjk));
    let mut stmt = conn.prepare_cached("SELECT rowid, content FROM chunks WHERE card_id=?1")?;
    let mut hits = Vec::new();
    for (rank, id) in cards.into_iter().enumerate() {
        let mut rows = stmt.query([id])?;
        while let Some(row) = rows.next()? {
            let folded;
            let text = if cjk_only {
                row.get_ref(1)?.as_bytes()?
            } else {
                folded = row.get_ref(1)?.as_str()?.to_lowercase();
                folded.as_bytes()
            };
            let score = term_score(&matched_terms(&matcher, &[text]), &frequencies);
            if score > 0.0 {
                hits.push((score, rank, row.get::<_, i64>(0)?));
            }
        }
    }
    hits.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    Ok(hits
        .into_iter()
        .take(CANDIDATES)
        .map(|(_, _, id)| id)
        .collect())
}

fn semantic_matches(
    conn: &Connection,
    page: Option<&str>,
    model: &str,
    query: &[f32],
) -> rusqlite::Result<Vec<i64>> {
    let length = (query.len() * 4) as i64;
    let sql = "SELECT rowid, embedding_blob FROM chunks
         WHERE card_id IS NOT NULL AND model=?1 AND length(embedding_blob)=?2";
    let mut stmt = if page.is_some() {
        conn.prepare_cached(&format!("{sql} AND page_id=?3"))?
    } else {
        conn.prepare_cached(sql)?
    };
    let mut rows = match page {
        Some(page) => stmt.query(params![model, length, page])?,
        None => stmt.query(params![model, length])?,
    };
    let query_norm = query
        .iter()
        .map(|&x| f64::from(x).powi(2))
        .sum::<f64>()
        .sqrt();
    let mut scores = Vec::new();
    while let Some(row) = rows.next()? {
        let blob = row.get_ref(1)?.as_blob()?;
        let mut dot = 0.0;
        let mut norm = 0.0;
        for (bytes, &q) in blob.as_chunks::<4>().0.iter().zip(query) {
            let x = f64::from(f32::from_le_bytes(*bytes));
            dot += x * f64::from(q);
            norm += x * x;
        }
        let score = dot / (query_norm * norm.sqrt());
        if score.is_finite() && score >= 0.2 {
            scores.push((score, row.get::<_, i64>(0)?));
        }
    }
    scores.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    Ok(scores
        .into_iter()
        .take(CANDIDATES)
        .map(|(_, id)| id)
        .collect())
}

fn fuse(
    conn: &Connection,
    page: Option<&str>,
    keywords: Vec<i64>,
    semantic: Vec<i64>,
) -> rusqlite::Result<Vec<Hit>> {
    // Reciprocal Rank Fusion compares ranks, never raw BM25 and cosine scores.
    let mut scores = HashMap::new();
    for ranking in [keywords, semantic] {
        for (i, id) in ranking.into_iter().enumerate() {
            *scores.entry(id).or_insert(0.0_f64) += 1.0 / (60.0 + (i + 1) as f64);
        }
    }
    let mut sorted: Vec<_> = scores.into_iter().collect();
    sorted.sort_unstable_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT k.id, k.space_id, k.page_id, k.card_id, k.asset_id, k.content {LIVE}
         AND k.rowid=?1 AND (?2 IS NULL OR k.page_id=?2)"
    ))?;
    let mut hits = Vec::new();
    for (id, _) in sorted {
        let hit = stmt
            .query_row(params![id, page], |row| {
                Ok(Hit {
                    id: row.get(0)?,
                    space_id: row.get(1)?,
                    page_id: row.get(2)?,
                    card_id: row.get(3)?,
                    asset_id: row.get(4)?,
                    content: row.get(5)?,
                })
            })
            .optional()?;
        if let Some(hit) = hit {
            hits.push(hit);
            if hits.len() == RESULTS {
                break;
            }
        }
    }
    Ok(hits)
}
