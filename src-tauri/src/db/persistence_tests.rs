use super::*;
use serde_json::json;
use std::{
    io::{Cursor, Write},
    path::Path,
};
use tempfile::tempdir;
use zip::{write::SimpleFileOptions, ZipWriter};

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
        bytes: bytes.to_vec(),
    }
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
fn pasted_paths_copy_local_files_and_only_open_vault_documents() -> Test {
    let root = tempdir()?;
    let db = fixture(&root.path().join("workspace"));
    db.upsert_card(&card("media", json!({"items":[]})))?;
    let attach = |path: &str| db.store_asset_path(path, "s".into(), "p".into(), "media".into());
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
                "media".into()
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
