use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceRecord {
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
    pub extracted_text: String,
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
    pub embedding_model_names: BTreeMap<String, String>,
    #[serde(default = "default_locale")]
    pub locale: String,
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: i32,
    #[serde(default = "default_ai_panel_width")]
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
    "openai/text-embedding-3-small".to_string()
}

fn default_locale() -> String {
    "en".to_string()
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
    pub mime_type: String,
    pub base64_data: String,
    pub extracted_text: String,
}

pub struct DbState {
    pub conn: Mutex<Connection>,
    pub data_dir: PathBuf,
    pub files_dir: PathBuf,
    pub config_path: PathBuf,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl DbState {
    pub fn initialize(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
        let files_dir = data_dir.join("files");
        fs::create_dir_all(&files_dir)
            .map_err(|e| format!("Failed to create files directory: {e}"))?;

        let db_path = data_dir.join("petal.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        Self::configure_and_migrate(&conn)?;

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
        })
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

            CREATE VIRTUAL TABLE IF NOT EXISTS fts_index USING fts5(
                card_id UNINDEXED,
                page_id UNINDEXED,
                space_id UNINDEXED,
                title,
                plain_text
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
            ",
        )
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
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;

        let mut spaces_stmt = conn
            .prepare(
                "SELECT id, name, icon, accent, order_index, created_at, updated_at
                 FROM spaces ORDER BY order_index ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let spaces = spaces_stmt
            .query_map([], |row| {
                Ok(SpaceRecord {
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
                "SELECT id, space_id, title, icon, order_index, created_at, updated_at
                 FROM pages ORDER BY order_index ASC, created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let pages = pages_stmt
            .query_map([], |row| {
                Ok(PageRecord {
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
        let cards = cards_stmt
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
                "SELECT id, space_id, page_id, card_id, original_name, mime_type, rel_path, extracted_text, size_bytes, created_at
                 FROM assets ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let assets = assets_stmt
            .query_map([], |row| {
                let rel_path: String = row.get(6)?;
                let abs_path = self.data_dir.join(&rel_path).to_string_lossy().to_string();
                Ok(AssetRecord {
                    id: row.get(0)?,
                    space_id: row.get(1)?,
                    page_id: row.get(2)?,
                    card_id: row.get(3)?,
                    original_name: row.get(4)?,
                    mime_type: row.get(5)?,
                    rel_path,
                    abs_path,
                    extracted_text: row.get(7)?,
                    size_bytes: row.get(8)?,
                    created_at: row.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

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

    pub fn upsert_space(&self, space: &SpaceRecord) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO spaces (id, name, icon, accent, order_index, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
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
                space.updated_at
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
        tx.execute("DELETE FROM assets WHERE space_id = ?1", params![space_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM spaces WHERE id = ?1", params![space_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_page(&self, page: &PageRecord) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO pages (id, space_id, title, icon, order_index, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
               space_id = excluded.space_id,
               title = excluded.title,
               icon = excluded.icon,
               order_index = excluded.order_index,
               updated_at = excluded.updated_at",
            params![
                page.id,
                page.space_id,
                page.title,
                page.icon,
                page.order_index,
                page.created_at,
                page.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reorder_pages(&self, space_id: &str, ordered_page_ids: &[String]) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let ts = now_ms();
        for (idx, page_id) in ordered_page_ids.iter().enumerate() {
            tx.execute(
                "UPDATE pages SET order_index = ?1, updated_at = ?2 WHERE id = ?3 AND space_id = ?4",
                params![idx as i64, ts, page_id, space_id],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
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
        tx.execute("DELETE FROM assets WHERE page_id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM pages WHERE id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_card(&self, card: &CardRecord) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let data_json = serde_json::to_string(&card.data).map_err(|e| e.to_string())?;
        let plain_text = extract_plain_text(&card.data);

        let tx = conn.transaction().map_err(|e| e.to_string())?;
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
                data_json,
                card.created_at,
                card.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;

        let space_id: Option<String> = tx
            .query_row(
                "SELECT space_id FROM pages WHERE id = ?1",
                params![card.page_id],
                |row| row.get(0),
            )
            .ok();

        if let Some(sid) = space_id {
            tx.execute("DELETE FROM fts_index WHERE card_id = ?1", params![card.id])
                .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO fts_index (card_id, page_id, space_id, title, plain_text)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![card.id, card.page_id, sid, card.title, plain_text],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_cards_layout(&self, patches: &[CardLayoutPatch]) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let ts = now_ms();
        for patch in patches {
            tx.execute(
                "UPDATE cards SET x = ?1, y = ?2, w = ?3, h = ?4, updated_at = ?5 WHERE id = ?6",
                params![patch.x, patch.y, patch.w, patch.h, ts, patch.id],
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
        tx.execute("DELETE FROM fts_index WHERE card_id = ?1", params![card_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM assets WHERE card_id = ?1", params![card_id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM cards WHERE id = ?1", params![card_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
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
                "INSERT INTO spaces (id, name, icon, accent, order_index, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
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
                    space.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for page in pages {
            tx.execute(
                "INSERT INTO pages (id, space_id, title, icon, order_index, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                   space_id = excluded.space_id,
                   title = excluded.title,
                   icon = excluded.icon,
                   order_index = excluded.order_index,
                   updated_at = excluded.updated_at",
                params![
                    page.id,
                    page.space_id,
                    page.title,
                    page.icon,
                    page.order_index,
                    page.created_at,
                    page.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        for card in cards {
            let data_json = serde_json::to_string(&card.data).map_err(|e| e.to_string())?;
            let plain_text = extract_plain_text(&card.data);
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
                    data_json,
                    card.created_at,
                    card.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;

            if let Some(page) = pages.iter().find(|p| p.id == card.page_id) {
                tx.execute("DELETE FROM fts_index WHERE card_id = ?1", params![card.id])
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT INTO fts_index (card_id, page_id, space_id, title, plain_text)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![card.id, card.page_id, page.space_id, card.title, plain_text],
                )
                .map_err(|e| e.to_string())?;
            }
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn store_asset(&self, input: StoreAssetInput) -> Result<AssetRecord, String> {
        let bytes = BASE64
            .decode(input.base64_data.as_bytes())
            .map_err(|e| format!("Failed to decode file data: {e}"))?;

        let ext = Path::new(&input.original_name)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or_else(|| "bin".to_string());

        let id = Uuid::new_v4().to_string();
        let file_name = format!("{id}.{ext}");
        let rel_path = format!("files/{file_name}");
        let abs_path_buf = self.files_dir.join(&file_name);

        fs::write(&abs_path_buf, &bytes)
            .map_err(|e| format!("Failed to write vault file: {e}"))?;

        let size_bytes = bytes.len() as i64;
        let created_at = now_ms();
        let abs_path = abs_path_buf.to_string_lossy().to_string();

        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO assets (id, space_id, page_id, card_id, original_name, mime_type, rel_path, extracted_text, size_bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                id,
                input.space_id,
                input.page_id,
                input.card_id,
                input.original_name,
                input.mime_type,
                rel_path,
                input.extracted_text,
                size_bytes,
                created_at
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(AssetRecord {
            id,
            space_id: input.space_id,
            page_id: input.page_id,
            card_id: input.card_id,
            original_name: input.original_name,
            mime_type: input.mime_type,
            rel_path,
            abs_path,
            extracted_text: input.extracted_text,
            size_bytes,
            created_at,
        })
    }

    pub fn delete_asset(&self, asset_id: &str) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let rel_path: Option<String> = conn
            .query_row(
                "SELECT rel_path FROM assets WHERE id = ?1",
                params![asset_id],
                |row| row.get(0),
            )
            .ok();

        conn.execute("DELETE FROM assets WHERE id = ?1", params![asset_id])
            .map_err(|e| e.to_string())?;

        if let Some(rel) = rel_path {
            let full = self.data_dir.join(rel);
            if full.exists() {
                let _ = fs::remove_file(full);
            }
        }
        Ok(())
    }
}

fn extract_plain_text(value: &Value) -> String {
    let mut parts = Vec::new();
    collect_strings(value, &mut parts);
    parts.join(" ")
}

fn collect_strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(s) => {
            let trimmed = s.trim();
            if !trimmed.is_empty() && !trimmed.starts_with("data:image/") {
                out.push(trimmed.to_string());
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_strings(item, out);
            }
        }
        Value::Object(map) => {
            for (k, v) in map {
                if k == "id" || k == "type" || k == "dataUrl" || k == "previewUrl" {
                    continue;
                }
                collect_strings(v, out);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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

        let _ = fs::remove_dir_all(dir);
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
