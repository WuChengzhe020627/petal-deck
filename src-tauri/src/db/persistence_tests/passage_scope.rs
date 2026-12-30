use super::*;

fn note(id: &str, page: &str, text: &str) -> CardRecord {
    CardRecord {
        id: id.into(),
        page_id: page.into(),
        title: id.into(),
        ..card("note", json!({"html":format!("<p>{text}</p>")}))
    }
}

fn fill(db: &DbState) -> Result<Vec<String>, String> {
    let mut inputs = Vec::new();
    loop {
        let pending = db.pending_chunks(None, "example")?;
        if pending.is_empty() {
            break;
        }
        let count = pending.len();
        assert!(count <= 16);
        let rows = pending
            .into_iter()
            .map(|row| {
                inputs.push(row.content);
                rag::Embedding {
                    id: row.id,
                    vector: vec![1.0, 0.5],
                }
            })
            .collect();
        assert_eq!(db.store_embeddings("example", rows)?, count);
    }
    Ok(inputs)
}

#[test]
fn global_index_reuses_other_spaces_and_unchanged_passages_after_a_single_edit() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.conn.lock().unwrap().execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('t','Other',1,1);
         INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES('r','t','Remote',1,1);",
    )?;
    let mut short = note("local", "p", "one");
    let long = |suffix: &str| {
        note(
            "long",
            "p",
            &("abcde".repeat(260) + &"条件".repeat(500) + suffix),
        )
    };
    let other: Vec<_> = (0..25)
        .map(|n| note(&format!("other{n}"), "r", "remote sentinel"))
        .collect();
    db.seed_workspace(&[], &[], &other)?;
    db.upsert_card(&short)?;
    db.upsert_card(&long("before"))?;
    db.upsert_card(&card("media", json!({"items":[]})))?;
    db.store_asset(upload("attachment sentinel".as_bytes()))?;
    assert!(db.pending_chunks(None, "example")?.is_empty());
    enable_semantic(&db, "example")?;
    let local = db.pending_chunks(Some("p"), "example")?;
    assert!(local.len() > 3 && local.iter().all(|row| !row.content.contains("remote")));
    let initial = fill(&db)?;
    assert_eq!(
        initial
            .iter()
            .filter(|s| s.contains("remote sentinel"))
            .count(),
        25
    );
    assert!(initial.iter().any(|s| s.contains("attachment sentinel")));
    short.tint = "rose".into();
    short.show_title = false;
    db.upsert_card(&short)?;
    db.update_cards_layout(&[CardLayoutPatch {
        id: short.id.clone(),
        x: 1,
        y: 11,
        w: 8,
        h: 9,
        updated_at: 3,
    }])?;
    assert!(fill(&db)?.is_empty());
    short.data = json!({"html":"<p>two</p>"});
    db.upsert_card(&short)?;
    assert_eq!(fill(&db)?, ["local\ntwo"]);
    db.upsert_card(&long("after"))?;
    let changed = fill(&db)?;
    assert_eq!(changed.len(), 1);
    assert!(changed[0].ends_with("after"));
    db.upsert_card(&note("unindexed", "r", "pending elsewhere"))?;
    assert!(db.pending_chunks(Some("p"), "example")?.is_empty());
    assert_eq!(fill(&db)?, ["unindexed\npending elsewhere"]);
    drop(db);
    let reopened = DbState::initialize(root.path().into())?;
    assert!(fill(&reopened)?.is_empty());
    Ok(())
}

#[test]
fn pausing_search_keeps_local_vectors_and_resumes_only_changed_passages() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.conn.lock().unwrap().execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('t','Other',1,1);
         INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES('r','t','Remote',1,1);",
    )?;
    let cards: Vec<_> = (0..12)
        .map(|i| note(&format!("item{i}"), if i < 6 { "p" } else { "r" }, "before"))
        .collect();
    db.seed_workspace(&[], &[], &cards)?;
    let mut config = enable_semantic(&db, "example")?;
    assert_eq!(fill(&db)?.len(), 12);
    config.semantic_search = false;
    db.save_config(&config)?;
    let cached: i64 = db.conn.lock().unwrap().query_row(
        "SELECT COUNT(*) FROM chunks WHERE embedding_blob IS NOT NULL AND model='example'",
        [],
        |row| row.get(0),
    )?;
    assert_eq!(cached, 12);
    assert!(db
        .retrieve("unmatched", None, "example", vec![1.0, 0.5])?
        .is_empty());
    assert_eq!(db.search_cards("before")?.len(), 12);
    db.upsert_card(&note("item0", "p", "after"))?;
    assert!(db.pending_chunks(None, "example")?.is_empty());
    drop(db);

    let db = DbState::initialize(root.path().into())?;
    assert!(!db.load_config()?.semantic_search);
    enable_semantic(&db, "example")?;
    assert!(db.pending_chunks(Some("r"), "example")?.is_empty());
    assert_eq!(fill(&db)?, ["item0\nafter"]);
    db.save_config(&config)?;
    enable_semantic(&db, "example")?;
    assert!(fill(&db)?.is_empty());
    db.save_config(&config)?;
    config.embedding_model = "replacement".into();
    db.save_config(&config)?;
    enable_semantic(&db, "replacement")?;
    assert_eq!(db.pending_chunks(None, "replacement")?.len(), 12);
    Ok(())
}

#[test]
fn a_consent_or_key_change_rejects_late_batches_even_after_reenabling() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&note("cached", "p", "keep"))?;
    let mut config = enable_semantic(&db, "example")?;
    assert_eq!(fill(&db)?.len(), 1);
    db.upsert_card(&note("pending", "p", "waiting"))?;
    let pending = || {
        db.pending_chunks(None, "example").map(|mut rows| {
            assert_eq!(rows.len(), 1);
            rows.remove(0).id
        })
    };
    let store = |id: String| {
        db.store_embeddings(
            "example",
            vec![rag::Embedding {
                id,
                vector: vec![0.5, 1.0],
            }],
        )
    };
    let before_pause = pending()?;
    config.semantic_search = false;
    db.save_config(&config)?;
    assert_eq!(store(before_pause.clone())?, 0);
    config.semantic_search = true;
    db.save_config(&config)?;
    assert_eq!(store(before_pause)?, 0);
    let before_key_change = pending()?;
    config.openrouter_api_key = "mock-only".into();
    db.save_config(&config)?;
    assert_eq!(store(before_key_change)?, 0);
    let same_key = pending()?;
    config.openrouter_api_key = " mock-only ".into();
    db.save_config(&config)?;
    assert_eq!(store(same_key)?, 1);
    assert!(fill(&db)?.is_empty());
    Ok(())
}

#[test]
fn external_refresh_requires_a_current_stamp_and_updates_only_live_copies() -> Test {
    use std::time::{Duration, UNIX_EPOCH};
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let doc = db.store_asset(upload(b"before"))?;
    let mut copy = db.load_workspace()?.cards.remove(0);
    copy.id = "copy".into();
    copy.page_id = "q".into();
    db.upsert_card(&copy)?;
    db.upsert_card(&note("other", "p", "unrelated"))?;
    enable_semantic(&db, "example")?;
    fill(&db)?;
    let old = db.asset_revision("media", &doc.id)?;
    let initial = db
        .document_stamps(vec![doc.id.clone()])
        .remove(&doc.id)
        .unwrap();
    fs::write(&doc.abs_path, "second")?;
    fs::File::options()
        .write(true)
        .open(&doc.abs_path)?
        .set_modified(UNIX_EPOCH + Duration::from_secs(1710000000))?;
    let mut stamps = db.document_stamps(vec![doc.id.clone(), "missing".into()]);
    assert_eq!(stamps.len(), 1);
    let changed = stamps.remove(&doc.id).unwrap();
    assert_ne!(initial, changed);
    assert!(db.refresh_document(&doc.id, &initial).is_err());
    assert_eq!(db.asset_text(&doc.id)?, "before");
    assert!(fill(&db)?.is_empty());
    assert!(db.refresh_document(&doc.id, &changed)?);
    assert!(db.search_cards("before")?.is_empty());
    assert_eq!(db.search_cards("second")?.len(), 2);
    assert!(db.valid_chunks(vec![old])?.is_empty());
    let pending = fill(&db)?;
    assert_eq!(pending.len(), 2);
    assert!(pending.iter().all(|s| s.ends_with("second")));
    assert!(db.refresh_document(&doc.id, &changed)?);
    assert!(fill(&db)?.is_empty());
    db.delete_card("media")?;
    fs::write(&doc.abs_path, "longer text")?;
    let latest = db
        .document_stamps(vec![doc.id.clone()])
        .remove(&doc.id)
        .unwrap();
    db.refresh_document(&doc.id, &latest)?;
    assert_eq!(db.load_workspace()?.assets[0].size_bytes, 11);
    assert_eq!(db.search_cards("longer")?, ["copy"]);
    assert_eq!(fill(&db)?.len(), 1);
    db.delete_card("copy")?;
    assert!(db.refresh_document(&doc.id, &latest).is_err());
    assert!(db.document_stamps(vec![doc.id]).is_empty());
    Ok(())
}

#[test]
fn page_overview_uses_live_opening_passages_in_canvas_order_without_file_bodies() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut first = note(
        "hidden title",
        "p",
        &("first ".to_owned() + &"X".repeat(2200)),
    );
    first.show_title = false;
    db.upsert_card(&first)?;
    db.upsert_card(&note("another page", "q", "private"))?;
    let mut media = card("media", json!({"items":[]}));
    media.y = 1;
    media.title = "Gallery".into();
    db.upsert_card(&media)?;
    db.store_asset(upload("private attachment".as_bytes()))?;
    for i in (0..10).rev() {
        let mut row = note(&i.to_string(), "p", "page summary");
        row.y = i / 2 + 2;
        row.x = i % 2;
        db.upsert_card(&row)?;
    }
    let hits = db.page_overview("p")?;
    assert_eq!(
        hits.iter().map(|h| h.card_id.as_str()).collect::<Vec<_>>(),
        ["hidden title", "media", "0", "1", "2", "3", "4", "5"]
    );
    assert!(hits.iter().all(|h| h.page_id == "p"
        && h.asset_id.is_none()
        && !h.content.contains("private")
        && !h.content.contains("hidden title")
        && h.content.chars().count() <= 1000));
    assert!(hits[0].content.starts_with("first"));
    assert_eq!(
        db.valid_chunks(hits.iter().map(|h| h.id.clone()).collect())?
            .len(),
        hits.len()
    );
    first.data = json!({"html": format!("<p>newer {}</p>", "X".repeat(2200))});
    db.upsert_card(&first)?;
    assert!(db.page_overview("p")?[0].content.starts_with("newer"));
    assert!(db.valid_chunks(vec![hits[0].id.clone()])?.is_empty());
    assert!(db.page_overview("missing")?.is_empty());
    Ok(())
}
