mod db;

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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_state = DbState::initialize(data_dir)?;
            app.manage(db_state);

            let open_item =
                MenuItemBuilder::with_id("open", "Open PetalDeck").build(app)?;
            let quit_item =
                MenuItemBuilder::with_id("quit", "Quit PetalDeck").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&open_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .tooltip("PetalDeck")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => reveal_main_window(app),
                    "quit" => app.exit(0),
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
                    "quit" => window.app_handle().exit(0),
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
            delete_asset,
            save_config,
            get_data_dir,
            hide_to_tray,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PetalDeck")
        .run(|app_handle, event| {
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
