//! Thin IPC adapters. Keep document parsing and vector batches off the webview.
use crate::{
    db::{self, chat, rag, DbState},
    run_db,
};
use serde::Deserialize;
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle,
};

#[tauri::command]
pub async fn chat_sessions(app: AppHandle) -> Result<Vec<chat::Session>, String> {
    run_db(app, DbState::chat_sessions).await
}

#[tauri::command]
pub async fn chat_messages(
    app: AppHandle,
    session_id: String,
) -> Result<Vec<chat::Message>, String> {
    run_db(app, move |db| db.chat_messages(&session_id)).await
}

#[tauri::command]
pub async fn append_turn(
    app: AppHandle,
    session: chat::Session,
    user: chat::Message,
    reply: chat::Message,
    create: bool,
) -> Result<(), String> {
    run_db(app, move |db| db.append_turn(session, user, reply, create)).await
}

#[tauri::command]
pub async fn rename_chat(app: AppHandle, session_id: String, title: String) -> Result<(), String> {
    run_db(app, move |db| db.rename_chat(&session_id, &title)).await
}

#[tauri::command]
pub async fn delete_chat(app: AppHandle, session_id: String) -> Result<(), String> {
    run_db(app, move |db| db.delete_chat(&session_id)).await
}

#[tauri::command]
pub async fn resolve_stage(
    app: AppHandle,
    message_id: String,
    expected: serde_json::Value,
    apply: bool,
    confirmed_deletions: Option<usize>,
) -> Result<String, String> {
    run_db(app, move |db| {
        db.resolve_stage(
            &message_id,
            expected,
            apply,
            confirmed_deletions.unwrap_or(0),
        )
    })
    .await
}

#[tauri::command]
pub async fn revise_workspace_plan(
    app: AppHandle,
    message_id: String,
    expected: serde_json::Value,
    next: serde_json::Value,
) -> Result<String, String> {
    run_db(app, move |db| {
        db.revise_workspace_plan(&message_id, expected, next)
    })
    .await
}

#[tauri::command]
pub async fn resolve_workspace_plan(
    app: AppHandle,
    message_id: String,
    expected: serde_json::Value,
    apply: bool,
) -> Result<String, String> {
    run_db(app, move |db| {
        db.resolve_workspace_plan(&message_id, expected, apply)
    })
    .await
}

#[tauri::command]
pub async fn decide_organization(
    app: AppHandle,
    message_id: String,
    expected: serde_json::Value,
    next: serde_json::Value,
    action: String,
) -> Result<chat::OrganizationDecision, String> {
    run_db(app, move |db| {
        db.decide_organization(&message_id, expected, next, &action)
    })
    .await
}

#[tauri::command]
pub async fn page_groups(
    app: AppHandle,
    space_id: String,
    model: String,
    pages: Vec<rag::GroupPage>,
) -> Result<rag::PageGroups, String> {
    run_db(app, move |db| db.page_groups(&space_id, &model, &pages)).await
}

#[tauri::command]
pub async fn pending_chunks(
    app: AppHandle,
    page_id: Option<String>,
    model: String,
) -> Result<Vec<rag::PendingChunk>, String> {
    run_db(app, move |db| db.pending_chunks(page_id.as_deref(), &model)).await
}

#[derive(Deserialize)]
struct Batch {
    model: String,
    rows: Vec<rag::Embedding>,
}

#[tauri::command]
pub async fn store_embeddings(app: AppHandle, request: Request<'_>) -> Result<usize, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected a batch".into());
    };
    let bytes = bytes.clone();
    run_db(app, move |db| {
        let batch: Batch = serde_json::from_slice(&bytes).map_err(|_| "Invalid batch")?;
        db.store_embeddings(&batch.model, batch.rows)
    })
    .await
}

#[tauri::command]
pub async fn page_overview(app: AppHandle, page_id: String) -> Result<Vec<rag::Hit>, String> {
    run_db(app, move |db| db.page_overview(&page_id)).await
}

#[tauri::command]
pub async fn retrieve(
    app: AppHandle,
    query: String,
    page_id: Option<String>,
    model: String,
    vector: Vec<f32>,
) -> Result<rag::Retrieval, String> {
    run_db(app, move |db| {
        db.retrieve_with_status(&query, page_id.as_deref(), &model, vector)
    })
    .await
}

#[tauri::command]
pub async fn asset_revision(
    app: AppHandle,
    card_id: String,
    asset_id: String,
) -> Result<String, String> {
    run_db(app, move |db| db.asset_revision(&card_id, &asset_id)).await
}

#[tauri::command]
pub async fn valid_chunks(
    app: AppHandle,
    ids: Vec<String>,
) -> Result<Vec<rag::ChunkOwner>, String> {
    run_db(app, move |db| db.valid_chunks(ids)).await
}

// A chat attachment never becomes a vault file or changes a media card.
#[tauri::command]
pub async fn extract_document(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected document bytes".into());
    };
    let ext = request
        .headers()
        .get("x-petal-extension")
        .and_then(|v| v.to_str().ok())
        .filter(|ext| ext.len() <= 12 && ext.bytes().all(|c| c.is_ascii_alphanumeric()))
        .ok_or("Invalid extension")?;
    let name = format!("document.{ext}");
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        db::extract::extract(&name, &bytes)
            .filter(|text| !text.trim().is_empty())
            .map(|s| Response::new(s.into_bytes()))
            .ok_or_else(|| "No text".to_string())
    })
    .await
    .map_err(|_| "Extraction failed")?
}
