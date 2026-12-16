use axum::{Json, Router, extract::{Path, Query, State}, routing::{get, post}};
use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/tickets", get(list).post(create))
        .route("/tickets/{id}", get(detail).patch(update))
        .route("/tickets/{id}/comments", post(comment))
}

const KINDS: &[&str] = &["incident", "syndic", "project", "task"];
const STATUSES: &[&str] = &["open", "in_progress", "waiting_syndic", "done", "cancelled"];
const PRIORITIES: &[&str] = &["low", "normal", "high", "urgent"];

#[derive(Serialize, sqlx::FromRow)]
struct Ticket {
    id: Uuid,
    kind: String,
    title: String,
    body: String,
    status: String,
    priority: String,
    audience: String,
    location: Option<String>,
    created_by: Uuid,
    created_by_name: String,
    assignee_id: Option<Uuid>,
    assignee_name: Option<String>,
    due_date: Option<Date>,
    source: Option<String>,
    comment_count: i64,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    updated_at: OffsetDateTime,
}

const TICKET_SELECT: &str = "
    SELECT t.id, t.kind, t.title, t.body, t.status, t.priority, t.audience, t.location,
           t.created_by, c.display_name AS created_by_name,
           t.assignee_id, a.display_name AS assignee_name,
           t.due_date, t.source,
           (SELECT count(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id) AS comment_count,
           t.created_at, t.updated_at
    FROM tickets t
    JOIN users c ON c.id = t.created_by
    LEFT JOIN users a ON a.id = t.assignee_id";

fn audiences(user: &CurrentUser) -> Vec<String> {
    user.role.audiences().iter().map(|s| s.to_string()).collect()
}

#[derive(Deserialize)]
struct ListQuery {
    kind: Option<String>,
    status: Option<String>,
}

async fn list(State(state): State<AppState>, user: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<Ticket>>> {
    let sql = format!(
        "{TICKET_SELECT}
         WHERE (t.audience = ANY($1) OR t.created_by = $2)
           AND ($3::text IS NULL OR t.kind = $3)
           AND ($4::text IS NULL OR t.status = $4)
         ORDER BY (t.status IN ('done', 'cancelled')), t.updated_at DESC
         LIMIT 500"
    );
    let rows = sqlx::query_as::<_, Ticket>(&sql)
        .bind(audiences(&user))
        .bind(user.id)
        .bind(q.kind)
        .bind(q.status)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

async fn fetch_visible(state: &AppState, user: &CurrentUser, id: Uuid) -> AppResult<Ticket> {
    let sql = format!("{TICKET_SELECT} WHERE t.id = $1 AND (t.audience = ANY($2) OR t.created_by = $3)");
    Ok(sqlx::query_as::<_, Ticket>(&sql)
        .bind(id)
        .bind(audiences(user))
        .bind(user.id)
        .fetch_one(&state.db)
        .await?)
}

#[derive(Serialize, sqlx::FromRow)]
struct Comment {
    id: Uuid,
    author_name: String,
    body: String,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

#[derive(Serialize)]
struct TicketDetail {
    ticket: Ticket,
    comments: Vec<Comment>,
}

async fn detail(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<TicketDetail>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    let comments = sqlx::query_as::<_, Comment>(
        "SELECT c.id, u.display_name AS author_name, c.body, c.created_at
         FROM ticket_comments c JOIN users u ON u.id = c.author_id
         WHERE c.ticket_id = $1 ORDER BY c.created_at",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(TicketDetail { ticket, comments }))
}

#[derive(Deserialize)]
struct NewTicket {
    kind: Option<String>,
    title: String,
    #[serde(default)]
    body: String,
    priority: Option<String>,
    audience: Option<String>,
    location: Option<String>,
    due_date: Option<Date>,
    source: Option<String>,
}

async fn create(State(state): State<AppState>, user: CurrentUser, Json(req): Json<NewTicket>) -> AppResult<Json<Uuid>> {
    if req.title.trim().is_empty() {
        return Err(AppError::BadRequest("titre obligatoire".into()));
    }
    // Les résidents ne peuvent que signaler des incidents visibles de tous.
    let (kind, audience) = if user.role == Role::Resident {
        ("incident".to_string(), "all".to_string())
    } else {
        let kind = req.kind.unwrap_or_else(|| "incident".into());
        let audience = req.audience.unwrap_or_else(|| "all".into());
        if !KINDS.contains(&kind.as_str()) || !user.role.can_see_audience(&audience) {
            return Err(AppError::BadRequest("type ou audience invalide".into()));
        }
        (kind, audience)
    };
    let priority = req.priority.unwrap_or_else(|| "normal".into());
    if !PRIORITIES.contains(&priority.as_str()) {
        return Err(AppError::BadRequest("priorité invalide".into()));
    }
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO tickets (id, kind, title, body, priority, audience, location, created_by, due_date, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(id)
    .bind(kind)
    .bind(req.title.trim())
    .bind(req.body.trim())
    .bind(priority)
    .bind(audience)
    .bind(req.location)
    .bind(user.id)
    .bind(req.due_date)
    .bind(req.source)
    .execute(&state.db)
    .await?;
    Ok(Json(id))
}

#[derive(Deserialize)]
struct UpdateTicket {
    title: Option<String>,
    body: Option<String>,
    status: Option<String>,
    priority: Option<String>,
    assignee_id: Option<Uuid>,
    due_date: Option<Date>,
}

/// Mise à jour réservée au conseil syndical / admin (coordination).
async fn update(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<UpdateTicket>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    if req.status.as_deref().is_some_and(|s| !STATUSES.contains(&s))
        || req.priority.as_deref().is_some_and(|p| !PRIORITIES.contains(&p))
    {
        return Err(AppError::BadRequest("statut ou priorité invalide".into()));
    }
    let res = sqlx::query(
        "UPDATE tickets SET
            title = COALESCE($2, title), body = COALESCE($3, body),
            status = COALESCE($4, status), priority = COALESCE($5, priority),
            assignee_id = COALESCE($6, assignee_id), due_date = COALESCE($7, due_date),
            updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(req.title)
    .bind(req.body)
    .bind(req.status)
    .bind(req.priority)
    .bind(req.assignee_id)
    .bind(req.due_date)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(Json(()))
}

#[derive(Deserialize)]
struct NewComment {
    body: String,
}

async fn comment(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<NewComment>) -> AppResult<Json<Uuid>> {
    fetch_visible(&state, &user, id).await?;
    if req.body.trim().is_empty() {
        return Err(AppError::BadRequest("commentaire vide".into()));
    }
    let cid = Uuid::new_v4();
    sqlx::query("INSERT INTO ticket_comments (id, ticket_id, author_id, body) VALUES ($1, $2, $3, $4)")
        .bind(cid)
        .bind(id)
        .bind(user.id)
        .bind(req.body.trim())
        .execute(&state.db)
        .await?;
    sqlx::query("UPDATE tickets SET updated_at = now() WHERE id = $1").bind(id).execute(&state.db).await?;
    Ok(Json(cid))
}
