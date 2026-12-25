use super::{fixture, message, note, question, session, DbState, StorageResult};
use serde_json::{json, Value};
use tempfile::tempdir;

fn id(n: usize) -> String {
    format!("00000000-0000-4000-8000-{n:012}")
}

fn draft(fresh: bool) -> Value {
    let target = if fresh {
        json!({"id":id(1),"name":"Photography","fresh":true,"createdAt":7})
    } else {
        json!({"id":"s","name":"Research","fresh":false,"createdAt":1})
    };
    json!({"kind":"workspace","target":target,"model":"test/assistant","status":"pending",
        "pages":[
            {"id":id(2),"title":"Intro","path":["Basics","Light"],"brief":"Beginner","count":1},
            {"id":id(3),"title":"Details","path":["Basics","Light"],"brief":"Examples","count":1}
        ],
        "attempts":0,"spentMicros":0,"unpriced":false,"limitMicros":100_000})
}

fn generated(plan: &Value) -> Value {
    let mut next = plan.clone();
    let index = if plan["pages"][0].get("cards").is_some() {
        1
    } else {
        0
    };
    let mut card = note(&id(index + 4), 0);
    card["pageId"] = next["pages"][index]["id"].clone();
    card["createdAt"] = json!(index + 10);
    card["updatedAt"] = json!(index + 10);
    card["data"]["html"] = json!("<p><strong>PetalLens</strong> reference</p>");
    next["pages"][index]["cards"] = json!([card]);
    next["attempts"] = json!(index + 1);
    next["spentMicros"] = json!(10 * (index + 1));
    next.as_object_mut().unwrap().remove("reservedMicros");
    next
}

fn checkpoint(db: &DbState, old: &Value, next: &Value) -> StorageResult<()> {
    assert_eq!(
        db.revise_workspace_plan("a", old.clone(), next.clone())?,
        "saved"
    );
    Ok(())
}

fn ready(db: &DbState, initial: Value) -> StorageResult<Value> {
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(initial.clone())),
        true,
    )?;
    let first = generated(&initial);
    checkpoint(db, &initial, &first)?;
    let done = generated(&first);
    checkpoint(db, &first, &done)?;
    Ok(done)
}

#[test]
fn a_partial_plan_can_drop_only_unfinished_pages_and_keep_legacy_names() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    let mut plan = draft(false);
    let long = "Very long legacy name ".repeat(6);
    db.conn
        .lock()
        .unwrap()
        .execute("UPDATE spaces SET name=?1 WHERE id='s'", [&long])?;
    plan["target"]["name"] = json!(long);
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(plan.clone())),
        true,
    )?;
    let first = generated(&plan);
    checkpoint(&db, &plan, &first)?;
    for index in [0, 1] {
        let mut changed = first.clone();
        if index == 0 {
            changed["pages"].as_array_mut().unwrap().remove(0);
        } else {
            changed["pages"][1]["id"] = json!(id(99));
        }
        assert_eq!(
            db.revise_workspace_plan("a", first.clone(), changed)?,
            "conflict"
        );
    }
    let mut partial = first.clone();
    partial["pages"].as_array_mut().unwrap().pop();
    checkpoint(&db, &first, &partial)?;
    assert_eq!(db.resolve_workspace_plan("a", partial, true)?, "applied");
    let snap = db.load_workspace()?;
    assert_eq!(snap.pages.len(), 2);
    assert_eq!(snap.cards.len(), 1);
    assert_eq!(snap.spaces[0].name, long);
    Ok(())
}

#[test]
fn checkpoints_survive_backup_and_apply_exactly_once() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    let initial = draft(true);
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(initial.clone())),
        true,
    )?;
    assert_eq!(
        db.resolve_stage("a", initial.clone(), false, 0)?,
        "conflict"
    );
    let mut reserved = initial.clone();
    reserved["attempts"] = json!(1);
    reserved["reservedMicros"] = json!(20);
    checkpoint(&db, &initial, &reserved)?;
    assert_eq!(
        db.resolve_workspace_plan("a", reserved.clone(), true)?,
        "conflict"
    );
    let first = generated(&reserved);
    checkpoint(&db, &reserved, &first)?;
    let archive = db.export_vault(false)?;
    let bytes = std::fs::read(root.path().join("backups").join(archive))?;
    let restore = tempdir()?;
    let db = DbState::initialize(restore.path().to_owned())?;
    db.import_vault_bytes(&bytes)?;
    db.save_config(&crate::db::AppConfig {
        embedding_model: "model".into(),
        semantic_search: true,
        ..Default::default()
    })?;
    assert_eq!(db.chat_messages("thread")?[1].stage.as_ref(), Some(&first));
    let done = generated(&first);
    assert_eq!(
        db.revise_workspace_plan("a", reserved, done.clone())?,
        "conflict"
    );
    assert_eq!(
        db.resolve_workspace_plan("a", first.clone(), true)?,
        "conflict"
    );
    checkpoint(&db, &first, &done)?;
    assert!(db.search_cards("PetalLens")?.is_empty());
    assert_eq!(db.load_workspace()?.spaces.len(), 1);
    let mut forged = done.clone();
    forged["pages"][1]["title"] = json!("Other");
    assert_eq!(db.resolve_workspace_plan("a", forged, true)?, "conflict");
    db.conn.lock().unwrap().execute_batch(
        "CREATE TRIGGER fail_commit BEFORE UPDATE ON chat_messages
         BEGIN SELECT RAISE(ABORT, 'forced'); END;",
    )?;
    assert!(db.resolve_workspace_plan("a", done.clone(), true).is_err());
    let snap = db.load_workspace()?;
    assert_eq!(
        (snap.spaces.len(), snap.pages.len(), snap.cards.len()),
        (1, 1, 0)
    );
    assert!(db.search_cards("PetalLens")?.is_empty());
    assert!(db.pending_chunks(None, "model")?.is_empty());
    db.conn
        .lock()
        .unwrap()
        .execute_batch("DROP TRIGGER fail_commit")?;
    for apply in [true, true, false] {
        assert_eq!(
            db.resolve_workspace_plan("a", done.clone(), apply)?,
            "applied"
        );
    }
    let snap = db.load_workspace()?;
    assert_eq!(
        (snap.spaces.len(), snap.pages.len(), snap.cards.len()),
        (2, 3, 2)
    );
    let added = &snap.spaces[1];
    assert_eq!(added.id, id(1));
    assert_eq!(added.folders.len(), 2);
    assert_eq!(
        added.folders[1].parent_id.as_ref(),
        Some(&added.folders[0].id)
    );
    let folder_id = format!("{}-f1", id(2));
    for page in snap.pages.iter().filter(|p| p.space_id == added.id) {
        assert_eq!(page.folder_id.as_ref(), Some(&folder_id));
        assert_eq!(page.created_at, 10 + page.order_index);
    }
    assert_eq!(db.search_cards("PetalLens")?.len(), 2);
    assert_eq!(db.pending_chunks(None, "model")?.len(), 2);
    assert_eq!(
        db.chat_messages("thread")?[1].stage.as_ref().unwrap()["status"],
        "applied"
    );
    Ok(())
}

#[test]
fn existing_space_keeps_intervening_edits_and_rejects_name_or_id_collisions() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    let done = ready(&db, draft(false))?;
    let decide = || db.resolve_workspace_plan("a", done.clone(), true);
    db.conn.lock().unwrap().execute_batch(
        r#"UPDATE spaces SET name='Other', folders_json='[{"id":"f","name":" Basics "}]' WHERE id='s';"#)?;
    assert_eq!(decide()?, "conflict");
    db.conn
        .lock()
        .unwrap()
        .execute_batch("UPDATE spaces SET name='Research'")?;
    assert_eq!(decide()?, "conflict");
    db.conn.lock().unwrap().execute_batch(
        r#"UPDATE spaces SET folders_json='[{"id":"f","name":"Existing","extension":{"extra":1}}]', accent='berry';
           UPDATE pages SET folder_id='f', order_index=8;"#,
    )?;
    // A collision in the last card rolls back the previous page and index.
    let retained = note(&id(5), 0);
    db.upsert_card(&serde_json::from_value(retained)?)?;
    assert_eq!(decide()?, "conflict");
    assert_eq!(db.load_workspace()?.pages.len(), 1);
    assert!(db.search_cards("PetalLens")?.is_empty());
    assert_eq!(db.search_cards("Source")?, [id(5)]);
    db.delete_card(&id(5))?;
    db.upsert_card(&serde_json::from_value(note("retained", 0))?)?;
    assert_eq!(decide()?, "applied");
    let snap = db.load_workspace()?;
    assert_eq!(snap.spaces.len(), 1);
    assert_eq!(snap.spaces[0].accent, "berry");
    assert_eq!(snap.spaces[0].folders.len(), 3);
    assert_eq!(snap.spaces[0].folders[0].name, "Existing");
    let folders: String = db.conn.lock().unwrap().query_row(
        "SELECT folders_json FROM spaces WHERE id='s'",
        [],
        |row| row.get(0),
    )?;
    assert_eq!(
        serde_json::from_str::<Value>(&folders)?[0]["extension"]["extra"],
        1
    );
    assert_eq!(snap.pages[0].folder_id.as_deref(), Some("f"));
    assert_eq!(snap.pages[1].order_index, 9);
    assert_eq!(db.search_cards("Source")?, ["retained"]);
    Ok(())
}

#[test]
fn spending_reservations_gate_attempts_but_keep_overruns_and_allow_renaming() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    let mut initial = draft(true);
    initial["target"]["name"] = json!("Research");
    initial["limitMicros"] = json!(100);
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(initial.clone())),
        true,
    )?;
    let mut reservation = initial.clone();
    reservation["attempts"] = json!(1);
    reservation["reservedMicros"] = json!(101);
    assert_eq!(
        db.revise_workspace_plan("a", initial.clone(), reservation.clone())?,
        "conflict"
    );
    reservation["reservedMicros"] = json!(80);
    checkpoint(&db, &initial, &reservation)?;
    let mut first = generated(&reservation);
    first["spentMicros"] = json!(132);
    checkpoint(&db, &reservation, &first)?;
    let mut retry = first.clone();
    retry["attempts"] = json!(2);
    retry["reservedMicros"] = json!(50);
    assert_eq!(
        db.revise_workspace_plan("a", first.clone(), retry.clone())?,
        "conflict"
    );
    retry["limitMicros"] = json!(200);
    checkpoint(&db, &first, &retry)?;
    let mut done = generated(&retry);
    done["spentMicros"] = json!(175);
    checkpoint(&db, &retry, &done)?;
    assert_eq!(
        db.resolve_workspace_plan("a", done.clone(), true)?,
        "conflict"
    );
    let mut fixed = done.clone();
    fixed["target"]["name"] = json!("New research");
    checkpoint(&db, &done, &fixed)?;
    assert_eq!(db.resolve_workspace_plan("a", fixed, true)?, "applied");
    assert_eq!(db.load_workspace()?.spaces.len(), 2);
    Ok(())
}

#[test]
fn generation_cannot_change_target_replace_checkpoint_or_restore_a_decision() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    db.save_config(&crate::db::AppConfig {
        openrouter_api_key: "test-only-secret".into(),
        ..Default::default()
    })?;
    let initial = draft(false);
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(initial.clone())),
        true,
    )?;
    let first = generated(&initial);
    checkpoint(&db, &initial, &first)?;
    for (pointer, value) in [
        ("/status", json!("discarded")),
        ("/model", json!("other/assistant")),
        ("/target/id", json!("other")),
        ("/target/name", json!("Renamed")),
        ("/target/createdAt", json!(2)),
        ("/attempts", json!(0)),
        ("/spentMicros", json!(1)),
        ("/pages/1/brief", json!("test-only-secret")),
        ("/pages/0/cards/0/title", json!("Replacement")),
        ("/pages/0/cards/0/data/html", json!("<p>Ignored</p>")),
    ] {
        let mut bad = first.clone();
        *bad.pointer_mut(pointer).unwrap() = value;
        assert_eq!(
            db.revise_workspace_plan("a", first.clone(), bad)?,
            "conflict",
            "{pointer}"
        );
    }
    let done = generated(&first);
    checkpoint(&db, &first, &done)?;
    db.delete_space("s")?;
    assert_eq!(
        db.resolve_workspace_plan("a", done.clone(), true)?,
        "conflict"
    );
    db.conn.lock().unwrap().execute_batch(
        "INSERT INTO spaces(id,name,created_at,updated_at) VALUES('s','Research',3,3)",
    )?;
    assert_eq!(
        db.resolve_workspace_plan("a", done.clone(), true)?,
        "conflict"
    );
    for apply in [false, false, true] {
        assert_eq!(
            db.resolve_workspace_plan("a", done.clone(), apply)?,
            "discarded"
        );
    }
    assert_eq!(
        db.revise_workspace_plan("a", done.clone(), done)?,
        "conflict"
    );
    assert!(db.load_workspace()?.pages.is_empty());
    Ok(())
}

#[test]
fn untrusted_workspace_plans_cannot_bypass_card_validation() -> StorageResult<()> {
    let root = tempdir()?;
    let db = fixture(root.path())?;
    let initial = draft(true);
    let first = generated(&initial);
    let mut bad = draft(false);
    bad["target"]["id"] = json!("unrelated");
    assert!(db
        .append_turn(session(), question("q"), message("a", Some(bad)), true)
        .is_err());
    assert!(db
        .append_turn(
            session(),
            question("q"),
            message("a", Some(first.clone())),
            true
        )
        .is_err());
    db.append_turn(
        session(),
        question("q"),
        message("a", Some(initial.clone())),
        true,
    )?;
    let reject = |value: Value| -> StorageResult<()> {
        assert_eq!(
            db.revise_workspace_plan("a", initial.clone(), value)?,
            "conflict"
        );
        Ok(())
    };
    for (pointer, value) in [
        ("/pages/0/title", json!("  ")),
        ("/pages/0/path", json!(["One/Two"])),
        ("/pages/0/count", json!(7)),
        ("/pages/1/id", json!(id(2))),
        ("/pages/1/title", json!("Intro")),
        ("/pages/0/cards/0/pageId", json!(id(3))),
        (
            "/pages/0/cards/0/data/html",
            json!("<img src=\"https://invalid\">"),
        ),
        (
            "/pages/0/cards/0/data",
            json!({"html":"<p>A</p>","extra":true}),
        ),
        ("/pages/0/cards/0/x", json!(11)),
    ] {
        let mut invalid = first.clone();
        *invalid.pointer_mut(pointer).unwrap() = value;
        reject(invalid)?;
    }
    let mut media = first.clone();
    media["pages"][0]["cards"][0]["type"] = json!("media");
    media["pages"][0]["cards"][0]["data"] = json!({"items":[{"id":"item","assetId":"asset","name":"test","mimeType":"text/plain","sizeBytes":1}]});
    reject(media)?;
    let mut bookmark = first.clone();
    bookmark["pages"][0]["cards"][0]["type"] = json!("bookmark");
    bookmark["pages"][0]["cards"][0]["data"] =
        json!({"url":"file:///private.txt","title":"Local","note":""});
    reject(bookmark)?;
    let mut overlap = first.clone();
    overlap["pages"][0]["count"] = json!(2);
    let mut other = overlap["pages"][0]["cards"][0].clone();
    other["id"] = json!(id(8));
    overlap["pages"][0]["cards"]
        .as_array_mut()
        .unwrap()
        .push(other);
    reject(overlap)?;
    let mut mixed = first;
    mixed["changes"] = json!([{"before":null,"after":note("mixed",0)}]);
    mixed["pageId"] = json!("p");
    mixed["spaceId"] = json!("s");
    db.conn.lock().unwrap().execute(
        "UPDATE chat_messages SET staging_payload_json=?1 WHERE id='a'",
        [mixed.to_string()],
    )?;
    assert!(db.chat_messages("thread")?[1].stage.is_none());
    assert_eq!(db.resolve_stage("a", mixed.clone(), true, 0)?, "conflict");
    assert_eq!(db.resolve_workspace_plan("a", mixed, true)?, "conflict");
    Ok(())
}
