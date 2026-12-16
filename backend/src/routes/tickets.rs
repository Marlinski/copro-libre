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
        .route("/tickets/{id}/claim", post(claim))
        .route("/tickets/{id}/unclaim", post(unclaim))
}

const KINDS: &[&str] = &["incident", "syndic", "project", "task"];
const STATUSES: &[&str] = &["open", "in_progress", "waiting_syndic", "done", "cancelled"];
const PRIORITIES: &[&str] = &["low", "normal", "high", "urgent"];

#[derive(Serialize, sqlx::FromRow)]
pub struct Ticket {
    id: Uuid,
    kind: String,
    pub(crate) title: String,
    body: String,
    status: String,
    priority: String,
    pub(crate) audience: String,
    location: Option<String>,
    pub(crate) created_by: Uuid,
    created_by_name: String,
    pub(crate) assignee_id: Option<Uuid>,
    assignee_name: Option<String>,
    due_date: Option<Date>,
    source: Option<String>,
    meeting_id: Option<Uuid>,
    meeting_title: Option<String>,
    pin_x: Option<f32>,
    pin_y: Option<f32>,
    pin_z: Option<f32>,
    comment_count: i64,
    info_count: i64,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    updated_at: OffsetDateTime,
}

pub const TICKET_SELECT: &str = "
    SELECT t.id, t.kind, t.title, t.body, t.status, t.priority, t.audience, t.location,
           t.created_by, c.display_name AS created_by_name,
           t.assignee_id, a.display_name AS assignee_name,
           t.due_date, t.source, t.meeting_id, m.title AS meeting_title, t.pin_x, t.pin_y, t.pin_z,
           (SELECT count(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND NOT tc.is_info) AS comment_count,
           (SELECT count(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND tc.is_info) AS info_count,
           t.created_at, t.updated_at
    FROM tickets t
    JOIN users c ON c.id = t.created_by
    LEFT JOIN users a ON a.id = t.assignee_id
    LEFT JOIN meetings m ON m.id = t.meeting_id";

pub fn audiences(user: &CurrentUser) -> Vec<String> {
    user.role.audiences().iter().map(|s| s.to_string()).collect()
}

pub(crate) async fn log_event(state: &AppState, ticket: Uuid, actor: Uuid, kind: &str, detail: Option<&str>) -> AppResult<()> {
    sqlx::query("INSERT INTO ticket_events (id, ticket_id, actor_id, kind, detail) VALUES ($1, $2, $3, $4, $5)")
        .bind(Uuid::new_v4())
        .bind(ticket)
        .bind(actor)
        .bind(kind)
        .bind(detail)
        .execute(&state.db)
        .await?;
    sqlx::query("UPDATE tickets SET updated_at = now() WHERE id = $1").bind(ticket).execute(&state.db).await?;
    Ok(())
}

#[derive(Deserialize)]
struct ListQuery {
    kind: Option<String>,
    status: Option<String>,
    /// "me" : mes sujets ; "none" : sujets que personne n'a pris
    assignee: Option<String>,
    meeting: Option<Uuid>,
}

async fn list(State(state): State<AppState>, user: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<Ticket>>> {
    let sql = format!(
        "{TICKET_SELECT}
         WHERE (t.audience = ANY($1) OR t.created_by = $2)
           AND ($3::text IS NULL OR t.kind = $3)
           AND ($4::text IS NULL OR t.status = $4)
           AND ($5::text IS NULL
                OR ($5 = 'me' AND t.assignee_id = $2)
                OR ($5 = 'none' AND t.assignee_id IS NULL AND t.status NOT IN ('done', 'cancelled')))
           AND ($6::uuid IS NULL OR t.meeting_id = $6)
         ORDER BY (t.status IN ('done', 'cancelled')), t.updated_at DESC
         LIMIT 500"
    );
    let rows = sqlx::query_as::<_, Ticket>(&sql)
        .bind(audiences(&user))
        .bind(user.id)
        .bind(q.kind)
        .bind(q.status)
        .bind(q.assignee)
        .bind(q.meeting)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(rows))
}

pub(crate) async fn fetch_visible(state: &AppState, user: &CurrentUser, id: Uuid) -> AppResult<Ticket> {
    let sql = format!("{TICKET_SELECT} WHERE t.id = $1 AND (t.audience = ANY($2) OR t.created_by = $3)");
    Ok(sqlx::query_as::<_, Ticket>(&sql)
        .bind(id)
        .bind(audiences(user))
        .bind(user.id)
        .fetch_one(&state.db)
        .await?)
}

/// Élément du fil d'activité : commentaire, info « À savoir » ou événement.
#[derive(Serialize, sqlx::FromRow)]
struct Activity {
    id: Uuid,
    /// comment | info | created | status | assigned | unassigned | priority
    kind: String,
    author_name: String,
    body: Option<String>,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

#[derive(Serialize)]
struct TicketDetail {
    ticket: Ticket,
    infos: Vec<Activity>,
    activity: Vec<Activity>,
    can_edit: bool,
    can_claim: bool,
}

async fn detail(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<TicketDetail>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    let activity = sqlx::query_as::<_, Activity>(
        "SELECT c.id, CASE WHEN c.is_info THEN 'info' ELSE 'comment' END AS kind,
                u.display_name AS author_name, c.body, c.created_at
         FROM ticket_comments c JOIN users u ON u.id = c.author_id WHERE c.ticket_id = $1
         UNION ALL
         SELECT e.id, e.kind, u.display_name, e.detail, e.created_at
         FROM ticket_events e JOIN users u ON u.id = e.actor_id WHERE e.ticket_id = $1
         ORDER BY created_at",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let infos = activity
        .iter()
        .filter(|a| a.kind == "info")
        .map(|a| Activity { id: a.id, kind: a.kind.clone(), author_name: a.author_name.clone(), body: a.body.clone(), created_at: a.created_at })
        .collect();
    let can_edit = user.role >= Role::Council || ticket.assignee_id == Some(user.id) || ticket.created_by == user.id;
    let can_claim = user.role >= Role::Owner && ticket.assignee_id.is_none() && !matches!(ticket.status.as_str(), "done" | "cancelled");
    Ok(Json(TicketDetail { ticket, infos, activity, can_edit, can_claim }))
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
    meeting_id: Option<Uuid>,
    status: Option<String>,
    /// Le créateur se charge lui-même du sujet.
    #[serde(default)]
    claim: bool,
    /// Informations « À savoir » à épingler dès la création.
    #[serde(default)]
    infos: Vec<String>,
    /// Position sur la maquette 3D [x, y, z] en mètres locaux.
    pin: Option<[f32; 3]>,
}

async fn create(State(state): State<AppState>, user: CurrentUser, Json(req): Json<NewTicket>) -> AppResult<Json<Uuid>> {
    if req.title.trim().is_empty() {
        return Err(AppError::BadRequest("titre obligatoire".into()));
    }
    // Les résidents ne peuvent que signaler des incidents visibles de tous.
    let resident = user.role == Role::Resident;
    let (kind, audience) = if resident {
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
    let status = if resident { "open".to_string() } else { req.status.unwrap_or_else(|| "open".into()) };
    if !PRIORITIES.contains(&priority.as_str()) || !STATUSES.contains(&status.as_str()) {
        return Err(AppError::BadRequest("priorité ou statut invalide".into()));
    }
    let id = Uuid::new_v4();
    let assignee = (req.claim && !resident).then_some(user.id);
    // Un sujet pris dès sa création est « en cours ».
    let status = if assignee.is_some() && status == "open" { "in_progress".to_string() } else { status };
    sqlx::query(
        "INSERT INTO tickets (id, kind, title, body, priority, audience, location, created_by, due_date, source, meeting_id, status, assignee_id, pin_x, pin_y, pin_z)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)",
    )
    .bind(id)
    .bind(kind)
    .bind(req.title.trim())
    .bind(req.body.trim())
    .bind(priority)
    .bind(audience)
    .bind(req.location.filter(|l| !l.trim().is_empty()))
    .bind(user.id)
    .bind(req.due_date)
    .bind(req.source)
    .bind(if resident { None } else { req.meeting_id })
    .bind(&status)
    .bind(assignee)
    .bind(req.pin.map(|p| p[0]))
    .bind(req.pin.map(|p| p[1]))
    .bind(req.pin.map(|p| p[2]))
    .execute(&state.db)
    .await?;
    log_event(&state, id, user.id, "created", None).await?;
    if assignee.is_some() {
        log_event(&state, id, user.id, "assigned", Some(&user.display_name)).await?;
    }
    if !resident {
        for info in req.infos.iter().map(|i| i.trim()).filter(|i| !i.is_empty()) {
            insert_comment(&state, id, user.id, info, true).await?;
        }
    }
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
    pin: Option<[f32; 3]>,
}

/// Conseil syndical : tout. Personne en charge ou auteur : statut et priorité.
async fn update(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<UpdateTicket>) -> AppResult<Json<()>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    let staff = user.role >= Role::Council;
    let involved = ticket.assignee_id == Some(user.id) || (ticket.created_by == user.id && user.role >= Role::Owner);
    if !staff && !(involved && req.title.is_none() && req.body.is_none() && req.assignee_id.is_none() && req.due_date.is_none()) {
        return Err(AppError::Forbidden);
    }
    if req.status.as_deref().is_some_and(|s| !STATUSES.contains(&s))
        || req.priority.as_deref().is_some_and(|p| !PRIORITIES.contains(&p))
    {
        return Err(AppError::BadRequest("statut ou priorité invalide".into()));
    }
    let assignee_name: Option<String> = match req.assignee_id {
        Some(a) => Some(
            sqlx::query_scalar("SELECT display_name FROM users WHERE id = $1 AND status = 'active' AND role <> 'resident'")
                .bind(a)
                .fetch_optional(&state.db)
                .await?
                .ok_or_else(|| AppError::BadRequest("personne inconnue".into()))?,
        ),
        None => None,
    };
    sqlx::query(
        "UPDATE tickets SET
            title = COALESCE($2, title), body = COALESCE($3, body),
            status = COALESCE($4, status), priority = COALESCE($5, priority),
            assignee_id = COALESCE($6, assignee_id), due_date = COALESCE($7, due_date),
            pin_x = COALESCE($8, pin_x), pin_y = COALESCE($9, pin_y), pin_z = COALESCE($10, pin_z),
            updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(req.title.as_deref().map(str::trim))
    .bind(req.body.as_deref().map(str::trim))
    .bind(&req.status)
    .bind(&req.priority)
    .bind(req.assignee_id)
    .bind(req.due_date)
    .bind(req.pin.map(|p| p[0]))
    .bind(req.pin.map(|p| p[1]))
    .bind(req.pin.map(|p| p[2]))
    .execute(&state.db)
    .await?;
    if let Some(s) = req.status.as_deref().filter(|s| *s != ticket.status) {
        log_event(&state, id, user.id, "status", Some(s)).await?;
    }
    if let Some(p) = req.priority.as_deref().filter(|p| *p != ticket.priority) {
        log_event(&state, id, user.id, "priority", Some(p)).await?;
    }
    if let (Some(a), Some(name)) = (req.assignee_id, assignee_name) {
        if ticket.assignee_id != Some(a) {
            log_event(&state, id, user.id, "assigned", Some(&name)).await?;
        }
    }
    Ok(Json(()))
}

/// « Je m'en charge » : tout copropriétaire peut prendre un sujet libre.
async fn claim(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<()>> {
    user.require(Role::Owner)?;
    let ticket = fetch_visible(&state, &user, id).await?;
    if let Some(name) = ticket.assignee_name.filter(|_| ticket.assignee_id != Some(user.id)) {
        return Err(AppError::BadRequest(format!("{name} s'en charge déjà")));
    }
    let res = sqlx::query(
        "UPDATE tickets SET assignee_id = $2,
            status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END, updated_at = now()
         WHERE id = $1 AND assignee_id IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 1 {
        log_event(&state, id, user.id, "assigned", Some(&user.display_name)).await?;
        if ticket.status == "open" {
            log_event(&state, id, user.id, "status", Some("in_progress")).await?;
        }
    }
    Ok(Json(()))
}

/// Libérer un sujet (la personne en charge, ou le conseil syndical).
async fn unclaim(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>) -> AppResult<Json<()>> {
    let ticket = fetch_visible(&state, &user, id).await?;
    if ticket.assignee_id != Some(user.id) && user.role < Role::Council {
        return Err(AppError::Forbidden);
    }
    let Some(name) = ticket.assignee_name else { return Ok(Json(())) };
    sqlx::query("UPDATE tickets SET assignee_id = NULL, updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(&state.db)
        .await?;
    log_event(&state, id, user.id, "unassigned", Some(&name)).await?;
    Ok(Json(()))
}

async fn insert_comment(state: &AppState, ticket: Uuid, author: Uuid, body: &str, info: bool) -> AppResult<Uuid> {
    let cid = Uuid::new_v4();
    sqlx::query("INSERT INTO ticket_comments (id, ticket_id, author_id, body, is_info) VALUES ($1, $2, $3, $4, $5)")
        .bind(cid)
        .bind(ticket)
        .bind(author)
        .bind(body)
        .bind(info)
        .execute(&state.db)
        .await?;
    sqlx::query("UPDATE tickets SET updated_at = now() WHERE id = $1").bind(ticket).execute(&state.db).await?;
    Ok(cid)
}

#[derive(Deserialize)]
struct NewComment {
    body: String,
    /// Épingler comme information « À savoir » (copropriétaires et plus).
    #[serde(default)]
    info: bool,
    /// Des fichiers suivent (envoyés ensuite sur /attachments?comment=<id>) : le texte peut être vide.
    #[serde(default)]
    files: bool,
}

async fn comment(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<NewComment>) -> AppResult<Json<Uuid>> {
    fetch_visible(&state, &user, id).await?;
    if req.body.trim().is_empty() && !req.files {
        return Err(AppError::BadRequest("message vide".into()));
    }
    if req.info {
        user.require(Role::Owner)?;
    }
    Ok(Json(insert_comment(&state, id, user.id, req.body.trim(), req.info).await?))
}
