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
