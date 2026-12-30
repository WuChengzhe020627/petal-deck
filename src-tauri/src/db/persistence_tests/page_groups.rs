//! Exercise the actual on-disk index, including edits, without an API key.
use super::*;

const MODEL: &str = "test/semantic";

fn pages(ids: &[&str]) -> Vec<rag::GroupPage> {
    ids.iter()
        .map(|s| rag::GroupPage {
            id: s.to_string(),
            created_at: 1,
        })
        .collect()
}
fn groups(db: &DbState, ids: &[&str]) -> Result<Value, Box<dyn std::error::Error>> {
    Ok(serde_json::to_value(db.page_groups(
        "s",
        MODEL,
        &pages(ids),
    )?)?)
}
fn note(id: &str, page: &str, text: &str) -> CardRecord {
    CardRecord {
        id: id.into(),
        page_id: page.into(),
        title: "Private heading".into(),
        ..card("note", json!({"html":format!("<p>{text}</p>")}))
    }
}
fn fill(db: &DbState) -> Test {
    loop {
        let rows = db.pending_chunks(None, MODEL)?;
        if rows.is_empty() {
            return Ok(());
        }
        let embeddings = rows
            .into_iter()
            .map(|chunk| {
                let vector = if chunk.content.contains("alpha") {
                    vec![1., 0., 0.]
                } else if chunk.content.contains("bridge") {
                    vec![0.8, 0.6, 0.]
                } else if chunk.content.contains("near") {
                    vec![0.93, 0.36, 0.]
                } else if chunk.content.contains("beta") {
                    vec![0., 50., 0.]
                } else {
                    vec![0., 0., 1.]
                };
                rag::Embedding {
                    id: chunk.id,
                    vector,
                }
            })
            .collect();
        db.store_embeddings(MODEL, embeddings)?;
    }
}
fn prepare(root: &Path) -> Result<DbState, Box<dyn std::error::Error>> {
    let db = fixture(root);
    db.conn.lock().unwrap().execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('other','Elsewhere',1,1);
         INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES
           ('r','s','Untitled',1,1), ('t','s','Untitled',1,1), ('u','s','Untitled',1,1),
           ('v','s','Untitled',1,1),('z','other','Untitled',1,1);",
    )?;
    enable_semantic(&db, MODEL)?;
    db.seed_workspace(
        &[],
        &[],
        &[
            note("n", "p", "alpha"),
            note("b", "q", "beta"),
            note("c", "r", "near"),
            note("d", "t", "beta"),
            note("e", "u", ""),
            note("f", "v", "separate"),
            note("outside", "z", "alpha"),
        ],
    )?;
    fill(&db)?;
    Ok(db)
}

#[test]
fn selected_live_pages_only_return_disjoint_ordinals_from_a_read_only_snapshot() -> Test {
    let root = tempdir()?;
    let db = prepare(root.path())?;
    let selection = ["q", "u", "r", "v", "t", "p"];
    let expected = json!({"indexed":[1,3,4,5,6],"groups":[[1,5],[3,6]]});
    assert_eq!(groups(&db, &selection)?, expected);
    assert_eq!(
        groups(&db, &["p", "t"])?,
        json!({"indexed":[1,2],"groups":[]})
    );
    // Hold the main writer during a read. The analysis cannot use that
    // connection, see uncommitted edits or change the cache.
    let mut writer = db.conn.lock().unwrap();
    let tx = writer.transaction()?;
    tx.execute("DELETE FROM chunks", [])?;
    assert_eq!(groups(&db, &selection)?, expected);
    tx.rollback()?;
    drop(writer);
    assert_eq!(groups(&db, &selection)?, expected);
    for invalid in [&["p", "p"], &["p", "z"], &["p", "missing"]] {
        assert!(groups(&db, invalid).is_err());
    }
    let mut replaced = pages(&["p", "q"]);
    replaced[1].created_at = 2;
    assert!(db.page_groups("s", MODEL, &replaced).is_err());
    assert!(db
        .page_groups("s", "different", &pages(&["p", "q"]))
        .is_err());
    assert!(db.pending_chunks(None, MODEL)?.is_empty());
    Ok(())
}

#[test]
fn even_a_long_or_irregular_card_title_cannot_stand_in_for_body_text() -> Test {
    let root = tempdir()?;
    let db = prepare(root.path())?;
    for title in ["  alpha\t  notes  ".to_string(), "alpha notes ".repeat(250)] {
        let mut empty = note("e", "u", "  ");
        empty.title = title;
        db.upsert_card(&empty)?;
        fill(&db)?;
        assert_eq!(
            groups(&db, &["p", "u"])?,
            json!({"indexed":[1],"groups":[]})
        );
    }
    Ok(())
}

#[test]
fn mixed_topics_dont_chain_and_incomplete_pages_never_use_old_vectors() -> Test {
    let root = tempdir()?;
    let db = prepare(root.path())?;
    db.upsert_card(&note("c", "r", "bridge"))?;
    fill(&db)?;
    let selection = ["p", "q", "r"];
    assert_eq!(groups(&db, &selection)?["groups"], json!([[1, 3]]));
    db.upsert_card(&note("extra", "p", "new"))?;
    let before = db.pending_chunks(None, MODEL)?.len();
    assert_eq!(
        groups(&db, &selection)?,
        json!({"indexed":[2,3],"groups":[[2,3]]})
    );
    assert_eq!(db.pending_chunks(None, MODEL)?.len(), before);
    db.delete_card("extra")?;
    db.upsert_card(&note("c", "r", "beta"))?;
    assert_eq!(
        groups(&db, &selection)?,
        json!({"indexed":[1,2],"groups":[]})
    );
    fill(&db)?;
    assert_eq!(groups(&db, &selection)?["groups"], json!([[2, 3]]));
    db.delete_card("c")?;
    assert_eq!(
        groups(&db, &selection)?,
        json!({"indexed":[1,2],"groups":[]})
    );
    db.delete_page("r")?;
    assert!(groups(&db, &selection).is_err());
    Ok(())
}

#[test]
fn models_reindex_and_bad_vectors_never_mix_or_rebuild_during_grouping() -> Test {
    let root = tempdir()?;
    let db = prepare(root.path())?;
    let selection = ["p", "r"];
    assert_eq!(groups(&db, &selection)?["groups"], json!([[1, 2]]));
    for bad in [Vec::new(), vec![10_u8; 3], vec![0_u8; 12], vec![255_u8; 12]] {
        db.conn.lock().unwrap().execute(
            "UPDATE chunks SET embedding_blob=?1 WHERE page_id='r'",
            [bad],
        )?;
        assert_eq!(groups(&db, &selection)?, json!({"indexed":[1],"groups":[]}));
    }
    db.conn.lock().unwrap().execute(
        "UPDATE chunks SET embedding_blob=?1 WHERE page_id='r'",
        [1.0_f32.to_le_bytes().to_vec()],
    )?;
    assert_eq!(groups(&db, &selection)?["groups"], json!([]));
    db.conn
        .lock()
        .unwrap()
        .execute("UPDATE chunks SET model='stale' WHERE page_id='r'", [])?;
    assert_eq!(groups(&db, &selection)?["indexed"], json!([1]));
    db.reindex()?;
    assert_eq!(groups(&db, &selection)?, json!({"indexed":[],"groups":[]}));
    fill(&db)?;
    assert_eq!(groups(&db, &selection)?["groups"], json!([[1, 2]]));
    db.save_config(&AppConfig {
        semantic_search: false,
        ..db.load_config()?
    })?;
    assert!(groups(&db, &selection).is_err());
    enable_semantic(&db, MODEL)?;
    assert_eq!(groups(&db, &selection)?["groups"], json!([[1, 2]]));
    enable_semantic(&db, "replacement")?;
    assert!(groups(&db, &selection).is_err());
    assert!(db
        .page_groups("s", "replacement", &pages(&selection))?
        .indexed
        .is_empty());
    db.save_config(&AppConfig {
        semantic_search: false,
        ..db.load_config()?
    })?;
    assert!(db
        .page_groups("s", "replacement", &pages(&selection))
        .is_err());
    Ok(())
}

#[test]
fn long_document_cannot_outvote_a_peer_card_and_detaching_retires_its_vote() -> Test {
    let root = tempdir()?;
    let db = prepare(root.path())?;
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let text = (0..9500).map(|n| format!("beta{n} ")).collect::<String>();
    db.store_asset(upload(text.as_bytes()))?;
    assert!(
        db.conn.lock().unwrap().query_row(
            "SELECT count(*) FROM chunks WHERE asset_id IS NOT NULL",
            [],
            |r| r.get::<_, i64>(0)
        )? > 64
    );
    assert_eq!(groups(&db, &["p", "q", "r"])?["indexed"], json!([2, 3]));
    fill(&db)?;
    assert_eq!(groups(&db, &["p", "q", "r"])?["groups"], json!([[1, 3]]));
    db.delete_card("n")?;
    assert_eq!(groups(&db, &["p", "q", "r"])?["groups"], json!([[1, 2]]));
    db.upsert_card(&card("media", json!({"items":[]})))?;
    assert_eq!(groups(&db, &["p", "q", "r"])?["indexed"], json!([2, 3]));
    Ok(())
}

#[test]
fn full_batch_of_same_named_pages_uses_content_at_4096_dimensions() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    enable_semantic(&db, MODEL)?;
    db.conn.lock().unwrap().execute_batch(
        "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<99)
         INSERT INTO pages(id,space_id,title,created_at,updated_at)
           SELECT 'doc-' || i,'s','Untitled',1,1 FROM n;",
    )?;
    let ids: Vec<_> = (0..100).map(|i| format!("doc-{i}")).collect();
    let cards: Vec<_> = ids
        .iter()
        .enumerate()
        .map(|(i, id)| note(id, id, &i.to_string()))
        .collect();
    db.seed_workspace(&[], &[], &cards)?;
    loop {
        let rows = db.pending_chunks(None, MODEL)?;
        if rows.is_empty() {
            break;
        }
        let mut batch = Vec::new();
        for row in rows {
            let i: usize = row.content.lines().last().unwrap().parse()?;
            let mut vector = vec![0.; 4096];
            vector[i % 10] = 1.;
            vector[4095 - i] = 0.2;
            batch.push(rag::Embedding { id: row.id, vector });
        }
        db.store_embeddings(MODEL, batch)?;
    }
    let mut selection: Vec<_> = ids.iter().map(String::as_str).collect();
    let groups_by_content: Vec<Vec<_>> =
        (1..=10).map(|n| (n..=100).step_by(10).collect()).collect();
    let expected = json!({"indexed": (1..=100).collect::<Vec<_>>(), "groups": groups_by_content});
    assert_eq!(groups(&db, &selection)?, expected);
    assert_eq!(groups(&db, &selection)?, expected);
    selection.push("q");
    assert!(groups(&db, &selection).is_err());
    assert!(groups(&db, &["p"]).is_err());
    Ok(())
}
