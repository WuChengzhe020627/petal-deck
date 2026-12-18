mod db;
mod vault;
use tauri_plugin_opener::OpenerExt;

use db::{
    AppConfig, AssetRecord, CardLayoutPatch, CardRecord, DbState, PageRecord, SpaceRecord,
    StoreAssetInput, WorkspaceSnapshot,
};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};

#[tauri::command]
async fn load_workspace(app: tauri::AppHandle) -> Result<WorkspaceSnapshot, String> {
    run_db(app, DbState::load_workspace).await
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
async fn upsert_card(app: tauri::AppHandle, card: CardRecord) -> Result<(), String> {
    run_db(app, move |db| db.upsert_card(&card)).await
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
async fn store_asset(app: tauri::AppHandle, input: StoreAssetInput) -> Result<AssetRecord, String> {
    run_db(app, move |db| db.store_asset(input)).await
}

#[tauri::command]
async fn store_asset_path(
    app: tauri::AppHandle,
    path: String,
    space_id: String,
    page_id: String,
    card_id: String,
) -> Result<AssetRecord, String> {
    run_db(app, move |db| {
        db.store_asset_path(&path, space_id, page_id, card_id)
    })
    .await
}

#[tauri::command]
fn open_data_folder(app: tauri::AppHandle, state: State<'_, DbState>) -> Result<(), String> {
    app.opener()
        .open_path(state.data_dir.to_string_lossy(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn open_vault_file(
    app: tauri::AppHandle,
    state: State<'_, DbState>,
    asset_id: String,
) -> Result<(), String> {
    let path = state.openable_asset_path(&asset_id)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn search_cards(app: tauri::AppHandle, query: String) -> Result<Vec<String>, String> {
    run_db(app, move |db| db.search_cards(&query)).await
}

// Parsing documents and copying a vault can be slow. Keep them off the UI thread.
async fn run_db<R: Send + 'static>(
    app: tauri::AppHandle,
    operation: impl FnOnce(&DbState) -> Result<R, String> + Send + 'static,
) -> Result<R, String> {
    tauri::async_runtime::spawn_blocking(move || operation(&app.state::<DbState>()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn reindex(app: tauri::AppHandle) -> Result<(), String> {
    run_db(app, DbState::reindex).await
}

#[tauri::command]
async fn export_vault(app: tauri::AppHandle, include_key: bool) -> Result<String, String> {
    run_db(app, move |db| db.export_vault(include_key)).await
}

#[tauri::command]
async fn list_backups(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    run_db(app, DbState::list_backups).await
}

#[tauri::command]
async fn import_vault(app: tauri::AppHandle, path: String) -> Result<(), String> {
    run_db(app, move |db| db.import_vault(&path)).await
}

#[tauri::command]
async fn import_vault_bytes(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected a ZIP file".into());
    };
    let bytes = bytes.clone();
    run_db(app, move |db| db.import_vault_bytes(&bytes)).await
}

#[tauri::command]
fn save_config(state: State<'_, DbState>, config: AppConfig) -> Result<AppConfig, String> {
    let _guard = state
        .conn
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    state.save_config(&config)
}

#[tauri::command]
fn get_data_dir(state: State<'_, DbState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

#[tauri::command]
fn hide_to_tray(window: tauri::WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn reveal_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_state = DbState::initialize(data_dir)?;
            app.manage(db_state);

            let open_item = MenuItemBuilder::with_id("open", "Open PetalDeck").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit PetalDeck").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&open_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .tooltip("PetalDeck")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => reveal_main_window(app),
                    "quit" => {
                        let _ = app.emit("petal:quit-requested", ());
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        reveal_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                {
                    let _ = window.set_decorations(false);
                }
                let _ = window.show();
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                api.prevent_close();
                let behavior = window
                    .try_state::<DbState>()
                    .and_then(|s| s.load_config().ok())
                    .map(|c| c.close_behavior)
                    .unwrap_or_else(|| "ask".to_string());

                match behavior.as_str() {
                    "quit" => {
                        let _ = window.emit("petal:quit-requested", ());
                    }
                    "minimize" => {
                        let _ = window.hide();
                    }
                    _ => {
                        let _ = window.emit("petal:close-requested", ());
                    }
                }
            }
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
            store_asset_path,
            open_data_folder,
            open_vault_file,
            search_cards,
            reindex,
            export_vault,
            import_vault,
            import_vault_bytes,
            list_backups,
            save_config,
            get_data_dir,
            hide_to_tray,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PetalDeck")
        .run(|app_handle, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::ExitRequested {
                code: None,
                ref api,
                ..
            } = event
            {
                // Cmd+Q and Dock Quit must drain pending edits just like tray Quit.
                api.prevent_exit();
                let _ = app_handle.emit("petal:quit-requested", ());
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = event
            {
                reveal_main_window(app_handle);
            }
            let _ = (&app_handle, &event);
        });
}
