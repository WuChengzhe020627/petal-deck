use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

static INSTALLING: AtomicBool = AtomicBool::new(false);

async fn available(app: &AppHandle) -> Result<Option<Update>, String> {
    // Only signed distributions opt in. Never accept a key or endpoint from
    // the webview, a restored vault, or the running process environment.
    let Some(key) = option_env!("TAURI_SIGNING_PUBLIC_KEY")
        .map(str::trim)
        .filter(|key| !key.is_empty())
    else {
        return Ok(None);
    };
    app.updater_builder()
        .pubkey(key)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Updater unavailable")?
        .check()
        .await
        .map_err(|_| "Update check failed".into())
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<bool, String> {
    Ok(available(&app).await?.is_some())
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if INSTALLING.swap(true, Ordering::AcqRel) {
        return Err("Update already in progress".into());
    }
    let result = async {
        let mut update = available(&app).await?.ok_or("No update available")?;
        update.timeout = Some(Duration::from_secs(300));
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|_| "Update failed")?;
        // Windows exits into the installer, which handles relaunch. macOS
        // returns after replacing the application bundle.
        app.restart()
    }
    .await;
    INSTALLING.store(false, Ordering::Release);
    result
}
