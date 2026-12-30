mod db;
mod lumen;
#[cfg(target_os = "macos")]
mod macos;
mod updates;
mod vault;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri_plugin_opener::OpenerExt;

use db::{
    AppConfig, AssetRecord, CardLayoutPatch, CardRecord, DbState, PageRecord, SpaceRecord,
    StoreAssetInput, WorkspaceSnapshot,
};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::PageLoadEvent,
    Emitter, Listener, Manager, State, WindowEvent,
};

#[tauri::command]
async fn load_workspace(app: tauri::AppHandle) -> Result<WorkspaceSnapshot, String> {
    run_db(app, DbState::load_workspace).await
}

#[tauri::command]
async fn seed_workspace(
    app: tauri::AppHandle,
    spaces: Vec<SpaceRecord>,
    pages: Vec<PageRecord>,
    cards: Vec<CardRecord>,
) -> Result<(), String> {
    run_db(app, move |db| db.seed_workspace(&spaces, &pages, &cards)).await
}

#[tauri::command]
async fn upsert_space(app: tauri::AppHandle, space: SpaceRecord) -> Result<(), String> {
    run_db(app, move |db| db.upsert_space(&space)).await
}

#[tauri::command]
async fn delete_space(app: tauri::AppHandle, space_id: String) -> Result<(), String> {
    run_db(app, move |db| db.delete_space(&space_id)).await
}

#[tauri::command]
async fn upsert_page(app: tauri::AppHandle, page: PageRecord) -> Result<(), String> {
    run_db(app, move |db| db.upsert_page(&page)).await
}

#[tauri::command]
async fn organize_pages(
    app: tauri::AppHandle,
    space_id: String,
    folders: Vec<db::FolderRecord>,
    placements: Vec<db::PagePlacement>,
) -> Result<(), String> {
    run_db(app, move |db| {
        db.organize_pages(&space_id, &folders, &placements)
    })
    .await
}

#[tauri::command]
async fn delete_page(app: tauri::AppHandle, page_id: String) -> Result<(), String> {
    run_db(app, move |db| db.delete_page(&page_id)).await
}

#[tauri::command]
async fn upsert_card(app: tauri::AppHandle, card: CardRecord) -> Result<(), String> {
    run_db(app, move |db| db.upsert_card(&card)).await
}

#[tauri::command]
async fn update_cards_layout(
    app: tauri::AppHandle,
    patches: Vec<CardLayoutPatch>,
) -> Result<(), String> {
    run_db(app, move |db| db.update_cards_layout(&patches)).await
}

#[tauri::command]
async fn delete_card(app: tauri::AppHandle, card_id: String) -> Result<(), String> {
    run_db(app, move |db| db.delete_card(&card_id)).await
}

// Only the short UTF-8 metadata envelope is encoded for an ASCII HTTP header.
// The file itself never passes through JSON or a data URL.
fn upload_input(metadata: &[u8], body: &tauri::ipc::InvokeBody) -> Result<StoreAssetInput, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = body else {
        return Err("Expected binary file data".into());
    };
    let header = BASE64
        .decode(metadata)
        .map_err(|_| "Invalid file metadata")?;
    let mut input: StoreAssetInput =
        serde_json::from_slice(&header).map_err(|_| "Invalid file metadata")?;
    input.bytes = bytes.clone();
    Ok(input)
}

#[tauri::command]
async fn store_asset(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<AssetRecord, String> {
    let metadata = request
        .headers()
        .get("x-petal-asset")
        .ok_or("Missing file metadata")?;
    let input = upload_input(metadata.as_bytes(), request.body())?;
    run_db(app, move |db| db.store_asset(input)).await
}

#[tauri::command]
async fn store_asset_path(
    app: tauri::AppHandle,
    path: String,
    space_id: String,
    page_id: String,
    card_id: String,
    before_item_id: Option<String>,
) -> Result<AssetRecord, String> {
    run_db(app, move |db| {
        db.store_asset_path(&path, space_id, page_id, card_id, before_item_id)
    })
    .await
}

#[tauri::command]
async fn open_data_folder(app: tauri::AppHandle, state: State<'_, DbState>) -> Result<(), String> {
    app.opener()
        .open_path(state.data_dir.to_string_lossy(), None::<&str>)
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn open_vault_file(
    app: tauri::AppHandle,
    asset_id: String,
) -> Result<Option<db::documents::Stamp>, String> {
    let ((path, program), stamp) = run_db(app.clone(), move |db| {
        let path = db.openable_asset_path(&asset_id)?;
        Ok((
            DbState::asset_opener(&path)?,
            db::documents::stamp(&path).ok(),
        ))
    })
    .await?;
    app.opener()
        .open_path(path, program)
        .map_err(|err| err.to_string())?;
    Ok(stamp)
}

#[tauri::command]
async fn document_stamps(
    app: tauri::AppHandle,
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, db::documents::Stamp>, String> {
    run_db(app, move |db| Ok(db.document_stamps(ids))).await
}

#[tauri::command]
async fn refresh_document(
    app: tauri::AppHandle,
    asset_id: String,
    expected: db::documents::Stamp,
) -> Result<bool, String> {
    run_db(app, move |db| db.refresh_document(&asset_id, &expected)).await
}

#[tauri::command]
async fn load_asset_text(
    app: tauri::AppHandle,
    asset_id: String,
) -> Result<tauri::ipc::Response, String> {
    let text = run_db(app, move |db| db.asset_text(&asset_id)).await?;
    Ok(tauri::ipc::Response::new(text.into_bytes()))
}

#[derive(serde::Serialize)]
#[serde(untagged)]
enum CardMatches {
    Ids(Vec<String>),
    Ranked {
        ids: Vec<String>,
        #[serde(rename = "exactCount")]
        exact_count: usize,
    },
}

#[tauri::command]
async fn search_cards(
    app: tauri::AppHandle,
    query: String,
    include_exact_count: Option<bool>,
) -> Result<CardMatches, String> {
    run_db(app, move |db| {
        if include_exact_count.unwrap_or(false) {
            let (ids, exact_count) = db.search_card_matches(&query)?;
            Ok(CardMatches::Ranked { ids, exact_count })
        } else {
            db.search_cards(&query).map(CardMatches::Ids)
        }
    })
    .await
}

// Even small writes can wait behind an index rebuild or a vault operation.
// Resolve only after the worker finishes so the frontend SaveQueue stays ordered.
async fn run_db<R: Send + 'static>(
    app: tauri::AppHandle,
    operation: impl FnOnce(&DbState) -> Result<R, String> + Send + 'static,
) -> Result<R, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<DbState>();
        db.ensure_ready()?;
        operation(&db)
    })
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
async fn reveal_backup(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let path = run_db(app.clone(), move |db| db.backup_to_reveal(&name)).await?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}

// Only the selected path crosses IPC. Opening and replacing the vault still
// requires the separate confirmation in Settings. rfd presents on AppKit's
// main thread and uses the owning window for the Windows file dialog.
#[cfg(any(windows, target_os = "macos"))]
#[tauri::command]
async fn pick_vault(_window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picker = rfd::FileDialog::new().add_filter("ZIP", &["zip"]);
        #[cfg(windows)]
        let picker = picker.set_parent(&_window);
        picker
            .pick_file()
            .map(|path| {
                path.into_os_string()
                    .into_string()
                    .map_err(|_| "Invalid path".to_owned())
            })
            .transpose()
    })
    .await
    .map_err(|_| "Picker failed".to_owned())?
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
    if bytes.len() > 256 * 1024 * 1024 {
        return Err("Choose this ZIP by path".into());
    }
    let bytes = bytes.clone();
    run_db(app, move |db| db.import_vault_bytes(&bytes)).await
}

#[tauri::command]
async fn save_config(app: tauri::AppHandle, config: AppConfig) -> Result<AppConfig, String> {
    run_db(app, move |db| db.save_config(&config)).await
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

// Emitting a Tauri event succeeds even when the page has no listeners.
// Only delegate after loading the workspace and installing both listeners.
#[derive(Default)]
struct ExitGate(AtomicBool);

#[derive(Debug, PartialEq)]
enum CloseAction {
    Native,
    Ask,
    Hide,
    SaveAndQuit,
}

impl ExitGate {
    fn loading(&self) {
        self.0.store(false, Ordering::Release);
    }

    fn ready(&self) {
        self.0.store(true, Ordering::Release);
    }

    fn window_action(&self, preference: impl FnOnce() -> Option<String>) -> CloseAction {
        // ZIPs travel between platforms. Keep the Windows preference intact,
        // but the Mac close button always hides a loaded workspace.
        if cfg!(target_os = "macos") {
            self.action("minimize")
        } else {
            self.action(preference().as_deref().unwrap_or("ask"))
        }
    }

    fn action(&self, behavior: &str) -> CloseAction {
        if !self.0.load(Ordering::Acquire) {
            return CloseAction::Native;
        }
        match behavior {
            "quit" => CloseAction::SaveAndQuit,
            "minimize" => CloseAction::Hide,
            _ => CloseAction::Ask,
        }
    }
}

fn request_quit(app: &tauri::AppHandle) -> bool {
    if app.state::<ExitGate>().action("quit") == CloseAction::Native {
        return false;
    }
    if app.emit("petal:quit-requested", ()).is_err() {
        reveal_main_window(app);
    }
    true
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
        .manage(ExitGate::default())
        .manage(updates::Updates::default())
        .on_page_load(|webview, payload| {
            if webview.label() == "main" && matches!(payload.event(), PageLoadEvent::Started) {
                webview.state::<ExitGate>().loading();
                webview.state::<updates::Updates>().reset();
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            macos::install_quit_handler(app.handle())?;
            let handle = app.handle().clone();
            app.listen("petal:frontend-ready", move |_| {
                handle.state::<ExitGate>().ready();
            });
            // A quit request can come from the tray while the window is hidden.
            let handle = app.handle().clone();
            app.listen("petal:exit-blocked", move |_| reveal_main_window(&handle));
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_state = DbState::open(data_dir)?;
            let locale = db_state.load_config().map(|c| c.locale).unwrap_or_default();
            app.manage(db_state);

            let labels = tray_labels(&locale);
            let open_item = MenuItemBuilder::with_id("open", labels[0]).build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", labels[1]).build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&open_item, &quit_item])
                .build()?;
            app.listen("petal:locale", move |event| {
                if let Ok(locale) = serde_json::from_str::<String>(event.payload()) {
                    let labels = tray_labels(&locale);
                    let _ = open_item.set_text(labels[0]);
                    let _ = quit_item.set_text(labels[1]);
                }
            });

            let tray_builder = TrayIconBuilder::new()
                .tooltip("PetalDeck")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => reveal_main_window(app),
                    "quit" if !request_quit(app) => app.exit(0),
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

            #[cfg(target_os = "macos")]
            let tray_builder =
                tray_builder.icon_templated(tauri::include_image!("icons/menubar.png"));
            #[cfg(not(target_os = "macos"))]
            let tray_builder = match app.default_window_icon() {
                Some(icon) => tray_builder.icon(icon.clone()),
                None => tray_builder,
            };
            let _tray = tray_builder.build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                macos::observe_titlebar(&window)?;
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
                let action = window.state::<ExitGate>().window_action(|| {
                    window
                        .try_state::<DbState>()
                        .and_then(|s| s.load_config().ok())
                        .map(|c| c.close_behavior)
                });
                match action {
                    CloseAction::Native => {}
                    CloseAction::SaveAndQuit => {
                        api.prevent_close();
                        let _ = window.emit("petal:quit-requested", ());
                    }
                    CloseAction::Hide => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    CloseAction::Ask => {
                        api.prevent_close();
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
            organize_pages,
            delete_page,
            upsert_card,
            update_cards_layout,
            delete_card,
            store_asset,
            store_asset_path,
            load_asset_text,
            open_data_folder,
            open_vault_file,
            document_stamps,
            refresh_document,
            search_cards,
            lumen::chat_sessions,
            lumen::chat_messages,
            lumen::append_turn,
            lumen::rename_chat,
            lumen::delete_chat,
            lumen::resolve_stage,
            lumen::revise_workspace_plan,
            lumen::resolve_workspace_plan,
            lumen::decide_organization,
            lumen::page_groups,
            lumen::pending_chunks,
            lumen::store_embeddings,
            lumen::retrieve,
            lumen::page_overview,
            lumen::valid_chunks,
            lumen::asset_revision,
            lumen::extract_document,
            #[cfg(windows)]
            db::picker::pick_lumen_files,
            updates::check_update,
            updates::download_update,
            updates::cancel_update,
            updates::install_update,
            reindex,
            export_vault,
            reveal_backup,
            #[cfg(any(windows, target_os = "macos"))]
            pick_vault,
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

fn tray_labels(locale: &str) -> [&'static str; 2] {
    // The native tray must work before the webview loads, including a
    // failed launch. Never let an event supply arbitrary menu text.
    let labels: std::collections::HashMap<&str, [&str; 2]> =
        serde_json::from_str(include_str!("../../src/i18n/tray.json"))
            .expect("bundled tray labels");
    labels.get(locale).copied().unwrap_or(labels["en"])
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::InvokeBody;

    #[test]
    fn native_tray_uses_only_known_translations() {
        assert_ne!(tray_labels("zh-CN"), tray_labels("en"));
        assert_eq!(tray_labels("unknown"), tray_labels("en"));
    }

    #[test]
    fn window_close_honors_the_host_even_after_a_cross_platform_restore() {
        let gate = ExitGate::default();
        for preference in ["ask", "quit", "minimize"] {
            let load = || Some(preference.to_string());
            assert_eq!(gate.window_action(load), CloseAction::Native);
            gate.ready();
            let expected = if cfg!(target_os = "macos") {
                CloseAction::Hide
            } else {
                gate.action(preference)
            };
            assert_eq!(gate.window_action(load), expected);
            assert_eq!(gate.action("quit"), CloseAction::SaveAndQuit);
            gate.loading();
        }
    }

    #[test]
    fn failed_start_or_reload_never_traps_close_or_tray_quit() {
        let gate = ExitGate::default();
        for (preference, action) in [
            ("ask", CloseAction::Ask),
            ("quit", CloseAction::SaveAndQuit),
            ("minimize", CloseAction::Hide),
        ] {
            assert_eq!(gate.action(preference), CloseAction::Native);
            gate.ready();
            assert_eq!(gate.action(preference), action);
            gate.loading();
            assert_eq!(gate.action(preference), CloseAction::Native);
            assert_eq!(gate.action("quit"), CloseAction::Native);
        }
    }

    #[test]
    fn upload_accepts_raw_bytes_and_unicode_metadata_only() {
        let encoded = BASE64
            .encode(r#"{"spaceId":"s","pageId":"p","cardId":"c","originalName":"研究笔记.pdf"}"#);
        let body = InvokeBody::Raw(vec![0, 255, 128, 13, 10]);
        let input = upload_input(encoded.as_bytes(), &body).unwrap();
        assert_eq!(input.original_name, "研究笔记.pdf");
        assert!(input.before_item_id.is_none());
        assert_eq!(input.bytes, [0, 255, 128, 13, 10]);
        let anchored = BASE64.encode(
            r#"{"spaceId":"s","pageId":"p","cardId":"c","originalName":"新.pdf","beforeItemId":"file-3"}"#,
        );
        let inserted = upload_input(anchored.as_bytes(), &body).unwrap();
        assert_eq!(inserted.before_item_id.as_deref(), Some("file-3"));
        assert_eq!(inserted.bytes, input.bytes);
        assert!(upload_input(b"!", &body).is_err());
        assert!(
            upload_input(encoded.as_bytes(), &InvokeBody::Json(serde_json::json!({}))).is_err()
        );
    }
}
