use super::{fixture, message, note, question, session, DbState, StorageResult};
use crate::db::StoreAssetInput;
use rusqlite::types::Value as Cell;
use serde_json::{json, Value};
use tempfile::tempdir;

const TREE: &str = r#"[{"id":"root","name":"Lab/2026","extension":{"number":123456789012345678901234}},{"id":"desk","name":"Filed","parentId":"root"},{"id":"peer","name":"Filed"}]"#;

fn plan() -> Value {
    json!({
        "kind":"organization", "status":"pending", "model":"test/model",
        "target":{"id":"s","name":"Research","createdAt":1},
        "pages":[
            {"id":"p","title":"Samples","createdAt":1,"path":["Science","Light"],"move":true},
            {"id":"q","title":"Wave","createdAt":2,"path":["Science","Light"],"move":true,
                "source":[{"id":"root","name":"Lab/2026"},{"id":"desk","name":"Filed"}]},
            {"id":"r","title":"Archive","createdAt":3,"path":[],"move":false}
        ]
    })
}

fn setup(root: &std::path::Path) -> StorageResult<DbState> {
    let db = fixture(root)?;
    let conn = db.conn.lock().unwrap();
    conn.execute("UPDATE spaces SET folders_json=?1 WHERE id='s'", [TREE])?;
    conn.execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at,order_index,folders_json)
         VALUES('other','Other',9,9,2,'[{\"id\":\"foreign\",\"name\":\"Filed\"}]');
         INSERT INTO pages(id,space_id,title,order_index,created_at,updated_at,folder_id) VALUES
          ('q','s','Wave',8,2,22,'desk'),('r','s','Archive',6,3,33,NULL),
          ('x','other','Sample',0,8,88,'foreign');",
    )?;
    drop(conn);
    db.append_turn(session(), question("u"), message("a", Some(plan())), true)?;
    Ok(db)
}

fn contents(db: &DbState) -> StorageResult<Vec<Vec<Vec<Cell>>>> {
    let conn = db.conn.lock().unwrap();
    let mut result = vec![];
    for sql in [
        "SELECT id,space_id,title,icon,created_at,updated_at,order_index FROM pages ORDER BY id",
        "SELECT * FROM cards ORDER BY id",
        "SELECT * FROM assets ORDER BY id",
        "SELECT * FROM card_assets ORDER BY card_id",
        "SELECT rowid,* FROM fts_index ORDER BY rowid",
        "SELECT * FROM chunks ORDER BY id",
        "SELECT * FROM pages WHERE space_id='other' OR id='r' ORDER BY id",
        "SELECT * FROM spaces WHERE id='other'",
    ] {
        let mut stmt = conn.prepare(sql)?;
        let cols = stmt.column_count();
        let rows = stmt.query_map([], |r| (0..cols).map(|i| r.get::<_, Cell>(i)).collect())?;
        result.push(rows.collect::<rusqlite::Result<_>>()?);
    }
    Ok(result)
}

fn decide(db: &DbState, old: &Value, next: &Value, action: &str) -> StorageResult<String> {
    Ok(db
        .decide_organization("a", old.clone(), next.clone(), action)?
        .status)
}

#[test]
fn moves_only_folder_ids_preserving_live_content_attachments_indexes_and_order() -> StorageResult<()>
{
    let root = tempdir()?;
    let db = setup(root.path())?;
    // Changes after the request, unrelated folder metadata and a new page
    // must survive. Guard the actual file and vector bytes too.
    let mut edited = note("n", 0);
    edited["updatedAt"] = json!(18);
    edited["data"] = json!({"html":"<p><em>LiveEdit</em></p>","extension":[42]});
    db.upsert_card(&serde_json::from_value(edited)?)?;
    let mut media = note("m", 6);
    media["type"] = json!("media");
    media["data"] = json!({"items":[]});
    db.upsert_card(&serde_json::from_value(media)?)?;
    db.store_asset(StoreAssetInput {
        space_id: "s".into(),
        page_id: "p".into(),
        card_id: "m".into(),
        original_name: "Memo.txt".into(),
        before_item_id: None,
        bytes: b"LightRef".to_vec(),
    })?;
    db.conn.lock().unwrap().execute_batch(
        "UPDATE chunks SET model='old-vector', embedding_blob=x'01020304';
         INSERT INTO pages(id,space_id,title,order_index,created_at,updated_at)
         VALUES('new','s','User addition',9,4,4);",
    )?;
    let before = contents(&db)?;
    assert!(!before[5].is_empty());
    let decision = db.decide_organization("a", plan(), plan(), "apply")?;
    assert_eq!(decision.status, "applied");
    let nav = decision.navigation.unwrap();
    let folders = &nav.spaces[0].folders;
    assert_eq!(folders.len(), 5);
    assert_eq!(folders[3].name, "Science");
    assert_eq!(folders[4].parent_id.as_ref(), Some(&folders[3].id));
    for id in ["p", "q"] {
        assert_eq!(
            nav.pages
                .iter()
                .find(|p| p.id == id)
                .unwrap()
                .folder_id
                .as_ref(),
            Some(&folders[4].id)
        );
    }
    let raw: String = db.conn.lock().unwrap().query_row(
        "SELECT folders_json FROM spaces WHERE id='s'",
        [],
        |r| r.get(0),
    )?;
    assert!(raw.starts_with(TREE.trim_end_matches(']')));
    assert_eq!(before, contents(&db)?);
    assert_eq!(db.search_cards("LiveEdit")?, ["n"]);
    assert_eq!(db.search_cards("LightRef")?, ["m"]);
    assert_eq!(
        std::fs::read(&db.load_workspace()?.assets[0].abs_path)?,
        b"LightRef"
    );
    // Another window moves the page again. A double Apply reads that change.
    db.conn
        .lock()
        .unwrap()
        .execute("UPDATE pages SET folder_id='peer' WHERE id='p'", [])?;
    let replay = db.decide_organization("a", plan(), plan(), "apply")?;
    assert_eq!(replay.status, "applied");
    let nav = replay.navigation.unwrap();
    assert_eq!(nav.spaces[0].folders.len(), 5);
    assert_eq!(
        nav.pages
            .iter()
            .find(|p| p.id == "p")
            .unwrap()
            .folder_id
            .as_deref(),
        Some("peer")
    );
    Ok(())
}

#[test]
fn same_named_pages_move_by_id_but_a_resident_page_still_blocks_apply() -> StorageResult<()> {
    let root = tempdir()?;
    let db = setup(root.path())?;
    db.conn.lock().unwrap().execute_batch(
        "UPDATE pages SET title='Blank' WHERE space_id='s';
         UPDATE pages SET folder_id='peer' WHERE id='r';",
    )?;
    let mut draft = plan();
    for p in draft["pages"].as_array_mut().unwrap() {
        p["title"] = json!("Blank");
    }
    db.append_turn(
        session(),
        question("blank-q"),
        message("blank", Some(draft.clone())),
        false,
    )?;
    let before = contents(&db)?;
    let mut occupied = draft.clone();
    for p in &mut occupied["pages"].as_array_mut().unwrap()[..2] {
        p["path"] = json!([]);
        p["existingFolder"] = json!([{"id":"peer","name":"Filed"}]);
    }
    for action in ["save", "apply"] {
        assert_eq!(
            db.decide_organization("blank", draft.clone(), occupied.clone(), action)?
                .status,
            "conflict"
        );
    }
    let result = db.decide_organization("blank", draft.clone(), draft, "apply")?;
    assert_eq!(result.status, "applied");
    let nav = result.navigation.unwrap();
    let folder = nav.spaces[0].folders.last().unwrap();
    assert_eq!(folder.name, "Light");
    for id in ["p", "q"] {
        let page = nav.pages.iter().find(|p| p.id == id).unwrap();
        assert_eq!(page.title, "Blank");
        assert_eq!(page.folder_id.as_ref(), Some(&folder.id));
    }
    assert_eq!(before, contents(&db)?);
    Ok(())
}

#[test]
fn stale_branches_titles_replacements_and_foreign_pages_block_whole_batch() -> StorageResult<()> {
    for sql in [
        "DELETE FROM pages WHERE id='q'",
        "UPDATE pages SET title='Changed' WHERE id='q'",
        "UPDATE pages SET folder_id='peer' WHERE id='q'",
        "UPDATE pages SET created_at=100 WHERE id='q'",
        "UPDATE pages SET space_id='other',folder_id='foreign' WHERE id='q'",
        "UPDATE spaces SET created_at=100 WHERE id='s'",
        "UPDATE spaces SET name='Renamed' WHERE id='s'",
        "UPDATE spaces SET folders_json=json_set(folders_json,'$[0].name','New') WHERE id='s'",
        "UPDATE spaces SET folders_json=json_set(folders_json,'$[0].parentId','peer') WHERE id='s'",
        "UPDATE spaces SET folders_json=json_set(folders_json,'$[2].name',' Science ') WHERE id='s'",
    ] {
        let root = tempdir()?;
        let db = setup(root.path())?;
        db.conn.lock().unwrap().execute(sql, [])?;
        for action in ["save", "apply"] {
            assert_eq!(decide(&db, &plan(), &plan(), action)?, "conflict", "{sql}");
        }
        let snap = db.load_workspace()?;
        assert!(snap.pages.iter().find(|p| p.id == "p").unwrap().folder_id.is_none());
        assert_eq!(snap.spaces[0].folders.len(), 3);
        assert_eq!(db.chat_messages("thread")?[1].stage, Some(plan()));
        assert_eq!(decide(&db, &plan(), &plan(), "discard")?, "discarded");
        assert_eq!(decide(&db, &plan(), &plan(), "apply")?, "discarded");
    }
    Ok(())
}

#[test]
fn review_is_bound_to_the_saved_sources_and_rejects_mixed_operations() -> StorageResult<()> {
    let root = tempdir()?;
    let db = setup(root.path())?;
    let approved = plan();
    for (pointer, value) in [
        ("/target/id", json!("other")),
        ("/pages/0/id", json!("x")),
        ("/pages/0/title", json!("rename")),
        ("/pages/1/createdAt", json!(5)),
        ("/pages/1/source", json!([{"id":"peer","name":"Filed"}])),
        ("/pages/0/path", json!(["A", "B", "C", "D", "E"])),
        ("/pages/0/path", json!(["A/B"])),
        ("/pages/0/path", json!([])), // No movement, already at the top.
        ("/pages/0/path", json!(["Filed"])), // Name collision is never an implicit selection.
        ("/model", json!("test/another")),
        ("/status", json!("applied")),
    ] {
        let mut bad = approved.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert_eq!(
            decide(&db, &approved, &bad, "apply")?,
            "conflict",
            "{pointer}"
        );
    }
    let mut bad = approved.clone();
    bad["pages"][0]["cards"] = json!([note("forged", 0)]);
    assert_eq!(decide(&db, &approved, &bad, "apply")?, "conflict");
    assert!(db
        .append_turn(session(), question("q2"), message("b", Some(bad)), false)
        .is_err());
    for branch in [
        json!([{"id":"foreign","name":"Filed"}]),
        json!([{"id":"desk","name":"Filed"}]),
        json!([{"id":"peer","name":"Filed"},{"id":"peer","name":"Filed"}]),
        json!([{"id":"root","name":"Wrong"}]),
    ] {
        let mut bad = approved.clone();
        bad["pages"][0]["existingFolder"] = branch;
        assert_eq!(decide(&db, &approved, &bad, "apply")?, "conflict");
    }
    let mut swapped = approved.clone();
    swapped["pages"].as_array_mut().unwrap().swap(0, 1);
    assert_eq!(decide(&db, &approved, &swapped, "save")?, "conflict");
    let mut forged = approved.clone();
    forged["pages"][0]["path"] = json!(["Malicious"]);
    assert_eq!(decide(&db, &forged, &forged, "apply")?, "conflict");
    assert_eq!(decide(&db, &approved, &approved, "unknown")?, "conflict");
    assert_eq!(db.resolve_stage("a", plan(), true, 0)?, "conflict");
    assert_eq!(db.resolve_workspace_plan("a", plan(), true)?, "conflict");
    assert_eq!(db.load_workspace()?.spaces[0].folders.len(), 3);
    Ok(())
}

#[test]
fn organization_restores_staged_choices_and_rolls_back_on_failed_commit() -> StorageResult<()> {
    let source = tempdir()?;
    let db = setup(source.path())?;
    let mut revised = plan();
    revised["pages"][0]["existingFolder"] = json!([{"id":"peer","name":"Filed"}]);
    revised["pages"][1]["move"] = json!(false);
    assert!(db
        .append_turn(
            session(),
            question("q2"),
            message("b", Some(revised.clone())),
            false
        )
        .is_err());
    assert_eq!(decide(&db, &plan(), &revised, "save")?, "saved");
    assert_eq!(decide(&db, &plan(), &plan(), "apply")?, "conflict");
    let zip = db.export_vault(false)?;
    let target = tempdir()?;
    let restored = DbState::initialize(target.path().into())?;
    restored.import_vault_bytes(&std::fs::read(source.path().join("backups").join(zip))?)?;
    assert_eq!(
        restored.chat_messages("thread")?[1].stage,
        Some(revised.clone())
    );
    restored.conn.lock().unwrap().execute_batch(
        "UPDATE pages SET title='Renamed by user' WHERE id='q';
         CREATE TRIGGER reject_commit BEFORE UPDATE ON chat_messages BEGIN SELECT RAISE(ABORT, 'forced'); END;",
    )?;
    assert!(decide(&restored, &revised, &revised, "apply").is_err());
    let rollback = restored.load_workspace()?;
    assert_eq!(rollback.spaces[0].folders.len(), 3);
    assert!(rollback
        .pages
        .iter()
        .find(|p| p.id == "p")
        .unwrap()
        .folder_id
        .is_none());
    assert_eq!(
        restored.chat_messages("thread")?[1].stage,
        Some(revised.clone())
    );
    restored
        .conn
        .lock()
        .unwrap()
        .execute_batch("DROP TRIGGER reject_commit")?;
    let mut final_review = revised.clone();
    final_review["pages"][0]["path"] = json!(["Photos"]);
    for _ in 0..2 {
        assert_eq!(
            decide(&restored, &revised, &final_review, "apply")?,
            "applied"
        );
    }
    let snap = restored.load_workspace()?;
    assert_eq!(snap.spaces[0].folders.len(), 4);
    assert_eq!(snap.spaces[0].folders[3].parent_id.as_deref(), Some("peer"));
    assert_eq!(snap.spaces[0].folders[3].name, "Photos");
    assert_eq!(
        snap.pages.iter().find(|p| p.id == "q").unwrap().title,
        "Renamed by user"
    );
    Ok(())
}

#[test]
fn changed_destination_sibling_collision_and_wrong_depth_remain_recoverable() -> StorageResult<()> {
    let root = tempdir()?;
    let db = setup(root.path())?;
    let mut revised = plan();
    revised["pages"][0]["existingFolder"] = json!([{"id":"peer","name":"Filed"}]);
    revised["pages"][0]["path"] = json!([]);
    let mut deep = revised.clone();
    deep["pages"][0]["existingFolder"] = Value::Array(
        (0..64)
            .map(|i| json!({"id":i.to_string(),"name":"F"}))
            .collect(),
    );
    deep["pages"][0]["path"] = json!(["Over"]);
    assert!(!super::super::organization::valid(&deep));
    assert_eq!(decide(&db, &plan(), &revised, "save")?, "saved");
    db.conn.lock().unwrap().execute(
        "UPDATE spaces SET folders_json=json_set(folders_json,'$[2].id','peer2') WHERE id='s'",
        [],
    )?;
    assert_eq!(decide(&db, &revised, &revised, "apply")?, "conflict");
    revised["pages"][0]["existingFolder"][0]["id"] = json!("peer2");
    let stored = db.chat_messages("thread")?[1].stage.take().unwrap();
    db.conn.lock().unwrap().execute(
        "UPDATE pages SET title=' Samples ',folder_id='peer2' WHERE id='r'",
        [],
    )?;
    assert_eq!(decide(&db, &stored, &revised, "apply")?, "conflict");
    db.conn
        .lock()
        .unwrap()
        .execute("UPDATE pages SET title='Other' WHERE id='r'", [])?;
    revised["pages"][1]["path"] = json!([]);
    assert_eq!(decide(&db, &stored, &revised, "apply")?, "applied");
    let result = db.load_workspace()?;
    assert_eq!(result.spaces[0].folders.len(), 3);
    assert!(result
        .pages
        .iter()
        .find(|p| p.id == "q")
        .unwrap()
        .folder_id
        .is_none());
    Ok(())
}
