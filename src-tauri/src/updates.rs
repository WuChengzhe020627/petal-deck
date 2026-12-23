use serde::Serialize;
use std::{
    mem,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{async_runtime, ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

// The payload, manifest and verifier stay together in Rust. A request ID
// correlates a particular button click with a single verified download.
struct Package {
    update: Update,
    bytes: Vec<u8>,
}

#[derive(Default)]
pub struct Updates(Mutex<Session<Arc<Package>>>);

#[derive(Default)]
enum Session<T> {
    #[default]
    Idle,
    Downloading {
        id: String,
        abort: Box<dyn FnOnce() + Send>,
    },
    Ready {
        id: String,
        package: T,
    },
    Installing,
}

impl<T> Session<T> {
    fn cancel(&mut self, request: &str) {
        if matches!(self, Self::Downloading { id, .. } if id == request) {
            if let Self::Downloading { abort, .. } = mem::take(self) {
                abort();
            }
        }
    }

    // Cancellation can race the final signature check. Never publish a stale
    // completion or replace a newer request's status.
    fn finish(&mut self, request: String, package: Option<T>) -> Result<bool, String> {
        if !matches!(self, Self::Downloading { id, .. } if id == &request) {
            return Ok(false);
        }
        if let Some(package) = package {
            *self = Self::Ready {
                id: request,
                package,
            };
            Ok(true)
        } else {
            *self = Self::Idle;
            Err("Update download failed".into())
        }
    }

    fn take_verified(&mut self, request: &str) -> Result<T, String> {
        if matches!(self, Self::Ready { id, .. } if id == request) {
            if let Self::Ready { package, .. } = mem::replace(self, Self::Installing) {
                return Ok(package);
            }
        }
        Err("No verified update for this request".into())
    }
}

impl Updates {
    // A reloaded webview has no progress channel or matching restart action.
    pub fn reset(&self) {
        if let Ok(mut session) = self.0.lock() {
            if !matches!(*session, Session::Installing) {
                if let Session::Downloading { abort, .. } = mem::take(&mut *session) {
                    abort();
                }
            }
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
    Downloading { downloaded: u64, total: Option<u64> },
    Verifying,
}

#[derive(Default)]
struct Meter {
    downloaded: u64,
    last: Option<Instant>,
}

impl Meter {
    // Count every chunk, but do not flood the webview on fast connections.
    fn add(&mut self, bytes: usize, total: Option<u64>, now: Instant) -> Option<Progress> {
        self.downloaded += bytes as u64;
        let total = total.filter(|&n| n > 0);
        if total != Some(self.downloaded)
            && self
                .last
                .is_some_and(|t| now.duration_since(t) < Duration::from_millis(80))
        {
            return None;
        }
        self.last = Some(now);
        Some(Progress::Downloading {
            downloaded: self.downloaded,
            total,
        })
    }
}

async fn available(app: &AppHandle) -> Result<Option<Update>, String> {
    // Only signed distributions opt in. Never accept a key or endpoint from
    // the webview, a restored vault, or the running process environment.
    let Some(key) = option_env!("TAURI_SIGNING_PUBLIC_KEY")
        .map(str::trim)
        .filter(|key| !key.is_empty())
    else {
        return Ok(None);
    };
    let update = app
        .updater_builder()
        .pubkey(key)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Updater unavailable")?
        .check()
        .await
        .map_err(|_| "Update check failed")?;
    Ok(update.filter(|u| u.download_url.scheme() == "https"))
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<bool, String> {
    Ok(available(&app).await?.is_some())
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    state: State<'_, Updates>,
    request: String,
    progress: Channel<Progress>,
) -> Result<bool, String> {
    let task = {
        let mut session = state.0.lock().map_err(|_| "Updater unavailable")?;
        if !matches!(*session, Session::Idle) {
            return Err("Update already in progress".into());
        }
        let task = async_runtime::spawn(async move {
            // Enable Cancel as soon as this task is registered, even while the
            // manifest request is waiting for a response.
            progress
                .send(Progress::Downloading {
                    downloaded: 0,
                    total: None,
                })
                .ok()?;
            let mut update = available(&app).await.ok()??;
            update.timeout = Some(Duration::from_secs(300));
            let mut meter = Meter::default();
            // The finish callback runs *before* verification. Only the
            // successful result of download() may enable Restart.
            let bytes = update
                .download(
                    |n, total| {
                        if let Some(message) = meter.add(n, total, Instant::now()) {
                            let _ = progress.send(message);
                        }
                    },
                    || {
                        let _ = progress.send(Progress::Verifying);
                    },
                )
                .await
                .ok()?;
            Some(Arc::new(Package { update, bytes }))
        });
        let handle = task.inner().abort_handle();
        *session = Session::Downloading {
            id: request.clone(),
            abort: Box::new(move || handle.abort()),
        };
        task
    };
    let package = task.await.ok().flatten();
    state
        .0
        .lock()
        .map_err(|_| "Updater unavailable")?
        .finish(request, package)
}

#[tauri::command]
pub fn cancel_update(state: State<'_, Updates>, request: String) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "Updater unavailable")?
        .cancel(&request);
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, Updates>,
    request: String,
) -> Result<(), String> {
    let package = state
        .0
        .lock()
        .map_err(|_| "Updater unavailable")?
        .take_verified(&request)?;
    // install() verifies these exact bytes again. On Windows the installer
    // owns relaunch. macOS returns after replacing the application bundle.
    let payload = package.clone();
    let _ = async_runtime::spawn_blocking(move || {
        if payload.update.install(&payload.bytes).is_ok() {
            app.restart();
        }
    })
    .await;
    *state.0.lock().map_err(|_| "Updater unavailable")? = Session::Ready {
        id: request,
        package,
    };
    Err("Update installation failed".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn only_the_active_verified_package_can_install_once() {
        let (tx, rx) = mpsc::channel();
        let mut session = Session::Downloading {
            id: "old".into(),
            abort: Box::new(move || tx.send(()).unwrap()),
        };
        assert!(session.take_verified("old").is_err());
        session.cancel("stale");
        assert!(rx.try_recv().is_err());
        session.cancel("old");
        rx.try_recv().unwrap();
        assert!(matches!(session, Session::Idle));
        session = Session::Downloading {
            id: "new".into(),
            abort: Box::new(|| {}),
        };
        assert!(!session.finish("old".into(), Some("old package")).unwrap());
        assert!(session.finish("new".into(), Some("verified")).unwrap());
        assert!(session.take_verified("old").is_err());
        assert_eq!(session.take_verified("new").unwrap(), "verified");
        assert!(session.take_verified("new").is_err());
    }

    #[test]
    fn failed_download_or_verification_never_unlocks_installation() {
        let mut session = Session::<()>::Downloading {
            id: "req".into(),
            abort: Box::new(|| {}),
        };
        assert!(session.finish("req".into(), None).is_err());
        assert!(matches!(session, Session::Idle));
        assert!(session.take_verified("req").is_err());
    }

    #[test]
    fn progress_counts_skipped_chunks_and_handles_unknown_sizes() {
        let start = Instant::now();
        let mut meter = Meter::default();
        assert!(matches!(
            meter.add(5, None, start),
            Some(Progress::Downloading {
                downloaded: 5,
                total: None
            })
        ));
        assert!(meter.add(20, Some(50), start).is_none());
        assert!(matches!(
            meter.add(25, Some(50), start),
            Some(Progress::Downloading {
                downloaded: 50,
                total: Some(50)
            })
        ));
    }
}
