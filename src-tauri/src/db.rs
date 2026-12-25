pub(crate) mod chat;
pub(crate) mod extract;
mod index;
mod media;
mod navigation;
pub(crate) use navigation::{validate_navigation, FolderRecord, PagePlacement};
#[cfg(test)]
mod persistence_tests;
#[cfg(any(windows, test))]
pub(crate) mod picker;
pub(crate) mod rag;

pub(crate) use index::rebuild_index;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Mutex,
};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceRecord {
    #[serde(default)]
    pub folders: Vec<FolderRecord>,
    pub id: String,
    pub name: String,
    pub icon: String,
    pub accent: String,
    pub order_index: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRecord {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub icon: String,
    pub order_index: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardRecord {
    pub id: String,
    pub page_id: String,
    #[serde(rename = "type")]
    pub card_type: String,
    pub title: String,
    pub show_title: bool,
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    pub tint: String,
    pub data: Value,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardLayoutPatch {
    pub id: String,
    #[serde(default = "now_ms")]
    pub updated_at: i64,
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetRecord {
    pub id: String,
    pub space_id: String,
    pub page_id: String,
    pub card_id: String,
    pub original_name: String,
    pub mime_type: String,
    pub rel_path: String,
    pub abs_path: String,
    pub has_text: bool,
    pub size_bytes: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedChatModel {
    pub id: String,
    pub display_name: String,
    pub model_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub openrouter_api_key: String,
    #[serde(default = "default_llm_model")]
    pub llm_model: String,
    #[serde(default = "default_chat_models")]
    pub chat_models: Vec<SavedChatModel>,
    #[serde(default = "default_active_chat_model_id")]
    pub active_chat_model_id: String,
    #[serde(default = "default_embedding_model")]
    pub embedding_model: String,
    #[serde(default)]
    pub semantic_search: bool,
    #[serde(default)]
    pub embedding_model_names: BTreeMap<String, String>,
    #[serde(default = "default_locale")]
    pub locale: String,
    #[serde(default = "default_sidebar_width", deserialize_with = "sidebar_width")]
    pub sidebar_width: i32,
    #[serde(
        default = "default_ai_panel_width",
        deserialize_with = "ai_panel_width"
    )]
    pub ai_panel_width: i32,
    #[serde(default)]
    pub sidebar_collapsed: bool,
    #[serde(default = "default_true")]
    pub ai_panel_collapsed: bool,
    #[serde(default = "default_close_behavior")]
    pub close_behavior: String,
}

fn default_true() -> bool {
    true
}

fn default_llm_model() -> String {
    "google/gemini-2.5-flash".to_string()
}

fn default_chat_models() -> Vec<SavedChatModel> {
    vec![
        SavedChatModel {
            id: "preset-gemini-flash".to_string(),
            display_name: "Gemini 2.5 Flash".to_string(),
            model_id: "google/gemini-2.5-flash".to_string(),
        },
        SavedChatModel {
            id: "preset-claude-sonnet".to_string(),
            display_name: "Claude Sonnet 4".to_string(),
            model_id: "anthropic/claude-sonnet-4".to_string(),
        },
        SavedChatModel {
            id: "preset-gpt-4o-mini".to_string(),
            display_name: "GPT-4o Mini".to_string(),
            model_id: "openai/gpt-4o-mini".to_string(),
        },
    ]
}

fn default_active_chat_model_id() -> String {
    "preset-gemini-flash".to_string()
}

fn default_embedding_model() -> String {
    "qwen/qwen3-embedding-8b".to_string()
}

fn default_locale() -> String {
    "en".to_string()
}

// A fractional width from an older webview must not invalidate the whole
// config (including the API key) or leave an unretryable IPC write queued.
fn sidebar_width<'de, D: serde::Deserializer<'de>>(value: D) -> Result<i32, D::Error> {
    Ok(f64::deserialize(value)?.round().clamp(196.0, 340.0) as i32)
}

fn ai_panel_width<'de, D: serde::Deserializer<'de>>(value: D) -> Result<i32, D::Error> {
    Ok(f64::deserialize(value)?.round().clamp(300.0, 540.0) as i32)
}

fn default_sidebar_width() -> i32 {
    236
}

fn default_ai_panel_width() -> i32 {
    360
}

fn default_close_behavior() -> String {
    #[cfg(target_os = "macos")]
    {
        "minimize".to_string()
    }
    #[cfg(not(target_os = "macos"))]
    {
        "ask".to_string()
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            openrouter_api_key: String::new(),
            llm_model: default_llm_model(),
            chat_models: default_chat_models(),
            active_chat_model_id: default_active_chat_model_id(),
            embedding_model: default_embedding_model(),
            semantic_search: false,
            embedding_model_names: BTreeMap::new(),
            locale: default_locale(),
            sidebar_width: default_sidebar_width(),
            ai_panel_width: default_ai_panel_width(),
            sidebar_collapsed: false,
            ai_panel_collapsed: true,
            close_behavior: default_close_behavior(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    pub spaces: Vec<SpaceRecord>,
    pub pages: Vec<PageRecord>,
    pub cards: Vec<CardRecord>,
    pub assets: Vec<AssetRecord>,
    pub config: AppConfig,
    pub data_dir: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreAssetInput {
    pub space_id: String,
    pub page_id: String,
    pub card_id: String,
    pub original_name: String,
    pub before_item_id: Option<String>,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

pub struct DbState {
    pub conn: Mutex<Connection>,
    pub data_dir: PathBuf,
    pub files_dir: PathBuf,
    pub config_path: PathBuf,
    ready: AtomicBool,
    // Invalidate outstanding network batches without changing citation IDs.
    embedding_generation: AtomicU64,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// SQLite v3 uses a 20 px row pitch instead of 60 px. Only the outer card
// rectangles use grid units. Embedded flowchart coordinates stay in pixels.
pub(crate) const FINE_GRID_VERSION: i64 = 3;
const CHUNK_INDEX_VERSION: i64 = 4;
const DIRECTORY_LABEL_INDEX_VERSION: i64 = 5;
pub(crate) const CARD_FIELDS_INDEX_VERSION: i64 = 6;

pub(crate) fn upgrade_grid(tx: &rusqlite::Transaction<'_>) -> rusqlite::Result<()> {
    tx.execute("UPDATE cards SET y = y * 3, h = h * 3", [])?;
    Ok(())
}

impl DbState {
    #[cfg(test)]
    pub fn initialize(data_dir: PathBuf) -> Result<Self, String> {
        let db = Self::open(data_dir)?;
        db.ensure_ready()?;
        Ok(db)
    }

    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
        let db_path = data_dir.join("petal.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        crate::vault::recover(&conn, &data_dir)?;
        let files_dir = data_dir.join("files");
        fs::create_dir_all(&files_dir)
            .map_err(|e| format!("Failed to create files directory: {e}"))?;
        let config_path = data_dir.join("config.json");
        if !config_path.exists() {
            let default_cfg = AppConfig::default();
            let serialized = serde_json::to_string_pretty(&default_cfg)
                .map_err(|e| format!("Failed to serialize default config: {e}"))?;
            fs::write(&config_path, serialized)
                .map_err(|e| format!("Failed to write initial config.json: {e}"))?;
        }

        Ok(Self {
            conn: Mutex::new(conn),
            data_dir,
            files_dir,
            config_path,
            ready: AtomicBool::new(false),
            embedding_generation: AtomicU64::new(0),
        })
    }

    // Called by run_db on the blocking pool. Concurrent cold-start commands
    // wait for the same commit. A failed migration can be retried on reload.
    pub fn ensure_ready(&self) -> Result<(), String> {
        if self.ready.load(Ordering::Acquire) {
            return Ok(());
        }
        let mut conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        if self.ready.load(Ordering::Acquire) {
            return Ok(());
        }
        Self::configure_and_migrate(&conn)?;
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        let version: i64 = tx
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if version < 2 {
            tx.execute_batch(
                "DROP TABLE IF EXISTS fts_index;
                 CREATE VIRTUAL TABLE fts_index USING fts5(
                     card_id UNINDEXED, page_id UNINDEXED, space_id UNINDEXED,
                     title, plain_text, tokenize='trigram'
                 );",
            )
            .map_err(|e| e.to_string())?;
            media::recover_m1_assets(&tx, &self.data_dir).map_err(|e| e.to_string())?;
        }
        if version < FINE_GRID_VERSION {
            upgrade_grid(&tx).map_err(|e| e.to_string())?;
        }
        if version < CHUNK_INDEX_VERSION {
            rebuild_index(&tx, &self.data_dir)?;
        } else {
            if version < DIRECTORY_LABEL_INDEX_VERSION {
                index::reindex_cards(&tx, Some("directory"))?;
            }
            if version < CARD_FIELDS_INDEX_VERSION {
                // Older indexes replaced unknown status values with "Planned".
                // Only tables need a refresh. Single-item bookmarks and
                // metrics keep their original indexed text and embeddings.
                index::reindex_cards(&tx, Some("table"))?;
            }
        }
        if version < CARD_FIELDS_INDEX_VERSION {
            // Only a local schema migration advances this marker. Importing
            // older rows must never downgrade a newer installed schema.
            tx.pragma_update(None, "user_version", CARD_FIELDS_INDEX_VERSION)
                .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        self.ready.store(true, Ordering::Release);
        Ok(())
    }

    pub fn configure_and_migrate(conn: &Connection) -> Result<(), String> {
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS spaces (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'layers',
                accent TEXT NOT NULL DEFAULT 'rose',
                order_index INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pages (
                id TEXT PRIMARY KEY,
                space_id TEXT NOT NULL,
                title TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'file-text',
                order_index INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (space_id) REFERENCES spaces(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS cards (
                id TEXT PRIMARY KEY,
                page_id TEXT NOT NULL,
                type TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                show_title INTEGER NOT NULL DEFAULT 1,
                x INTEGER NOT NULL DEFAULT 0,
                y INTEGER NOT NULL DEFAULT 0,
                w INTEGER NOT NULL DEFAULT 6,
                h INTEGER NOT NULL DEFAULT 6,
                tint TEXT NOT NULL DEFAULT 'white',
                data_json TEXT NOT NULL DEFAULT '{}',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY,
                space_id TEXT NOT NULL,
                page_id TEXT NOT NULL,
                card_id TEXT NOT NULL,
                original_name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                rel_path TEXT NOT NULL,
                extracted_text TEXT NOT NULL DEFAULT '',
                size_bytes INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS card_assets (
                card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
                asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
                PRIMARY KEY (card_id, asset_id)
            );
            CREATE INDEX IF NOT EXISTS asset_references ON card_assets(asset_id);
            CREATE INDEX IF NOT EXISTS owned_assets ON assets(card_id);
            CREATE TABLE IF NOT EXISTS fts_rows (
                id INTEGER PRIMARY KEY,
                card_id TEXT NOT NULL UNIQUE REFERENCES cards(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS chunks (
                id TEXT PRIMARY KEY,
                space_id TEXT NOT NULL,
                page_id TEXT NOT NULL,
                card_id TEXT,
                asset_id TEXT,
                content TEXT NOT NULL,
                embedding_blob BLOB,
                model TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS chunks_by_space ON chunks(space_id);
            CREATE INDEX IF NOT EXISTS chunks_by_page ON chunks(page_id);
            CREATE INDEX IF NOT EXISTS chunks_by_card ON chunks(card_id);
            CREATE INDEX IF NOT EXISTS chunks_by_model ON chunks(model, page_id);

            CREATE TABLE IF NOT EXISTS chat_sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                scope TEXT NOT NULL DEFAULT 'page',
                space_id TEXT NOT NULL,
                page_id TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                citations_json TEXT NOT NULL DEFAULT '[]',
                staging_payload_json TEXT,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS messages_by_session ON chat_messages(session_id);
            ",
        )
        .and_then(|_| navigation::migrate(conn))
        .map_err(|e| format!("Failed to migrate SQLite schema: {e}"))
    }

    pub fn load_config(&self) -> Result<AppConfig, String> {
        if !self.config_path.exists() {
            return Ok(AppConfig::default());
        }
        let raw = fs::read_to_string(&self.config_path)
            .map_err(|e| format!("Failed to read config.json: {e}"))?;
        let cfg = serde_json::from_str::<AppConfig>(&raw).unwrap_or_default();
        Ok(cfg)
    }

    pub fn save_config(&self, config: &AppConfig) -> Result<AppConfig, String> {
        let conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        let current = self.load_config()?;
        if current.embedding_model != config.embedding_model
            || current.semantic_search != config.semantic_search
        {
            // Clear first. If writing the file fails the index can still be
            // regenerated with the old settings, never read under a new model.
            self.reset_vectors(&conn)?;
        }
        let serialized = serde_json::to_string_pretty(config)
            .map_err(|e| format!("Failed to serialize config: {e}"))?;
        let tmp_path = self.config_path.with_extension("json.tmp");
        fs::write(&tmp_path, serialized)
            .map_err(|e| format!("Failed to write temp config: {e}"))?;
        fs::rename(&tmp_path, &self.config_path)
            .map_err(|e| format!("Failed to commit config.json: {e}"))?;
        Ok(config.clone())
    }

    pub fn load_workspace(&self) -> Result<WorkspaceSnapshot, String> {
        self.ensure_ready()?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;

        let mut spaces_stmt = conn
            .prepare(
                "SELECT id, name, icon, accent, order_index, created_at, updated_at, folders_json
                 FROM spaces ORDER BY order_index ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let spaces = spaces_stmt
            .query_map([], |row| {
                Ok(SpaceRecord {
                    folders: navigation::read(row, 7)?,
                    id: row.get(0)?,
                    name: row.get(1)?,
                    icon: row.get(2)?,
                    accent: row.get(3)?,
                    order_index: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut pages_stmt = conn
            .prepare(
                "SELECT id, space_id, title, icon, order_index, created_at, updated_at, folder_id
                 FROM pages ORDER BY order_index ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let pages = pages_stmt
            .query_map([], |row| {
                Ok(PageRecord {
                    folder_id: row.get(7)?,
                    id: row.get(0)?,
                    space_id: row.get(1)?,
                    title: row.get(2)?,
                    icon: row.get(3)?,
                    order_index: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut cards_stmt = conn
            .prepare(
                "SELECT id, page_id, type, title, show_title, x, y, w, h, tint, data_json, created_at, updated_at
                 FROM cards ORDER BY y ASC, x ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let mut cards = cards_stmt
            .query_map([], |row| {
                let raw_json: String = row.get(10)?;
                let data = serde_json::from_str::<Value>(&raw_json)
                    .unwrap_or_else(|_| serde_json::json!({}));
                let show_title_int: i64 = row.get(4)?;
                Ok(CardRecord {
                    id: row.get(0)?,
                    page_id: row.get(1)?,
                    card_type: row.get(2)?,
                    title: row.get(3)?,
                    show_title: show_title_int != 0,
                    x: row.get(5)?,
                    y: row.get(6)?,
                    w: row.get(7)?,
                    h: row.get(8)?,
                    tint: row.get(9)?,
                    data,
                    created_at: row.get(11)?,
                    updated_at: row.get(12)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut assets_stmt = conn
            .prepare(
                "SELECT id, space_id, page_id, card_id, original_name, mime_type, rel_path,
                        octet_length(extracted_text) > 0, size_bytes, created_at
                 FROM assets ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let mut assets = assets_stmt
            .query_map([], |row| {
                let rel_path: String = row.get(6)?;
                Ok(AssetRecord {
                    id: row.get(0)?,
                    space_id: row.get(1)?,
                    page_id: row.get(2)?,
                    card_id: row.get(3)?,
                    original_name: row.get(4)?,
                    mime_type: row.get(5)?,
                    rel_path,
                    abs_path: String::new(),
                    has_text: row.get(7)?,
                    size_bytes: row.get(8)?,
                    created_at: row.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        for asset in &mut assets {
            let path = media::asset_path(&self.data_dir, &asset.id, &asset.rel_path)?;
            asset.abs_path = path.to_string_lossy().into_owned();
        }
        media::resolve_paths(&mut cards, &assets);
        let config = self.load_config()?;

        Ok(WorkspaceSnapshot {
            spaces,
            pages,
            cards,
            assets,
            config,
            data_dir: self.data_dir.to_string_lossy().to_string(),
        })
    }

    pub fn asset_text(&self, asset_id: &str) -> Result<String, String> {
        let conn = self.conn.lock().map_err(|_| "Database lock poisoned")?;
        conn.query_row(
            "SELECT extracted_text FROM assets WHERE id=?1",
            [asset_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())
    }

    pub fn upsert_space(&self, space: &SpaceRecord) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO spaces (id, name, icon, accent, order_index, created_at, updated_at, folders_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               icon = excluded.icon,
               accent = excluded.accent,
               order_index = excluded.order_index,
               updated_at = excluded.updated_at",
            params![
                space.id,
                space.name,
                space.icon,
                space.accent,
                space.order_index,
                space.created_at,
                space.updated_at, navigation::encode(&space.folders)?
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_space(&self, space_id: &str) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM fts_index WHERE space_id = ?1",
            params![space_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chunks WHERE space_id = ?1", params![space_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM spaces WHERE id = ?1", params![space_id])
            .map_err(|e| e.to_string())?;
        self.commit_media(tx, "space_id", space_id)
    }

    pub fn upsert_page(&self, page: &PageRecord) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        if let Some(id) = &page.folder_id {
            let folders = conn
                .query_row(
                    "SELECT folders_json FROM spaces WHERE id=?1",
                    [&page.space_id],
                    |r| navigation::read(r, 0),
                )
                .map_err(|e| e.to_string())?;
            if !folders.iter().any(|f| &f.id == id) {
                return Err("Invalid page placement".into());
            }
        }
        conn.execute(
            "INSERT INTO pages (id, space_id, title, icon, order_index, created_at, updated_at, folder_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               icon = excluded.icon,
               updated_at = excluded.updated_at WHERE pages.space_id=excluded.space_id",
            params![
                page.id,
                page.space_id,
                page.title,
                page.icon,
                page.order_index,
                page.created_at,
                page.updated_at, page.folder_id
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_page(&self, page_id: &str) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM fts_index WHERE page_id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chunks WHERE page_id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM pages WHERE id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        self.commit_media(tx, "page_id", page_id)
    }

    pub fn upsert_card(&self, card: &CardRecord) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        Self::write_card(&tx, card)?;
        if card.card_type == "media" {
            self.commit_media(tx, "card_id", &card.id)
        } else {
            tx.commit().map_err(|e| e.to_string())
        }
    }

    fn write_card(tx: &Connection, card: &CardRecord) -> Result<(), String> {
        tx.execute(
            "INSERT INTO cards (id, page_id, type, title, show_title, x, y, w, h, tint, data_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET
               page_id = excluded.page_id,
               type = excluded.type,
               title = excluded.title,
               show_title = excluded.show_title,
               x = excluded.x,
               y = excluded.y,
               w = excluded.w,
               h = excluded.h,
               tint = excluded.tint,
               data_json = excluded.data_json,
               updated_at = excluded.updated_at",
            params![
                card.id,
                card.page_id,
                card.card_type,
                card.title,
                if card.show_title { 1_i64 } else { 0_i64 },
                card.x,
                card.y,
                card.w,
                card.h,
                card.tint,
                card.data.to_string(),
                card.created_at,
                card.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;

        index::index_card(tx, &card.id).map_err(|e| e.to_string())
    }

    pub fn update_cards_layout(&self, patches: &[CardLayoutPatch]) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for patch in patches {
            tx.execute(
                "UPDATE cards SET x = ?1, y = ?2, w = ?3, h = ?4, updated_at = ?5 WHERE id = ?6",
                params![
                    patch.x,
                    patch.y,
                    patch.w,
                    patch.h,
                    patch.updated_at,
                    patch.id
                ],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_card(&self, card_id: &str) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM fts_index WHERE rowid = (SELECT id FROM fts_rows WHERE card_id=?1)",
            params![card_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chunks WHERE card_id = ?1", params![card_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM cards WHERE id = ?1", params![card_id])
            .map_err(|e| e.to_string())?;
        self.commit_media(tx, "card_id", card_id)
    }

    pub fn seed_workspace(
        &self,
        spaces: &[SpaceRecord],
        pages: &[PageRecord],
        cards: &[CardRecord],
    ) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        for space in spaces {
            tx.execute(
                "INSERT INTO spaces (id, name, icon, accent, order_index, created_at, updated_at, folders_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   icon = excluded.icon,
                   accent = excluded.accent,
                   order_index = excluded.order_index,
                   updated_at = excluded.updated_at",
                params![
                    space.id,
                    space.name,
                    space.icon,
                    space.accent,
                    space.order_index,
                    space.created_at,
                    space.updated_at, navigation::encode(&space.folders)?
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for page in pages {
            tx.execute(
                "INSERT INTO pages (id, space_id, title, icon, order_index, created_at, updated_at, folder_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET
                   title = excluded.title,
                   icon = excluded.icon,
                   updated_at = excluded.updated_at WHERE pages.space_id=excluded.space_id",
                params![
                    page.id,
                    page.space_id,
                    page.title,
                    page.icon,
                    page.order_index,
                    page.created_at,
                    page.updated_at, page.folder_id
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        if pages.iter().any(|p| p.folder_id.is_some()) {
            validate_navigation(&tx).map_err(|_| "Invalid page placement")?;
        }

        for card in cards {
            Self::write_card(&tx, card)?;
        }

        tx.commit().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_state() -> (DbState, PathBuf) {
        let dir = std::env::temp_dir().join(format!("petaldeck-test-{}", Uuid::new_v4()));
        let state = DbState::initialize(dir.clone()).expect("init db state");
        (state, dir)
    }

    #[test]
    fn schema_and_crud_round_trip() {
        let (state, dir) = temp_state();
        let ts = now_ms();

        let space = SpaceRecord {
            folders: vec![],
            id: "space-1".into(),
            name: "Getting Started".into(),
            icon: "sparkles".into(),
            accent: "rose".into(),
            order_index: 0,
            created_at: ts,
            updated_at: ts,
        };
        state.upsert_space(&space).expect("upsert space");

        let page = PageRecord {
            folder_id: None,
            id: "page-1".into(),
            space_id: "space-1".into(),
            title: "Overview".into(),
            icon: "layout-grid".into(),
            order_index: 0,
            created_at: ts,
            updated_at: ts,
        };
        state.upsert_page(&page).expect("upsert page");

        let card = CardRecord {
            id: "card-1".into(),
            page_id: "page-1".into(),
            card_type: "note".into(),
            title: "Workspace Brief".into(),
            show_title: true,
            x: 0,
            y: 0,
            w: 6,
            h: 7,
            tint: "white".into(),
            data: serde_json::json!({ "text": "Sakura porcelain floating islands" }),
            created_at: ts,
            updated_at: ts,
        };
        state.upsert_card(&card).expect("upsert card");

        let snapshot = state.load_workspace().expect("load workspace");
        assert_eq!(snapshot.spaces.len(), 1);
        assert_eq!(snapshot.pages.len(), 1);
        assert_eq!(snapshot.cards.len(), 1);
        assert_eq!(snapshot.cards[0].title, "Workspace Brief");
        assert_eq!(snapshot.spaces[0].accent, "rose");
        assert_eq!(snapshot.cards[0].tint, "white");

        // Custom colors share the existing preset fields.
        state
            .upsert_space(&SpaceRecord {
                accent: "#1B59A3".into(),
                ..space
            })
            .expect("update space accent");
        state
            .upsert_card(&CardRecord {
                tint: "#34375F".into(),
                ..card
            })
            .expect("update card tint");
        let colored = state.load_workspace().expect("reload custom colors");
        assert_eq!(colored.spaces[0].accent, "#1B59A3");
        assert_eq!(colored.cards[0].tint, "#34375F");

        // Verify FTS5 indexing works cleanly
        {
            let conn = state.conn.lock().unwrap();
            let count: i64 = conn
                .query_row(
                    "SELECT count(*) FROM fts_index WHERE fts_index MATCH 'porcelain'",
                    [],
                    |r| r.get(0),
                )
                .expect("fts5 query");
            assert_eq!(count, 1);
        }

        state.delete_space("space-1").expect("delete space");
        let after = state.load_workspace().expect("reload after delete");
        assert!(after.spaces.is_empty());
        assert!(after.pages.is_empty());
        assert!(after.cards.is_empty());

        drop(state);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn workspace_snapshot_omits_large_asset_text() -> Result<(), Box<dyn std::error::Error>> {
        let root = tempfile::tempdir()?;
        let db = DbState::initialize(root.path().into())?;
        let text = "Text with 中文\n".repeat(160_000);
        let id = Uuid::new_v4().to_string();
        db.conn.lock().unwrap().execute(
            "INSERT INTO assets (id,space_id,page_id,card_id,original_name,mime_type,
             rel_path,extracted_text,created_at)
             VALUES (?1,'s','p','c','doc.txt','text/plain',?2,?3,1)",
            params![id, format!("files/{id}.txt"), text],
        )?;
        let snapshot = db.load_workspace()?;
        assert!(snapshot.assets[0].has_text);
        let wire = serde_json::to_string(&snapshot)?;
        assert!(wire.len() < 4096 && !wire.contains("extractedText"));
        assert_eq!(db.asset_text(&id)?, text);
        assert!(db.asset_text("missing").is_err());
        Ok(())
    }

    #[test]
    fn fractional_widths_do_not_discard_other_settings() {
        let cfg: AppConfig = serde_json::from_value(serde_json::json!({
            "sidebarWidth": 1000.25, "aiPanelWidth": 441.75, "locale": "test"
        }))
        .unwrap();
        assert_eq!((cfg.sidebar_width, cfg.ai_panel_width), (340, 442));
        assert_eq!(cfg.locale, "test");
    }

    #[test]
    fn legacy_config_deserializes_with_defaults() {
        let legacy_json = r#"{
            "openrouterApiKey": "sk-test",
            "llmModel": "google/gemini-2.5-flash",
            "embeddingModel": "openai/text-embedding-3-small",
            "locale": "en",
            "sidebarWidth": 240,
            "aiPanelWidth": 360,
            "sidebarCollapsed": false,
            "aiPanelCollapsed": false
        }"#;
        let cfg: AppConfig = serde_json::from_str(legacy_json).expect("parse legacy config");
        assert_eq!(cfg.openrouter_api_key, "sk-test");
        assert_eq!(cfg.embedding_model, "openai/text-embedding-3-small");
        assert_eq!(
            AppConfig::default().embedding_model,
            "qwen/qwen3-embedding-8b"
        );
        assert!(!AppConfig::default().semantic_search);
        assert_eq!(cfg.chat_models.len(), 3);
        assert_eq!(cfg.active_chat_model_id, "preset-gemini-flash");
        assert!(cfg.embedding_model_names.is_empty());
        assert!(!cfg.close_behavior.is_empty());
    }

    #[test]
    fn embedding_model_names_round_trip_by_id() {
        let (state, dir) = temp_state();
        let names = serde_json::json!({
            "openai/text-embedding-3-small": "Notes",
            "example/remote-model": "Research",
        });
        let config: AppConfig = serde_json::from_value(serde_json::json!({
            "embeddingModel": "example/remote-model",
            "embeddingModelNames": names,
        }))
        .expect("parse settings payload");
        state.save_config(&config).expect("save config");

        let saved = state.load_workspace().expect("reload workspace").config;
        assert_eq!(saved.embedding_model, "example/remote-model");
        assert_eq!(
            serde_json::to_value(saved).unwrap()["embeddingModelNames"],
            names
        );

        drop(state);
        let _ = fs::remove_dir_all(dir);
    }
}
