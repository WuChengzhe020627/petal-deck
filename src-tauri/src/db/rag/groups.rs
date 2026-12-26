//! Optional page-to-page comparisons. Only temporary, 1-based page numbers
//! leave Rust. No query embedding, network access, index writes or model reset.
use super::{valid_vector, DbState, LIVE};
use rusqlite::{params, Connection, OpenFlags, Statement};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::Ordering;

const MAX_PAGES: usize = 100;
const SAMPLES_PER_PAGE: usize = 64;
const SAMPLES_PER_DOCUMENT: usize = 16;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct GroupPage {
    pub id: String,
    pub created_at: i64,
}

#[derive(Debug, Serialize, PartialEq)]
pub(crate) struct PageGroups {
    pub indexed: Vec<usize>,
    pub groups: Vec<Vec<usize>>,
}

impl DbState {
    pub(crate) fn page_groups(
        &self,
        space: &str,
        model: &str,
        pages: &[GroupPage],
    ) -> Result<PageGroups, String> {
        let generation = self.embedding_generation.load(Ordering::Acquire);
        let mut ids = HashSet::new();
        if !(2..=MAX_PAGES).contains(&pages.len())
            || pages
                .iter()
                .any(|p| p.id.trim().is_empty() || !ids.insert(&p.id))
            || !self.active_embedding(model)?
        {
            return Err("Invalid grouping selection".into());
        }
        // A separate, read-only WAL snapshot lets the save queue continue
        // during a large comparison. Release it before clustering the pages.
        let mut conn = Connection::open_with_flags(
            self.data_dir.join("petal.db"),
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|e| e.to_string())?;
        let vectors = {
            let snapshot = conn.transaction().map_err(|e| e.to_string())?;
            page_vectors(&snapshot, space, model, pages).map_err(|e| e.to_string())?
        };
        let result = classify(&vectors);
        if generation != self.embedding_generation.load(Ordering::Acquire)
            || !self.active_embedding(model)?
        {
            return Err("Index changed".into());
        }
        Ok(result)
    }
}

type Documents = BTreeMap<Option<String>, Vec<i64>>;
type Sources = BTreeMap<String, Documents>;

fn page_vectors(
    conn: &Connection,
    space: &str,
    model: &str,
    pages: &[GroupPage],
) -> rusqlite::Result<Vec<(usize, Vec<f64>)>> {
    let mut live =
        conn.prepare("SELECT 1 FROM pages WHERE id=?1 AND space_id=?2 AND created_at=?3")?;
    // The index stores the normalized body separately from the title.
    // Check its presence once per non-media card, even if the title itself
    // contains whitespace or is long enough to span several passages.
    let mut has_body = conn.prepare(
        "SELECT 1 FROM fts_index WHERE rowid=(SELECT id FROM fts_rows WHERE card_id=?1)
         AND trim(plain_text,char(10))<>''",
    )?;
    // Check *all* live body passages, including unembedded edits. Media
    // captions and filenames alone do not count as document content.
    let mut chunks = conn.prepare(&format!(
        "SELECT k.rowid,k.card_id,k.asset_id,k.model,length(k.embedding_blob) {LIVE}
         AND k.space_id=?1 AND k.page_id=?2 AND (
           (k.asset_id IS NULL AND c.type <> 'media')
           OR (k.asset_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM assets a WHERE a.id=k.asset_id AND k.content <> trim(a.original_name)
           ))
         ) ORDER BY k.rowid"
    ))?;
    let mut vector = conn.prepare("SELECT embedding_blob FROM chunks WHERE rowid=?1")?;
    let mut output = Vec::new();
    'pages: for (index, page) in pages.iter().enumerate() {
        if !live.exists(params![page.id, space, page.created_at])? {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        let mut sources = Sources::new();
        let mut width = None;
        let mut rows = chunks.query(params![space, page.id])?;
        while let Some(row) = rows.next()? {
            let card = row.get_ref(1)?.as_str()?;
            let asset = row.get::<_, Option<String>>(2)?;
            if asset.is_none() && !sources.contains_key(card) && !has_body.exists([card])? {
                continue;
            }
            let length = row.get::<_, Option<u32>>(4)?.unwrap_or_default() as usize;
            if row.get_ref(3)?.as_str()? != model
                || !(4..=65536).contains(&length)
                || !length.is_multiple_of(4)
                || *width.get_or_insert(length / 4) != length / 4
            {
                continue 'pages;
            }
            sources
                .entry(card.to_owned())
                .or_default()
                .entry(asset)
                .or_default()
                .push(row.get(0)?);
        }
        if let Some(dimensions) = width {
            if let Some(mean) = page_mean(&mut vector, sources, dimensions)? {
                output.push((index + 1, mean));
            }
        }
    }
    Ok(output)
}

// Spread a fixed budget evenly over the ordered sources, then over their
// passages. Long PDFs cannot consume the other cards' share of the budget.
fn sample<T>(items: &[T], budget: usize) -> impl Iterator<Item = (&T, usize)> {
    let n = items.len().min(budget);
    (0..n).map(move |i| {
        let position = (2 * i + 1) * items.len() / (2 * n);
        (&items[position], budget / n + usize::from(i < budget % n))
    })
}

fn normalize(values: &mut [f64]) -> bool {
    let norm = values.iter().map(|x| x * x).sum::<f64>().sqrt();
    if !norm.is_finite() || norm < 1e-9 {
        return false;
    }
    for value in values {
        *value /= norm;
    }
    true
}

fn add(sum: &mut [f64], values: &[f64]) {
    for (s, v) in sum.iter_mut().zip(values) {
        *s += v;
    }
}

fn page_mean(
    stmt: &mut Statement<'_>,
    sources: Sources,
    dimensions: usize,
) -> rusqlite::Result<Option<Vec<f64>>> {
    let mut page = vec![0.0; dimensions];
    let cards: Vec<Vec<_>> = sources
        .into_values()
        .map(|docs| docs.into_values().collect())
        .collect();
    for (documents, budget) in sample(&cards, SAMPLES_PER_PAGE) {
        let mut card = vec![0.0; dimensions];
        for (rows, limit) in sample(documents, budget) {
            let mut document = vec![0.0; dimensions];
            for (id, _) in sample(rows, limit.min(SAMPLES_PER_DOCUMENT)) {
                let values = stmt.query_row([id], |row| {
                    let bytes = row.get_ref(0)?.as_blob()?;
                    Ok(bytes
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .map(|b| f32::from_le_bytes(*b))
                        .collect::<Vec<_>>())
                })?;
                if values.len() != dimensions || !valid_vector(&values) {
                    return Ok(None);
                }
                let mut unit: Vec<f64> = values.into_iter().map(f64::from).collect();
                if !normalize(&mut unit) {
                    return Ok(None);
                }
                add(&mut document, &unit);
            }
            if !normalize(&mut document) {
                return Ok(None);
            }
            add(&mut card, &document);
        }
        if !normalize(&mut card) {
            return Ok(None);
        }
        add(&mut page, &card);
    }
    Ok(normalize(&mut page).then_some(page))
}

// Complete linkage requires every pair across a merge to be close. A single
// mixed-topic page cannot pull two unrelated subjects into the same group.
fn classify(pages: &[(usize, Vec<f64>)]) -> PageGroups {
    let n = pages.len();
    let mut scores = vec![vec![f64::NEG_INFINITY; n]; n];
    let mut pairs = Vec::new();
    for (i, (_, a)) in pages.iter().enumerate() {
        for (j, (_, b)) in pages[..i].iter().enumerate() {
            if a.len() != b.len() {
                continue;
            }
            let score = a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
            scores[i][j] = score;
            scores[j][i] = score;
            pairs.push(score);
        }
    }
    // Embedding models have different background similarities. For larger
    // selections require separation above the lower quartile, with a floor
    // for noisy matches and a cap for collections of near-identical pages.
    let threshold = if pairs.len() < 6 {
        0.55
    } else {
        pairs.sort_unstable_by(f64::total_cmp);
        (pairs[pairs.len() / 4] + 0.10).clamp(0.50, 0.86)
    };
    let indexed: Vec<_> = pages.iter().map(|(i, _)| *i).collect();
    let mut groups: Vec<_> = indexed.iter().map(|i| vec![*i]).collect();
    loop {
        let mut best = None;
        let mut score = threshold;
        for i in 0..n {
            if groups[i].is_empty() {
                continue;
            }
            for j in i + 1..n {
                if !groups[j].is_empty() && scores[i][j] > score {
                    best = Some((i, j));
                    score = scores[i][j];
                }
            }
        }
        let Some((a, b)) = best else {
            break;
        };
        let merged = std::mem::take(&mut groups[b]);
        groups[a].extend(merged);
        for k in 0..n {
            scores[a][k] = scores[a][k].min(scores[b][k]);
            scores[k][a] = scores[a][k];
        }
    }
    groups.retain(|g| g.len() > 1);
    for group in &mut groups {
        group.sort_unstable();
    }
    PageGroups { indexed, groups }
}
