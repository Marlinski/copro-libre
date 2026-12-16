//! Pièces jointes des sujets : photos, devis, factures…
//!
//! Chaque fichier est un document de la copro (table `documents`, source = 'ticket'),
//! stocké sous `tickets/<id du sujet>/` et listé dans « Documents › Sujets › <titre> ».
//! - Sur le sujet : visible par toute personne qui voit le sujet (y compris un locataire
//!   pour les sujets qu'il voit — c'est ce qui permet d'envoyer la photo d'une fuite).
//! - Dans Documents : propriétaires (ou conseil si le sujet est réservé au conseil) ;
//!   les locataires n'ont toujours accès à aucun document.
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    response::Response,
    routing::{delete, get},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use time::OffsetDateTime;
use uuid::Uuid;

use super::tickets::{fetch_visible, log_event};
use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

const MAX_BYTES: usize = 25 * 1024 * 1024;
const MAX_FILES: i64 = 60;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/tickets/{id}/attachments",
            get(list).post(upload).layer(DefaultBodyLimit::max(MAX_BYTES + 1024 * 1024)),
        )
        .route("/tickets/{id}/attachments/{doc}", delete(remove))
        .route("/tickets/{id}/attachments/{doc}/file", get(download))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Attachment {
    id: Uuid,
    title: String,
    size_bytes: i64,
    content_type: String,
    uploaded_by: Option<Uuid>,
    uploaded_by_name: Option<String>,
    comment_id: Option<Uuid>,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

async fn list(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<Vec<Attachment>>> {
    fetch_visible(&state, &user, id).await?;
    let rows = sqlx::query_as::<_, Attachment>(
        "SELECT d.id, d.title, d.size_bytes, d.content_type, d.uploaded_by, u.display_name AS uploaded_by_name, d.comment_id, d.created_at
         FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by
         WHERE d.ticket_id = $1 ORDER BY d.created_at",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

/// Types acceptés : images, PDF, documents bureautiques courants, texte.
fn allowed(content_type: &str, name: &str) -> Option<String> {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let by_ext = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "heic" => "image/heic",
        "gif" => "image/gif",
        "pdf" => "application/pdf",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "odt" => "application/vnd.oasis.opendocument.text",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "txt" => "text/plain",
        "csv" => "text/csv",
        _ => "",
    };
    if !by_ext.is_empty() {
        return Some(by_ext.to_string());
    }
    // pas d'extension reconnue : on se fie au type annoncé s'il est sûr
    matches!(content_type, "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "application/pdf").then(|| content_type.to_string())
}

/// Nom de fichier sûr pour le disque (le titre d'origine est conservé en base).
fn disk_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let clean = clean.trim_matches(|c| c == '.' || c == '_');
    let clean = if clean.is_empty() { "fichier" } else { clean };
    clean.chars().take(80).collect()
}

#[derive(Deserialize)]
struct UploadQuery {
    /// Message du fil auquel les fichiers sont joints (doit être un message de l'auteur, sur ce sujet).
    comment: Option<Uuid>,
}

async fn upload(
    State(state): State<AppState>,
    user: CurrentUser,
    Path(id): Path<Uuid>,
    Query(q): Query<UploadQuery>,
    mut multipart: Multipart,
) -> AppResult<Json<Vec<Attachment>>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    if let Some(c) = q.comment {
        let ok: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM ticket_comments WHERE id = $1 AND ticket_id = $2 AND author_id = $3)")
            .bind(c)
            .bind(id)
            .bind(user.id)
            .fetch_one(&state.db)
            .await?;
        if !ok {
            return Err(AppError::Forbidden);
        }
    }
    let visibility = if ticket.audience == "council" { "council" } else { "owners" };
    let mut count: i64 = sqlx::query_scalar("SELECT count(*) FROM documents WHERE ticket_id = $1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let dir = state.cfg.storage_dir.join("tickets").join(id.to_string());
    let mut added = Vec::new();

    while let Some(field) = multipart.next_field().await.map_err(|e| AppError::BadRequest(format!("envoi invalide : {e}")))? {
        let name = field.file_name().map(|s| s.to_string()).unwrap_or_default();
        if name.is_empty() {
            continue; // champ texte éventuel
        }
        let declared = field.content_type().unwrap_or("").to_string();
        let Some(content_type) = allowed(&declared, &name) else {
            return Err(AppError::BadRequest(format!("« {name} » : type de fichier non accepté (photos, PDF, Word, Excel)")));
        };
        if count >= MAX_FILES {
            return Err(AppError::BadRequest(format!("{MAX_FILES} pièces jointes maximum par sujet")));
        }
        let bytes = field.bytes().await.map_err(|_| AppError::BadRequest(format!("« {name} » : fichier trop lourd (25 Mo maximum)")))?;
        if bytes.is_empty() {
            continue;
        }
        if bytes.len() > MAX_BYTES {
            return Err(AppError::BadRequest(format!("« {name} » : fichier trop lourd (25 Mo maximum)")));
        }

        let doc_id = Uuid::new_v4();
        let rel = format!("tickets/{id}/{}-{}", &doc_id.to_string()[..8], disk_name(&name));
        tokio::fs::create_dir_all(&dir).await.map_err(|e| AppError::Internal(e.into()))?;
        tokio::fs::write(state.cfg.storage_dir.join(&rel), &bytes).await.map_err(|e| AppError::Internal(e.into()))?;
        let sha = hex::encode(Sha256::digest(&bytes));
        let title: String = name.replace(['/', '\\'], "-").chars().take(200).collect();

        sqlx::query(
            "INSERT INTO documents (id, title, folder, visibility, source, source_ref, storage_path, sha256, size_bytes, content_type, uploaded_by, ticket_id, comment_id)
             VALUES ($1, $2, 'Sujets', $3, 'ticket', $4, $4, $5, $6, $7, $8, $9, $10)",
        )
        .bind(doc_id)
        .bind(&title)
        .bind(visibility)
        .bind(&rel)
        .bind(&sha)
        .bind(bytes.len() as i64)
        .bind(&content_type)
        .bind(user.id)
        .bind(id)
        .bind(q.comment)
        .execute(&state.db)
        .await?;
        if q.comment.is_none() {
            log_event(&state, id, user.id, "attachment", Some(&title)).await?;
        }
        count += 1;
        added.push(Attachment {
            id: doc_id,
            title,
            size_bytes: bytes.len() as i64,
            content_type,
            uploaded_by: Some(user.id),
            uploaded_by_name: Some(user.display_name.clone()),
            comment_id: q.comment,
            created_at: OffsetDateTime::now_utc(),
        });
    }
    if added.is_empty() {
        return Err(AppError::BadRequest("aucun fichier reçu".into()));
    }
    Ok(Json(added))
}

async fn file_of(state: &AppState, ticket: Uuid, doc: Uuid) -> AppResult<(String, String, String, Option<Uuid>)> {
    Ok(sqlx::query_as(
        "SELECT title, storage_path, content_type, uploaded_by FROM documents WHERE id = $1 AND ticket_id = $2",
    )
    .bind(doc)
    .bind(ticket)
    .fetch_one(&state.db)
    .await?)
}

async fn download(State(state): State<AppState>, user: CurrentUser, Path((id, doc)): Path<(Uuid, Uuid)>) -> AppResult<Response> {
    fetch_visible(&state, &user, id).await?;
    let (title, storage_path, content_type, _) = file_of(&state, id, doc).await?;
    super::documents::serve(&state, &title, &storage_path, content_type).await
}

async fn remove(State(state): State<AppState>, user: CurrentUser, Path((id, doc)): Path<(Uuid, Uuid)>) -> AppResult<Json<serde_json::Value>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    let (title, storage_path, _, uploaded_by) = file_of(&state, id, doc).await?;
    if !(user.role >= Role::Council || uploaded_by == Some(user.id) || ticket.created_by == user.id) {
        return Err(AppError::Forbidden);
    }
    sqlx::query("DELETE FROM documents WHERE id = $1").bind(doc).execute(&state.db).await?;
    if !storage_path.contains("..") && !storage_path.starts_with('/') {
        let _ = tokio::fs::remove_file(state.cfg.storage_dir.join(&storage_path)).await;
    }
    log_event(&state, id, user.id, "attachment_removed", Some(&title)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}
