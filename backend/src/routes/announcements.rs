use axum::{Json, Router, extract::{Path, State}, routing::{delete, get}};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/announcements", get(list).post(create))
        .route("/announcements/{id}", delete(remove))
}

#[derive(Serialize, sqlx::FromRow)]
struct Announcement {
    id: Uuid,
    title: String,
    body: String,
    audience: String,
    pinned: bool,
    author_name: String,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

async fn list(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<Announcement>>> {
    let audiences: Vec<String> = user.role.audiences().iter().map(|s| s.to_string()).collect();
    let rows = sqlx::query_as::<_, Announcement>(
        "SELECT a.id, a.title, a.body, a.audience, a.pinned, u.display_name AS author_name, a.created_at
         FROM announcements a JOIN users u ON u.id = a.author_id
         WHERE a.audience = ANY($1)
         ORDER BY a.pinned DESC, a.created_at DESC
         LIMIT 100",
    )
    .bind(&audiences)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
struct NewAnnouncement {
    title: String,
    body: String,
    #[serde(default = "default_audience")]
    audience: String,
    #[serde(default)]
    pinned: bool,
}

fn default_audience() -> String {
    "all".into()
}

async fn create(State(state): State<AppState>, user: CurrentUser, Json(req): Json<NewAnnouncement>) -> AppResult<Json<Uuid>> {
    user.require(Role::Council)?;
    if req.title.trim().is_empty() {
        return Err(AppError::BadRequest("titre obligatoire".into()));
    }
    if !Role::Admin.can_see_audience(&req.audience) {
        return Err(AppError::BadRequest("audience invalide".into()));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO announcements (id, author_id, title, body, audience, pinned) VALUES ($1, $2, $3, $4, $5, $6)")
        .bind(id)
        .bind(user.id)
        .bind(req.title.trim())
        .bind(req.body.trim())
        .bind(&req.audience)
        .bind(req.pinned)
        .execute(&state.db)
        .await?;
    Ok(Json(id))
}

async fn remove(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    sqlx::query("DELETE FROM announcements WHERE id = $1").bind(id).execute(&state.db).await?;
    Ok(Json(()))
}
