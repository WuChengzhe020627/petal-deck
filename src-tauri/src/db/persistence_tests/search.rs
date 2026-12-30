use super::*;

#[test]
fn search_cards_matches_all_words_in_one_card_after_literal_hits() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut first = card("note", json!({"html": "<p>京都独立书店、预算测算</p>"}));
    first.title = "Sakura Porcelain Spec".into();
    let mut literal = first.clone();
    literal.id = "z-literal".into();
    literal.page_id = "q".into();
    literal.title = "Field notes".into();
    literal.data = json!({"html": "<p>Sakura Spec</p>"});
    db.seed_workspace(&[], &[], &[first.clone(), literal])?;

    assert_eq!(db.search_cards("Sakura Spec")?, ["z-literal", "note"]);
    assert_eq!(db.search_card_matches("Sakura Spec")?.1, 1);
    assert_eq!(db.search_card_matches("Spec")?.1, 2);
    assert_eq!(db.search_card_matches("京都 预算")?.1, 0);
    for query in [
        "京都 预算",
        "京 算",
        "Sakura\t预算  SPEC",
        "预算 独立书店",
        "SPEC 京",
    ] {
        assert_eq!(db.search_cards(query)?, ["note"], "{query}");
    }
    for query in [
        "京都 notes",
        "Sakura OR Spec",
        "Spec \"京都\"",
        "Sakura* Spec",
        "Spec .",
        "京都 京都",
    ] {
        assert!(db.search_cards(query)?.is_empty(), "{query}");
    }
    first.data = json!({"html": "<p>京都 OR 预算</p>"});
    db.upsert_card(&first)?;
    assert_eq!(db.search_cards("京都 OR 预算")?, ["note"]);
    assert!(db.search_cards("Spec 书店")?.is_empty());
    db.reindex()?;
    assert_eq!(db.search_cards("SPEC 京")?, ["note"]);
    Ok(())
}

#[test]
fn search_cards_combines_file_names_and_extracted_text_without_crossing_cards() -> Test {
    let root = tempdir()?;
    let db = fixture(root.path());
    let mut media = card("media", json!({"items": []}));
    media.title = "Sakura".into();
    db.upsert_card(&media)?;
    db.store_asset(upload("京都的独立书店".as_bytes()))?;
    assert_eq!(db.search_cards("Sakura memo.md 书店")?, ["media"]);
    assert_eq!(db.search_cards("书店 京")?, ["media"]);
    assert!(db.search_cards("Sakura 预算")?.is_empty());
    Ok(())
}
