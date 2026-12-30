use super::*;
use serde_json::json;
use std::{
    io::{Cursor, Write},
    path::Path,
};
use tempfile::tempdir;
use zip::{write::SimpleFileOptions, ZipWriter};

mod page_groups;
mod passage_scope;
mod search;

type Test = Result<(), Box<dyn std::error::Error>>;

fn fixture(root: &Path) -> DbState {
    let db = DbState::initialize(root.into()).unwrap();
    db.conn
        .lock()
        .unwrap()
        .execute_batch(
            "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('s','Research',1,1);
         INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES
           ('p','s','Design',1,1),('q','s','Copy',1,1);",
        )
        .unwrap();
    db
}

fn card(kind: &str, data: Value) -> CardRecord {
    CardRecord {
        id: kind.into(),
        page_id: "p".into(),
        card_type: kind.into(),
        title: String::new(),
        show_title: true,
        x: 0,
        y: 0,
        w: 6,
        h: 6,
        tint: "white".into(),
        data,
        created_at: 1,
        updated_at: 1,
    }
}

#[test]
fn upgrade_refreshes_options_and_extra_entries_without_ghost_hits() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut table = card(
        "table",
        json!({
            "columns":[{"id":"city","label":"City","kind":"status"}],
            "rows":[{"id":"r","cells":{"city":"Planned"}}]
        }),
    );
    db.upsert_card(&table)?;
    let stale = db.retrieve("Planned", None, "", vec![])?[0].id.clone();
    let original = card(
        "bookmark",
        json!({
            "title":"Reference","url":"https://example.org","note":""
        }),
    );
    db.upsert_card(&original)?;
    let citation = db.retrieve("Reference", None, "", vec![])?[0].id.clone();
    table.data["rows"][0]["cells"]["city"] = json!("Boston");
    table.data["columns"][0]["options"] = json!(["Boston", "Vienna"]);
    let mut links = card(
        "bookmark",
        json!({
            "title":"Reference","url":"https://example.org","note":"",
            "additional":[{"id":"link","title":"Workshop","url":"https://example.org/work","note":""}]
        }),
    );
    {
        let conn = db.conn.lock().unwrap();
        conn.execute(
            "UPDATE cards SET data_json=?1 WHERE id='table'",
            [table.data.to_string()],
        )?;
        conn.pragma_update(None, "user_version", DIRECTORY_LABEL_INDEX_VERSION)?;
    }
    drop(db);
    let db = DbState::initialize(root.path().into())?;
    assert!(db.valid_chunks(vec![stale])?.is_empty());
    assert!(db.search_cards("Planned")?.is_empty());
    assert_eq!(db.search_cards("Boston")?, ["table"]);
    assert!(db.search_cards("Vienna")?.is_empty());
    assert_eq!(db.retrieve("Boston", None, "", vec![])?[0].card_id, "table");
    db.upsert_card(&original)?;
    let owners = db.valid_chunks(vec![citation.clone()])?;
    assert_eq!(owners.len(), 1);
    assert_eq!(owners[0].id, citation);
    db.upsert_card(&links)?;
    let old = db.retrieve("Workshop", None, "", vec![])?[0].id.clone();
    links.data["primaryIndex"] = json!(1);
    db.upsert_card(&links)?;
    assert!(db.valid_chunks(vec![old])?.is_empty());
    let moved = db.retrieve("Workshop", None, "", vec![])?.remove(0);
    assert!(moved.content.find("Workshop").unwrap() < moved.content.find("Reference").unwrap());
    links.data["primaryIndex"] = json!(0);
    links.data["additional"] = json!([]);
    db.upsert_card(&links)?;
    assert!(db.valid_chunks(vec![moved.id])?.is_empty());
    assert!(db.search_cards("Workshop")?.is_empty());
    Ok(())
}

#[test]
fn indexes_only_searchable_fields_and_ranks_title_matches() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut cards = [
        card(
            "note",
            json!({"html":"<p>Con<strong>tact</strong>&nbsp; &amp; \nPlan</p><p>测试知识库 ÉTÉ</p>"}),
        ),
        card(
            "directory",
            json!({"entries":[{"primary":"Iris", "secondary":"Analyst", "tag":"Backup"}]}),
        ),
        card(
            "table",
            json!({"columns":[{"id":"internal","label":"Category"}],"rows":[{"cells":{"internal":"Office"}}]}),
        ),
        card(
            "media",
            json!({"items":[{"name":"meeting.docx","mimeType":"internal"}]}),
        ),
        card(
            "flowchart",
            json!({"nodes":[{"id":"internal","label":"Draft"}],"edges":[{"label":"Publish","source":"internal"}]}),
        ),
        card(
            "timeline",
            json!({"events":[{"date":"June","detail":"notebooks"}]}),
        ),
        card(
            "accordion",
            json!({"entries":[{"category":"Basics","source":"https://example.org"}]}),
        ),
        card(
            "metric",
            json!({"value":"99.9%","citation":"Sizing \"beta\"","caption":"Overtime"}),
        ),
        card(
            "bookmark",
            json!({"url":"https://music.example","note":"Sheet music"}),
        ),
    ];
    cards[1].title = "Contact".into();
    db.seed_workspace(&[], &[], &cards)?;
    for (term, expected) in [
        ("contact   & PLAN", "note"),
        ("知识", "note"),
        ("知", "note"),
        ("识库 é", "note"),
        ("ét", "note"),
        ("analyst", "directory"),
        ("backup", "directory"),
        ("FFI", "table"),
        ("category", "table"),
        (".docx", "media"),
        ("draft", "flowchart"),
        ("publish", "flowchart"),
        ("notebook", "timeline"),
        ("example.org", "accordion"),
        ("basics", "accordion"),
        ("99.9%", "metric"),
        ("\"beta\"", "metric"),
        ("sheet music", "bookmark"),
    ] {
        assert_eq!(db.search_cards(term)?, [expected], "{term}");
    }
    for term in [
        "",
        "  ",
        "internal",
        "strong",
        "nbsp",
        "https://missing",
        "OR *",
        "contact\" OR \"draft",
    ] {
        assert!(db.search_cards(term)?.is_empty(), "{term}");
    }
    assert_eq!(db.search_cards("contact")?, ["directory", "note"]);
    db.upsert_card(&card("note", json!({"html":"<p>Updated</p>"})))?;
    assert_eq!(db.search_cards("contact")?, ["directory"]);
    assert_eq!(db.search_cards("updated")?, ["note"]);
    db.reindex()?;
    assert_eq!(db.search_cards("updated")?, ["note"]);
    db.delete_card("directory")?;
    assert!(db.search_cards("contact")?.is_empty());
    db.delete_page("p")?;
    assert!(db.search_cards("updated")?.is_empty());
    Ok(())
}

fn upload(bytes: &[u8]) -> StoreAssetInput {
    StoreAssetInput {
        space_id: "s".into(),
        page_id: "p".into(),
        card_id: "media".into(),
        original_name: "memo.md".into(),
        before_item_id: None,
        bytes: bytes.to_vec(),
    }
}

fn enable_semantic(db: &DbState, model: &str) -> Result<AppConfig, String> {
    db.save_config(&AppConfig {
        semantic_search: true,
        embedding_model: model.into(),
        ..db.load_config()?
    })
}

#[test]
fn hybrid_search_uses_both_rankings_and_honors_scope() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.conn.lock().unwrap().execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('t','Other',1,1);
         INSERT INTO pages(id,space_id,title,created_at,updated_at) VALUES('r','t','Other page',1,1);",
    )?;
    let note = |id: &str, page: &str, title: &str, body: &str| CardRecord {
        id: id.into(),
        page_id: page.into(),
        title: title.into(),
        ..card("note", json!({"html":format!("<p>{body}</p>")}))
    };
    db.seed_workspace(
        &[],
        &[],
        &[
            note("keyword", "p", "Orion", "Glossary"),
            note("both", "p", "Map", "Orion constellation"),
            note("semantic", "r", "Stars", "Hunter"),
            note("unrelated", "q", "Food", "Dinner"),
        ],
    )?;
    let search = |page| db.retrieve("What is Orion?", page, "model-a", vec![1.0, 0.0]);
    assert!(db.pending_chunks(None, "model-a")?.is_empty());
    assert_eq!(search(None)?[0].card_id, "keyword");
    enable_semantic(&db, "model-a")?;
    assert_eq!(db.pending_chunks(Some("p"), "model-a")?.len(), 2);
    let rows = db
        .pending_chunks(None, "model-a")?
        .into_iter()
        .map(|chunk| rag::Embedding {
            id: chunk.id,
            vector: if chunk.content.contains("Hunter") {
                vec![1.0, 0.0]
            } else if chunk.content.contains("constellation") {
                vec![8.0, 6.0]
            } else {
                vec![0.0, 1.0]
            },
        })
        .collect();
    db.store_embeddings("model-a", rows)?;
    assert!(db.pending_chunks(None, "model-a")?.is_empty());
    let hits = search(None)?;
    assert_eq!(hits.len(), 3);
    assert_eq!(hits[0].card_id, "both");
    let remote = hits.iter().find(|hit| hit.card_id == "semantic").unwrap();
    assert_eq!((&*remote.space_id, &*remote.page_id), ("t", "r"));
    assert_eq!(search(Some("p"))?.len(), 2);
    assert!(search(Some("q"))?.is_empty());
    assert_eq!(
        db.retrieve("Orion", None, "other-model", vec![1.0, 0.0])?
            .len(),
        2
    );
    assert_eq!(db.retrieve("Orion", None, "model-a", vec![])?.len(), 2);
    assert!(db.retrieve("\" OR *", None, "", vec![])?.is_empty());
    db.delete_space("t")?;
    assert!(db.valid_chunks(vec![remote.id.clone()])?.is_empty());
    assert_eq!(search(None)?.len(), 2);
    Ok(())
}

#[test]
fn directory_role_upgrade_reuses_unaffected_vectors_and_retires_stale_citations() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut contacts = card(
        "directory",
        json!({"entries":[{
            "id":"r","primary":"Iris","secondary":"iris@example.org",
            "tag":"Engineering","extra":"private metadata"
        }]}),
    );
    let duplicate = CardRecord {
        id: "early".into(),
        ..card(
            "directory",
            json!({"entries":[{"id":"d","primary":"Platform","label":"Platform"}]}),
        )
    };
    db.seed_workspace(
        &[],
        &[],
        &[
            contacts.clone(),
            duplicate,
            card("note", json!({"html":"<p>Unrelated</p>"})),
        ],
    )?;
    enable_semantic(&db, "model")?;
    let rows = db
        .pending_chunks(None, "model")?
        .into_iter()
        .map(|chunk| rag::Embedding {
            id: chunk.id,
            vector: vec![1.0, 0.0],
        })
        .collect();
    db.store_embeddings("model", rows)?;
    let old = db.retrieve("Iris", None, "", vec![])?[0].id.clone();
    // v4 stored the label in data_json but omitted it from FTS and chunks.
    contacts.data["entries"][0]["label"] = json!("Principal Architect");
    {
        let conn = db.conn.lock().unwrap();
        conn.execute(
            "UPDATE cards SET data_json=?1 WHERE id='directory'",
            [contacts.data.to_string()],
        )?;
        conn.pragma_update(None, "user_version", CHUNK_INDEX_VERSION)?;
    }
    assert!(db.search_cards("Architect")?.is_empty());
    drop(db);

    let db = DbState::initialize(root.path().into())?;
    assert!(db.search_cards("private metadata")?.is_empty());
    assert!(db.valid_chunks(vec![old])?.is_empty());
    let pending = db.pending_chunks(None, "model")?;
    assert_eq!(pending.len(), 1);
    assert!(pending[0].content.contains("Principal Architect"));
    for field in [
        "Principal Architect",
        "Iris",
        "iris@example.org",
        "Engineering",
    ] {
        assert_eq!(db.search_cards(field)?, ["directory"]);
        let matched = &db.retrieve(field, None, "", vec![])?[0];
        assert_eq!(matched.card_id, contacts.id);
        assert_eq!(matched.content, pending[0].content);
    }
    let early = &db.retrieve("Platform", None, "", vec![])?[0];
    assert_eq!(early.content, "Platform");
    let saved = db
        .load_workspace()?
        .cards
        .into_iter()
        .find(|c| c.id == contacts.id)
        .unwrap();
    assert_eq!(saved.data, contacts.data);
    contacts.data["entries"][0]["label"] = json!("Systems Lead");
    db.upsert_card(&contacts)?;
    assert!(db.retrieve("Architect", None, "", vec![])?.is_empty());
    assert_eq!(db.search_cards("Systems Lead")?, ["directory"]);
    Ok(())
}

#[test]
fn m2_upgrade_backfills_and_drains_only_the_selected_page_in_batches() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let cards = (0..26)
        .map(|i| CardRecord {
            id: format!("note-{i}"),
            page_id: if i == 25 { "q".into() } else { "p".into() },
            y: i * 15,
            h: 15,
            ..card("note", json!({"html":format!("<p>Finding {i}</p>")}))
        })
        .collect::<Vec<_>>();
    db.seed_workspace(&[], &[], &cards)?;
    db.conn
        .lock()
        .unwrap()
        .execute_batch("PRAGMA user_version=3; DELETE FROM chunks; DROP INDEX chunks_by_model;")?;
    drop(db);
    let db = DbState::open(root.path().into())?;
    assert_eq!(
        db.conn
            .lock()
            .unwrap()
            .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))?,
        3
    );
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                db.ensure_ready().unwrap();
                assert_eq!(
                    db.retrieve("Finding", Some("p"), "", vec![]).unwrap().len(),
                    8
                );
            });
        }
        assert_eq!(db.load_workspace().unwrap().cards[1].y, 15);
    });
    enable_semantic(&db, "model")?;
    for count in [16, 9] {
        let batch = db.pending_chunks(Some("p"), "model")?;
        assert_eq!(batch.len(), count);
        assert!(batch.iter().all(|item| !item.content.contains("25")));
        let mut rows = batch
            .into_iter()
            .map(|item| rag::Embedding {
                id: item.id,
                vector: vec![1.0, 0.0],
            })
            .collect::<Vec<_>>();
        rows[0].vector.push(0.0);
        assert!(db.store_embeddings("model", rows).is_err());
        let batch = db.pending_chunks(Some("p"), "model")?;
        assert_eq!(batch.len(), count);
        // Only the 23rd pending passage matches this query semantically.
        let target = (count == 9).then(|| batch[6].content.clone());
        db.store_embeddings(
            "model",
            batch
                .into_iter()
                .map(|item| rag::Embedding {
                    id: item.id,
                    vector: if Some(&item.content) == target.as_ref() {
                        vec![0.0, 1.0]
                    } else {
                        vec![1.0, 0.0]
                    },
                })
                .collect(),
        )?;
        let coverage = |page| db.retrieve_with_status("unmatched", page, "model", vec![0.0, 1.0]);
        let page = coverage(Some("p"))?;
        assert!(!page.fallback);
        assert_eq!(
            page.hits.into_iter().map(|h| h.content).collect::<Vec<_>>(),
            target.into_iter().collect::<Vec<_>>()
        );
        assert_eq!(page.partial, count == 16);
        assert!(coverage(None)?.partial, "Page q is still pending");
    }
    drop(db);
    let db = DbState::initialize(root.path().into())?;
    assert!(db.pending_chunks(Some("p"), "model")?.is_empty());
    assert_eq!(db.pending_chunks(None, "model")?.len(), 1);
    assert_eq!(
        db.retrieve("unrelated", Some("p"), "model", vec![1.0, 0.0])?
            .len(),
        8
    );
    Ok(())
}

#[test]
fn rejected_embedding_batches_report_zero_and_keep_the_usable_cache() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("note", json!({"html":"<p>First passage</p>"})))?;
    enable_semantic(&db, "model")?;
    let pending = || db.pending_chunks(Some("p"), "model");
    let store = |id: &str, width| {
        db.store_embeddings(
            "model",
            vec![rag::Embedding {
                id: id.into(),
                vector: vec![0.5; width],
            }],
        )
    };
    let a = pending()?.remove(0);
    assert_eq!(store(&a.id, 2)?, 1);
    assert_eq!(store(&a.id, 2)?, 0);
    let mut second = card("note", json!({"html":"<p>Another topic</p>"}));
    second.id = "next".to_owned();
    second.y = 30;
    db.upsert_card(&second)?;
    let b = pending()?.remove(0);
    assert_eq!(store(&b.id, 3)?, 0);
    assert_eq!(pending()?.len(), 1);
    let hits = db.retrieve("unmatched", Some("p"), "model", vec![1.0, 1.0])?;
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].content, a.content);
    assert_eq!(store(&b.id, 2)?, 1);
    assert!(pending()?.is_empty());
    Ok(())
}

#[test]
fn model_switch_rebuild_and_edit_reject_late_embeddings() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut note = card("note", json!({"html":"<p>First revision</p>"}));
    db.upsert_card(&note)?;
    enable_semantic(&db, "first")?;
    let pending = |model| db.pending_chunks(None, model);
    let original = pending("first")?.remove(0);
    let store = |model, id: &str, vector| {
        db.store_embeddings(
            model,
            vec![rag::Embedding {
                id: id.to_owned(),
                vector,
            }],
        )
    };
    let citation = db.retrieve("revision", None, "", vec![])?.remove(0).id;
    assert!(store("first", &original.id, vec![f32::NAN]).is_err());
    assert!(store("first", &original.id, vec![0.0]).is_err());
    store("first", &original.id, vec![0.5, -0.5])?;
    note.tint = "rose".into();
    db.upsert_card(&note)?;
    assert!(pending("first")?.is_empty());
    enable_semantic(&db, "second")?;
    assert!(pending("first")?.is_empty());
    assert!(db.conn.lock().unwrap().query_row(
        "SELECT model='' AND embedding_blob IS NULL FROM chunks",
        [],
        |row| row.get::<_, bool>(0)
    )?);
    let next = pending("second")?.remove(0);
    store("first", &original.id, vec![1.0, 1.0])?;
    store("second", &next.id, vec![1.0, 0.0, 0.0])?;
    assert_eq!(
        db.retrieve("new", None, "second", vec![2.0, 0.0, 0.0])?
            .len(),
        1
    );
    let reset = db.retrieve_with_status("new", None, "second", vec![1.0, 0.0])?;
    assert!(reset.hits.is_empty() && reset.fallback && reset.partial);
    assert_eq!(pending("second")?.len(), 1);
    enable_semantic(&db, "first")?;
    store("first", &original.id, vec![1.0, 0.0])?;
    let job = pending("first")?.remove(0);
    db.reindex()?;
    store("first", &job.id, vec![1.0, 0.0])?;
    assert_eq!(db.valid_chunks(vec![citation.clone()])?.len(), 1);
    let obsolete = pending("first")?.remove(0);
    note.data = json!({"html":"<p>Latest version</p>"});
    db.upsert_card(&note)?;
    store("first", &obsolete.id, vec![1.0, 0.0])?;
    assert!(db.valid_chunks(vec![citation])?.is_empty());
    assert!(db
        .retrieve("revision", None, "first", vec![1.0, 0.0])?
        .is_empty());
    let fresh = pending("first")?.remove(0);
    assert!(fresh.content.contains("Latest"));
    db.delete_card(&note.id)?;
    store("first", &fresh.id, vec![1.0, 0.0])?;
    assert!(db
        .retrieve("Latest", None, "first", vec![1.0, 0.0])?
        .is_empty());
    Ok(())
}

#[test]
fn long_attachment_passages_follow_each_copy_and_external_reindex() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let mut content = "研究".repeat(498);
    content.push_str("UnicodeBoundary");
    content.push_str(&" paragraph ".repeat(900));
    content.push_str("知识 最终结论");
    let file = db.store_asset(upload(content.as_bytes()))?;
    let file_revision = db.asset_revision("media", &file.id)?;
    assert!(file_revision.starts_with("file:"));
    assert!(db.asset_revision("missing", &file.id).is_err());
    assert!(db
        .valid_chunks(vec!["file::".into(), "file:!::!.exe".into()])?
        .is_empty());
    db.reindex()?;
    assert_eq!(file_revision, db.asset_revision("media", &file.id)?);
    let search = |query| db.retrieve(query, None, "", vec![]);
    assert!(!search("UnicodeBoundary")?.is_empty());
    let late = search("知识")?.remove(0);
    assert_eq!(late.asset_id.as_deref(), Some(file.id.as_str()));
    assert!(late.content.chars().count() <= 1000);
    assert!(late.content.contains("最终结论"));
    let mut copy = db.load_workspace()?.cards.remove(0);
    copy.id = "clone".into();
    copy.page_id = "q".into();
    db.upsert_card(&copy)?;
    let copied = db.asset_revision("clone", &file.id)?;
    assert_ne!(copied, file_revision);
    assert_eq!(search("最终结论")?.len(), 2);
    db.delete_page("p")?;
    let owners = db.valid_chunks(vec![late.id, file_revision, copied.clone()])?;
    assert_eq!(owners.len(), 1);
    let owner = &owners[0];
    assert_eq!(owner.id, copied);
    assert_eq!(owner.space_id, "s");
    assert_eq!(owner.page_id, "q");
    assert_eq!(owner.card_id, "clone");
    assert_eq!(owner.asset_id.as_deref(), Some(file.id.as_str()));
    let surviving = search("知识")?.remove(0);
    assert_eq!(surviving.card_id, "clone");
    fs::write(&file.abs_path, format!("{content} Additional notes"))?;
    db.reindex()?;
    assert!(db.valid_chunks(vec![copied])?.is_empty());
    fs::write(&file.abs_path, "Revised attachment")?;
    db.reindex()?;
    assert!(db.valid_chunks(vec![surviving.id])?.is_empty());
    assert!(search("知识")?.is_empty());
    assert_eq!(search("revised")?.len(), 1);
    copy.data = json!({"items":[]});
    db.upsert_card(&copy)?;
    assert!(search("revised")?.is_empty());
    Ok(())
}

#[test]
fn media_reference_lifetime_and_atomic_upload() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    assert!(db.store_asset(upload(b"missing card")).is_err());
    assert!(fs::read_dir(&db.files_dir)?.next().is_none());

    db.upsert_card(&card("media", json!({"items":[]})))?;
    let asset = db.store_asset(upload(b"Research\nnotes"))?;
    assert_eq!(db.search_cards("search notes")?, ["media"]);
    let mut copy = db.load_workspace()?.cards.remove(0);
    copy.id = "copy".into();
    copy.page_id = "q".into();
    copy.data["items"][0]["absPath"] = json!("other/file");
    db.upsert_card(&copy)?;
    assert_eq!(db.search_cards("memo.md")?.len(), 2);
    db.delete_page("p")?;
    let snapshot = db.load_workspace()?;
    assert_eq!(snapshot.assets[0].card_id, "copy");
    assert_eq!(snapshot.assets[0].page_id, "q");
    assert_eq!(
        snapshot.cards[0].data["items"][0]["absPath"],
        asset.abs_path
    );
    assert_eq!(db.search_cards("notes")?, ["copy"]);
    let duplicate = CardRecord {
        id: "second".into(),
        ..copy.clone()
    };
    db.upsert_card(&duplicate)?;
    db.delete_card("second")?;
    assert_eq!(db.search_cards("notes")?, ["copy"]);
    assert_eq!(fs::read_to_string(&asset.abs_path)?, "Research\nnotes");
    copy.data = json!({"items":[]});
    db.upsert_card(&copy)?;
    assert!(!Path::new(&asset.abs_path).exists());
    assert!(db.load_workspace()?.assets.is_empty());
    assert!(db.search_cards("notes")?.is_empty());
    Ok(())
}

#[test]
fn media_insertion_keeps_picker_order_and_rejects_stale_neighbors() -> Test {
    let root = tempdir()?;
    let db = fixture(&root.path().join("workspace"));
    let mut media = card("media", json!({"items":[], "extra":"retained"}));
    media.h = 16;
    db.upsert_card(&media)?;
    let first = db.store_asset(upload(b"First file"))?;
    let last = db.store_asset(upload(b"Last file"))?;
    let mut middle = upload(b"Indexable inserted content");
    middle.before_item_id = Some(last.id.clone());
    let second = db.store_asset(middle.clone())?;
    let path = root.path().join("third.txt");
    fs::write(&path, "From a path")?;
    let third = db.store_asset_path(
        &path.to_string_lossy(),
        "s".into(),
        "p".into(),
        "media".into(),
        Some(last.id.clone()),
    )?;
    let check = || -> Test {
        let workspace = db.load_workspace()?;
        let data = &workspace.cards[0].data;
        let ids: Vec<_> = data["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, [&first.id, &second.id, &third.id, &last.id]);
        assert_eq!(data["extra"], "retained");
        assert_eq!(workspace.assets.len(), 4);
        assert_eq!(db.search_cards("Indexable")?, ["media"]);
        Ok(())
    };
    check()?;
    middle.before_item_id = Some("removed".into());
    assert!(db.store_asset(middle).is_err());
    assert_eq!(fs::read_dir(&db.files_dir)?.count(), 4);
    check()?;
    let backup = db.export_vault(false)?;
    db.import_vault(&backup)?;
    check()?;
    Ok(())
}

#[test]
fn pasted_paths_copy_local_files_and_only_open_vault_documents() -> Test {
    let root = tempdir()?;
    let db = fixture(&root.path().join("workspace"));
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let attach =
        |path: &str| db.store_asset_path(path, "s".into(), "p".into(), "media".into(), None);
    let source = root.path().join("Project brief.MARKDOWN");
    fs::write(&source, "Chapter one")?;
    let saved = attach(&format!(" \"{}\" ", source.display()))?;
    assert_eq!(saved.mime_type, "text/markdown");
    assert_eq!(saved.original_name, "Project brief.MARKDOWN");
    assert_eq!(db.search_cards("pter one")?, ["media"]);
    fs::write(&source, "New version")?;
    let copy = db.openable_asset_path(&saved.id)?;
    assert!(copy.starts_with(&db.files_dir));
    assert_eq!(fs::read_to_string(&copy)?, "Chapter one");
    assert!(db.openable_asset_path(&saved.abs_path).is_err());

    let picture = root.path().join("Poster.PNG");
    fs::write(&picture, b"raw bytes")?;
    let image = attach(&picture.to_string_lossy())?;
    assert_eq!(image.mime_type, "image/png");
    assert!(db.openable_asset_path(&image.id).is_err());
    let unsupported = root.path().join("hidden.pdf.exe");
    fs::write(&unsupported, b"not a document")?;
    assert!(attach(&unsupported.to_string_lossy()).is_err());
    assert!(attach(&db.config_path.to_string_lossy()).is_err());
    assert!(attach(&copy.to_string_lossy()).is_err());
    assert!(attach(&root.path().to_string_lossy()).is_err());
    assert!(attach("relative.txt").is_err());
    let link = root.path().join("linked.md");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&source, &link)?;
    // Windows symlink creation may require developer mode.
    #[cfg(windows)]
    let _ = std::os::windows::fs::symlink_file(&source, &link);
    assert!(attach(&link.to_string_lossy()).is_err());
    assert_eq!(db.load_workspace()?.assets.len(), 2);
    fs::remove_file(&copy)?;
    assert!(db.openable_asset_path(&saved.id).is_err());
    Ok(())
}

#[test]
fn allowed_files_share_one_policy_for_both_upload_routes_and_opening() -> Test {
    let root = tempdir()?;
    let db = fixture(&root.path().join("Research workspace"));
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let types: std::collections::BTreeMap<&str, &str> =
        serde_json::from_str(include_str!("../../../src/lib/assetTypes.json"))?;
    for (ext, mime) in types {
        let name = format!("测试 Example.{}", ext.to_ascii_uppercase());
        let contents = format!("Example contents for {ext}");
        let source = root.path().join(&name);
        fs::write(&source, &contents)?;
        let mut input = upload(contents.as_bytes());
        input.original_name = name.clone();
        let dropped = db.store_asset(input)?;
        let pasted = db.store_asset_path(
            &source.to_string_lossy(),
            "s".into(),
            "p".into(),
            "media".into(),
            None,
        )?;
        for item in [dropped, pasted] {
            assert_eq!(item.mime_type, mime, "{ext}");
            assert_eq!(item.original_name, name);
            assert_eq!(fs::read_to_string(&item.abs_path)?, contents);
            if mime.starts_with("image/") {
                assert!(!item.has_text);
                assert!(db.openable_asset_path(&item.id).is_err());
                continue;
            }
            let copy = db.openable_asset_path(&item.id)?;
            assert_eq!(copy.extension().unwrap(), ext);
            let (target, viewer) = DbState::asset_opener(&copy)?;
            if mime.starts_with("text/") || mime == "application/json" {
                assert!(item.has_text, "{ext}");
                assert_eq!(db.asset_text(&item.id)?, contents);
            }
            if mime == "text/plain" && ext != "txt" {
                #[cfg(windows)]
                {
                    assert_eq!(target, format!("\"{}\"", copy.display()));
                    let app = Path::new(viewer.as_deref().unwrap());
                    assert!(app.is_absolute() && app.ends_with("notepad.exe"), "{app:?}");
                }
                #[cfg(target_os = "macos")]
                {
                    assert_eq!(target, copy.to_string_lossy());
                    assert_eq!(viewer.as_deref(), Some("/System/Applications/TextEdit.app"));
                }
            } else {
                assert_eq!(target, copy.to_string_lossy());
                assert!(viewer.is_none());
            }
        }
    }
    assert_eq!(db.search_cards("contents for rs")?, ["media"]);
    Ok(())
}

#[test]
fn dangerous_and_unrecognized_types_never_reach_the_vault() -> Test {
    let root = tempdir()?;
    let db = fixture(&root.path().join("workspace"));
    db.upsert_card(&card("media", json!({"items":[]})))?;
    for suffix in [
        "EXE", "msi", "app", "cmd", "Bat", "com", "ps1", "vbs", "js", "command", "py", "sh", "lnk",
        "url", "hta", "html", "reg", "docm", "xlsm", "unknown",
    ] {
        let name = format!("disguised.pdf.{suffix}");
        let source = root.path().join(&name);
        fs::write(&source, "Rejected")?;
        let mut input: StoreAssetInput = serde_json::from_value(json!({
            "spaceId":"s","pageId":"p","cardId":"media",
            "originalName":name,"mimeType":"text/plain"
        }))?;
        input.bytes = b"Rejected".to_vec();
        assert!(db.store_asset(input).is_err(), "{suffix}");
        assert!(
            db.store_asset_path(
                &source.to_string_lossy(),
                "s".into(),
                "p".into(),
                "media".into(),
                None
            )
            .is_err(),
            "{suffix}"
        );
    }
    for name in [
        "../note.md",
        r"dir\note.md",
        "doc.exe:note.md",
        "empty",
        "a\0.md",
        "a.md.",
    ] {
        let mut input = upload(b"Rejected");
        input.original_name = name.into();
        assert!(db.store_asset(input).is_err(), "{name:?}");
    }
    let snapshot = db.load_workspace()?;
    assert!(snapshot.assets.is_empty());
    assert_eq!(snapshot.cards[0].data["items"], json!([]));
    assert!(fs::read_dir(&db.files_dir)?.next().is_none());
    assert!(db.search_cards("Rejected")?.is_empty());
    Ok(())
}

#[test]
fn reindex_and_open_trust_the_vault_extension_over_legacy_mime() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let mut input = upload(b"original");
    input.original_name = "Document.TS".into();
    let file = db.store_asset(input)?;
    db.conn.lock().unwrap().execute_batch(
        "UPDATE assets SET mime_type='image/png';
         UPDATE cards SET data_json=json_set(data_json, '$.items[0].mimeType', 'image/png');",
    )?;
    fs::write(&file.abs_path, "Updated source")?;
    db.reindex()?;
    let snapshot = db.load_workspace()?;
    assert_eq!(snapshot.cards[0].data["items"][0]["mimeType"], "text/plain");
    assert_eq!(db.asset_text(&file.id)?, "Updated source");
    assert_eq!(db.search_cards("updated source")?, ["media"]);
    assert!(db.openable_asset_path(&file.id)?.ends_with(&file.rel_path));

    // A legacy attachment may have text/plain metadata but an unsafe path.
    let rel = format!("files/{}.cmd", file.id);
    fs::rename(&file.abs_path, root.path().join(&rel))?;
    db.conn.lock().unwrap().execute(
        "UPDATE assets SET original_name='Document.txt', mime_type='text/plain', rel_path=?1",
        [rel],
    )?;
    db.reindex()?;
    assert_eq!(db.asset_text(&file.id)?, "Updated source");
    assert!(db.openable_asset_path(&file.id).is_err());
    Ok(())
}

#[test]
fn commit_failure_rolls_back_file_card_and_index() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("media", json!({"items":[]})))?;
    // Force the error at commit, after the file has reached its final path.
    db.conn.lock().unwrap().execute_batch(
        "CREATE TABLE fail_commit (owner TEXT REFERENCES cards(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER fail_upload AFTER INSERT ON assets
         BEGIN INSERT INTO fail_commit VALUES ('missing'); END;",
    )?;
    assert!(db.store_asset(upload(b"Uncommitted")).is_err());
    assert!(fs::read_dir(&db.files_dir)?.next().is_none());
    let snapshot = db.load_workspace()?;
    assert!(snapshot.assets.is_empty());
    assert_eq!(snapshot.cards[0].data["items"], json!([]));
    assert!(db.search_cards("Uncommitted")?.is_empty());
    assert_eq!(
        db.conn
            .lock()
            .unwrap()
            .query_row("SELECT count(*) FROM chunks", [], |row| row
                .get::<_, i64>(0))?,
        0
    );
    Ok(())
}

#[test]
fn legacy_grid_scales_once_on_open_and_on_restore() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut note = card("note", json!({"html":"<p>Untouched</p>"}));
    note.y = 7;
    db.upsert_card(&note)?;
    db.conn
        .lock()
        .unwrap()
        .pragma_update(None, "user_version", 2)?;
    let old = db.export_vault(false)?;
    drop(db);

    let check = |db: &DbState| -> Test {
        let snapshot = db.load_workspace()?;
        let item = &snapshot.cards[0];
        assert_eq!((item.x, item.y, item.w, item.h), (0, 21, 6, 18));
        assert_eq!(item.data, note.data);
        Ok(())
    };
    let db = DbState::initialize(root.path().into())?;
    check(&db)?;
    let current = db.export_vault(false)?;
    db.import_vault(&old)?;
    check(&db)?;
    db.import_vault(&current)?;
    check(&db)?;
    drop(db);
    check(&DbState::initialize(root.path().into())?)
}

#[test]
fn migration_recovers_m1_data_and_reindex_reads_external_edits() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let file = db.store_asset(upload("旧文本".as_bytes()))?;
    db.conn.lock().unwrap().execute_batch(
        "PRAGMA user_version=0;
         DROP TABLE card_assets;
         DROP TABLE fts_rows;
         DROP TABLE fts_index;
         CREATE VIRTUAL TABLE fts_index USING fts5(
            card_id UNINDEXED, page_id UNINDEXED, space_id UNINDEXED, title, plain_text
         );
         UPDATE cards SET data_json=json_set(data_json, '$.items[0].absPath', '/untrusted/name',
                                             '$.items[0].relPath', (SELECT rel_path FROM assets));
         DELETE FROM assets;",
    )?;
    drop(db);
    let db = DbState::initialize(root.path().into())?;
    assert_eq!(db.search_cards("旧文本")?, ["media"]);
    let raw: String =
        db.conn
            .lock()
            .unwrap()
            .query_row("SELECT data_json FROM cards", [], |r| r.get(0))?;
    assert!(!raw.contains("absPath"));
    fs::write(&file.abs_path, "amended")?;
    db.reindex()?;
    assert_eq!(db.search_cards("mend")?, ["media"]);
    assert_eq!(db.load_workspace()?.assets[0].size_bytes, 7);
    assert!(db.search_cards("旧文本")?.is_empty());
    db.delete_space("s")?;
    assert!(!Path::new(&file.abs_path).exists());
    Ok(())
}

fn office(files: &[(&str, &str)]) -> Vec<u8> {
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    for &(path, text) in files {
        archive
            .start_file(path, SimpleFileOptions::default())
            .unwrap();
        archive.write_all(text.as_bytes()).unwrap();
    }
    archive.finish().unwrap().into_inner()
}

#[test]
fn extracts_office_documents_and_encoded_text() {
    let doc = office(&[(
        "word/document.xml",
        r#"<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>Ri</w:t></w:r><w:r><w:t>sk &amp; re&#x77;ard</w:t></w:r></w:p></w:body></w:document>"#,
    )]);
    assert_eq!(
        extract::extract("Test.docx", &doc).unwrap().trim(),
        "Risk & reward"
    );
    let book = office(&[
        (
            "_rels/.rels",
            r#"<Relationships><Relationship Id="root" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships><Relationship Id="a" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/workbook.xml",
            r#"<workbook xmlns:r="urn:test"><sheets><sheet name="Study" sheetId="1" r:id="a"/></sheets></workbook>"#,
        ),
        (
            "xl/sharedStrings.xml",
            r#"<sst count="1" uniqueCount="1"><si><t>Baseline</t></si></sst>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>412</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    let text = extract::extract("Test.XLSX", &book).unwrap();
    assert!(text.contains("Baseline") && text.contains("412"), "{text}");
    assert_eq!(
        extract::extract("Test.txt", b"\xff\xfeM\0e\0m\0o\0").unwrap(),
        "Memo"
    );
    for name in ["image.png", "broken.pdf", "broken.xlsx", "broken.docx"] {
        assert!(extract::extract(name, b"bad bytes").is_none());
    }
}

#[test]
fn extracts_pdf_text_layer() -> Test {
    use lopdf::{dictionary, Document, Stream};
    let mut doc = Document::with_version("1.5");
    let pages = doc.new_object_id();
    let font = doc.add_object(dictionary!{ "Type"=>"Font", "Subtype"=>"Type1","BaseFont"=>"Helvetica", "Encoding"=>"WinAnsiEncoding" });
    let stream = doc.add_object(Stream::new(
        dictionary! {},
        b"BT /F1 12 Tf (Market research) Tj ET".to_vec(),
    ));
    let page = doc.add_object(dictionary! {
        "Type"=>"Page", "Parent"=>pages, "Contents"=>stream,
        "Resources"=>dictionary!{"Font"=>dictionary!{"F1"=>font}},
    });
    doc.objects.insert(
        pages,
        dictionary! {"Type"=>"Pages","Kids"=>vec![page.into()],"Count"=>1}.into(),
    );
    let root = doc.add_object(dictionary! {"Type"=>"Catalog", "Pages"=>pages});
    doc.trailer.set("Root", root);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes)?;
    let text = extract::extract("test.pdf", &bytes).unwrap();
    assert!(text.contains("Market research"), "{text}");
    Ok(())
}

#[test]
fn chinese_questions_retrieve_short_subjects_and_late_terms_without_vectors() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    for (id, page, text) in [
        ("budget", "p", "2026 Q1 预算上限为 50 万"),
        ("meeting", "p", "今日会议纪要：确定发布节奏"),
        ("diagram", "p", "流程图"),
        ("noise", "p", "我的总结"),
        ("elsewhere", "q", "我的预算，帮我找预算，总结会议，流程图"),
    ] {
        db.upsert_card(&CardRecord {
            id: id.into(),
            page_id: page.into(),
            ..card("note", json!({"html":format!("<p>{text}</p>")}))
        })?;
    }
    for (query, expected) in [
        ("我的预算", "budget"),
        ("帮我找预算", "budget"),
        ("帮我找Q1的预算", "budget"),
        ("图？", "diagram"),
        ("总结会议", "meeting"),
        (
            "请你仔细阅读当前工作区里的所有笔记与文档材料然后告诉我流程图是怎么保存视角的",
            "diagram",
        ),
    ] {
        let hits = db.retrieve(query, Some("p"), "", vec![])?;
        assert_eq!(hits.len(), 1, "{query}: {hits:?}");
        assert_eq!(hits[0].card_id, expected, "{query}");
    }
    let long = "请根据过去三个月发给你的各项记录仔细分析各环节开支是否合理并告诉我年末是否还有足够的钱用于组织团队去其他城市参加大型行业交流活动请给出最终预算";
    let hits = db.retrieve(long, Some("p"), "", vec![])?;
    assert_eq!(hits[0].card_id, "budget");
    for (ending, target) in [
        ("请给出最终预算是多少", "budget"),
        ("流程图怎么画才最清晰明了", "diagram"),
    ] {
        let query = long.replace("请给出最终预算", ending);
        let hits = db.retrieve(&query, Some("p"), "", vec![])?;
        assert_eq!(
            hits.first().map(|h| h.card_id.as_str()),
            Some(target),
            "{query}"
        );
    }
    Ok(())
}

#[test]
fn chinese_subjects_outrank_repeated_background_terms() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let note = |id: String, title: &str, text: &str| CardRecord {
        id,
        title: title.into(),
        ..card("note", json!({"html":format!("<p>{text}</p>")}))
    };
    for i in 0..8 {
        db.upsert_card(&note(format!("noise-{i}"), "工作区", "工作区日常说明记录"))?;
    }
    db.upsert_card(&note(
        "target".into(),
        "财务归档",
        "2026 Q1 预算上限为 50 万",
    ))?;
    let hits = db.retrieve("查看工作区里的预算", Some("p"), "", vec![])?;
    assert_eq!(hits.first().map(|h| h.card_id.as_str()), Some("target"));

    // Exceed the FTS candidate limit too. A rare standalone subject late in
    // insertion and ID order must get a chance even in a global search.
    for i in 0..70 {
        db.upsert_card(&note(format!("group-{i}"), "", "项目组成员名单"))?;
    }
    db.upsert_card(&note("z-contract".into(), "", "合同截止日期"))?;
    let hits = db.retrieve("帮我查项目组的合同", None, "", vec![])?;
    assert_eq!(hits.first().map(|h| h.card_id.as_str()), Some("z-contract"));
    Ok(())
}
