use axum::{
    Json, Router,
    body::Body,
    extract::{Path, State},
    http::header,
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Serialize;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

// Les résidents (locataires) n'ont accès à AUCUN document : Role::Owner minimum partout.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/documents", get(list))
        .route("/documents/{id}/file", get(download))
}

fn visibilities(user: &CurrentUser) -> Vec<String> {
    let v: &[&str] = if user.role >= Role::Council { &["owners", "council"] } else { &["owners"] };
    v.iter().map(|s| s.to_string()).collect()
}

#[derive(Serialize, sqlx::FromRow)]
struct Document {
    id: Uuid,
    title: String,
    folder: String,
    visibility: String,
    source: String,
    size_bytes: i64,
    content_type: String,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    ticket_id: Option<Uuid>,
}

/// Les pièces jointes d'un sujet sont rangées dans « Sujets/<titre du sujet> » et suivent
/// l'audience du sujet (réservé au conseil → visible du conseil seulement).
const DOC_VIEW: &str = "
    SELECT d.id, d.title,
           CASE WHEN t.id IS NOT NULL THEN 'Sujets/' || replace(t.title, '/', '-') ELSE d.folder END AS folder,
           CASE WHEN t.audience = 'council' THEN 'council' ELSE d.visibility END AS visibility,
           d.source, d.size_bytes, d.content_type, d.created_at, d.ticket_id, d.storage_path
    FROM documents d LEFT JOIN tickets t ON t.id = d.ticket_id";

async fn list(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<Document>>> {
    user.require(Role::Owner)?;
    let rows = sqlx::query_as::<_, Document>(&format!(
        "SELECT id, title, folder, visibility, source, size_bytes, content_type, created_at, ticket_id
         FROM ({DOC_VIEW}) v WHERE visibility = ANY($1)
         ORDER BY folder, title DESC"
    ))
    .bind(visibilities(&user))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

async fn download(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Response> {
    user.require(Role::Owner)?;
    let (title, storage_path, content_type): (String, String, String) = sqlx::query_as(&format!(
        "SELECT title, storage_path, content_type FROM ({DOC_VIEW}) v WHERE id = $1 AND visibility = ANY($2)"
    ))
    .bind(id)
    .bind(visibilities(&user))
    .fetch_one(&state.db)
    .await?;
    serve(&state, &title, &storage_path, content_type).await
}

/// Envoie un fichier stocké (chemin relatif à STORAGE_DIR, qui ne doit jamais en sortir).
pub(crate) async fn serve(state: &AppState, title: &str, storage_path: &str, content_type: String) -> AppResult<Response> {
    // storage_path est relatif à STORAGE_DIR et ne doit jamais en sortir.
    if storage_path.contains("..") || storage_path.starts_with('/') {
        return Err(AppError::Forbidden);
    }
    let file = tokio::fs::File::open(state.cfg.storage_dir.join(storage_path))
        .await
        .map_err(|_| AppError::NotFound)?;
    let body = Body::from_stream(tokio_util::io::ReaderStream::new(file));
    let disposition = format!("inline; filename*=UTF-8''{}", percent_encode(title));
    Ok(([(header::CONTENT_TYPE, content_type), (header::CONTENT_DISPOSITION, disposition)], body).into_response())
}

fn percent_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}
