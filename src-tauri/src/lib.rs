mod db;

use db::{
    AppConfig, AssetRecord, CardLayoutPatch, CardRecord, DbState, PageRecord, SpaceRecord,
    StoreAssetInput, WorkspaceSnapshot,
};
use tauri::{Manager, State};

#[tauri::command]
fn load_workspace(state: State<'_, DbState>) -> Result<WorkspaceSnapshot, String> {
    state.load_workspace()
}

#[tauri::command]
fn seed_workspace(
    state: State<'_, DbState>,
    spaces: Vec<SpaceRecord>,
    pages: Vec<PageRecord>,
    cards: Vec<CardRecord>,
) -> Result<(), String> {
    state.seed_workspace(&spaces, &pages, &cards)
}

#[tauri::command]
fn upsert_space(state: State<'_, DbState>, space: SpaceRecord) -> Result<(), String> {
    state.upsert_space(&space)
}

#[tauri::command]
fn delete_space(state: State<'_, DbState>, space_id: String) -> Result<(), String> {
    state.delete_space(&space_id)
}

#[tauri::command]
fn upsert_page(state: State<'_, DbState>, page: PageRecord) -> Result<(), String> {
    state.upsert_page(&page)
}

#[tauri::command]
fn reorder_pages(
    state: State<'_, DbState>,
    space_id: String,
    ordered_page_ids: Vec<String>,
) -> Result<(), String> {
    state.reorder_pages(&space_id, &ordered_page_ids)
}

#[tauri::command]
fn delete_page(state: State<'_, DbState>, page_id: String) -> Result<(), String> {
    state.delete_page(&page_id)
}

#[tauri::command]
fn upsert_card(state: State<'_, DbState>, card: CardRecord) -> Result<(), String> {
    state.upsert_card(&card)
}

#[tauri::command]
fn update_cards_layout(
    state: State<'_, DbState>,
    patches: Vec<CardLayoutPatch>,
) -> Result<(), String> {
    state.update_cards_layout(&patches)
}

#[tauri::command]
fn delete_card(state: State<'_, DbState>, card_id: String) -> Result<(), String> {
    state.delete_card(&card_id)
}

#[tauri::command]
fn store_asset(state: State<'_, DbState>, input: StoreAssetInput) -> Result<AssetRecord, String> {
    state.store_asset(input)
}

#[tauri::command]
fn delete_asset(state: State<'_, DbState>, asset_id: String) -> Result<(), String> {
    state.delete_asset(&asset_id)
}

#[tauri::command]
fn save_config(state: State<'_, DbState>, config: AppConfig) -> Result<AppConfig, String> {
    state.save_config(&config)
}

#[tauri::command]
fn get_data_dir(state: State<'_, DbState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_state = DbState::initialize(data_dir)?;
            app.manage(db_state);

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                {
                    let _ = window.set_decorations(false);
                }
                let _ = window.show();
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            seed_workspace,
            upsert_space,
            delete_space,
            upsert_page,
            reorder_pages,
            delete_page,
            upsert_card,
            update_cards_layout,
            delete_card,
            store_asset,
            delete_asset,
            save_config,
            get_data_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PetalDeck");
}
