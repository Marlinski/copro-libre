use axum::{Json, Router, extract::{Path, State}, routing::get};
use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

/// Réunions et leurs comptes-rendus. Réservé aux copropriétaires (les résidents n'y ont pas accès).
pub fn router() -> Router<AppState> {
    Router::new().route("/meetings", get(list).post(create)).route("/meetings/{id}", get(detail))
}

#[derive(Serialize, sqlx::FromRow)]
struct Meeting {
    id: Uuid,
    title: String,
    held_on: Date,
    attendees: String,
    notes: String,
    audience: String,
    created_by_name: String,
    ticket_count: i64,
    open_count: i64,
    unassigned_count: i64,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

const MEETING_SELECT: &str = "
    SELECT m.id, m.title, m.held_on, m.attendees, m.notes, m.audience,
           u.display_name AS created_by_name,
           (SELECT count(*) FROM tickets t WHERE t.meeting_id = m.id) AS ticket_count,
           (SELECT count(*) FROM tickets t WHERE t.meeting_id = m.id AND t.status NOT IN ('done', 'cancelled')) AS open_count,
           (SELECT count(*) FROM tickets t WHERE t.meeting_id = m.id AND t.assignee_id IS NULL
                AND t.status NOT IN ('done', 'cancelled')) AS unassigned_count,
           m.created_at
    FROM meetings m JOIN users u ON u.id = m.created_by";

async fn list(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<Meeting>>> {
    user.require(Role::Owner)?;
    let sql = format!("{MEETING_SELECT} WHERE m.audience = ANY($1) ORDER BY m.held_on DESC");
    Ok(Json(
        sqlx::query_as::<_, Meeting>(&sql)
            .bind(super::tickets::audiences(&user))
            .fetch_all(&state.db)
            .await?,
    ))
}

async fn detail(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<Meeting>> {
    user.require(Role::Owner)?;
    let sql = format!("{MEETING_SELECT} WHERE m.id = $1 AND m.audience = ANY($2)");
    Ok(Json(
        sqlx::query_as::<_, Meeting>(&sql)
            .bind(id)
            .bind(super::tickets::audiences(&user))
            .fetch_one(&state.db)
            .await?,
    ))
}

#[derive(Deserialize)]
struct NewMeeting {
    title: String,
    held_on: Date,
    #[serde(default)]
    attendees: String,
    #[serde(default)]
    notes: String,
    #[serde(default = "default_audience")]
    audience: String,
}

fn default_audience() -> String {
    "owners".into()
}

async fn create(State(state): State<AppState>, user: CurrentUser, Json(req): Json<NewMeeting>) -> AppResult<Json<Uuid>> {
    user.require(Role::Owner)?;
    if req.title.trim().is_empty() {
        return Err(AppError::BadRequest("titre obligatoire".into()));
    }
    if !user.role.can_see_audience(&req.audience) {
        return Err(AppError::BadRequest("audience invalide".into()));
    }
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO meetings (id, title, held_on, attendees, notes, audience, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(id)
    .bind(req.title.trim())
    .bind(req.held_on)
    .bind(req.attendees.trim())
    .bind(req.notes.trim())
    .bind(&req.audience)
    .bind(user.id)
    .execute(&state.db)
    .await?;
    Ok(Json(id))
}
