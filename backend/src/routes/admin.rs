use axum::{Json, Router, extract::{Path, State}, routing::{get, patch}};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role, new_invite_code},
    error::{AppError, AppResult},
    routes::auth::send_login_link,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin/users", get(list_users))
        .route("/admin/users/{id}", patch(update_user))
        .route("/admin/invites", get(list_invites).post(create_invite))
        .route("/admin/invites/{code}", patch(update_invite))
}

#[derive(Serialize, sqlx::FromRow)]
struct UserRow {
    id: Uuid,
    email: Option<String>,
    phone: Option<String>,
    display_name: String,
    role: String,
    status: String,
    building: Option<String>,
    apartment: Option<String>,
    requested_lot: Option<String>,
    requested_relation: Option<String>,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

/// Le conseil syndical peut voir et valider les inscriptions ; seuls les admins changent les rôles élevés.
async fn list_users(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<UserRow>>> {
    user.require(Role::Council)?;
    let rows = sqlx::query_as::<_, UserRow>(
        "SELECT id, email, phone, display_name, role, status, building, apartment, requested_lot, requested_relation, created_at
         FROM users ORDER BY (status = 'pending') DESC, display_name",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
struct UpdateUser {
    role: Option<String>,
    status: Option<String>,
    /// à la validation : rattacher la personne à un lot (propriétaire / locataire / résident)
    lot_id: Option<Uuid>,
    relation: Option<String>,
}

async fn update_user(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<UpdateUser>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    if let Some(role) = req.role.as_deref() {
        let role = Role::parse(role).ok_or_else(|| AppError::BadRequest("rôle invalide".into()))?;
        if role >= Role::Council && user.role < Role::Admin {
            return Err(AppError::Forbidden);
        }
    }
    if req.status.as_deref().is_some_and(|s| !["pending", "active", "disabled"].contains(&s)) {
        return Err(AppError::BadRequest("statut invalide".into()));
    }
    let (was_pending, email, name): (bool, Option<String>, String) = sqlx::query_as(
        "SELECT status = 'pending', email, display_name FROM users WHERE id = $1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    sqlx::query("UPDATE users SET role = COALESCE($2, role), status = COALESCE($3, status) WHERE id = $1")
        .bind(id)
        .bind(&req.role)
        .bind(&req.status)
        .execute(&state.db)
        .await?;
    if let Some(lot_id) = req.lot_id {
        let relation = req.relation.as_deref().unwrap_or("resident");
        if !["owner", "tenant", "resident"].contains(&relation) {
            return Err(AppError::BadRequest("relation invalide".into()));
        }
        sqlx::query("INSERT INTO lot_occupants (lot_id, user_id, relation) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING")
            .bind(lot_id)
            .bind(id)
            .bind(relation)
            .execute(&state.db)
            .await?;
    }
    if req.status.as_deref() == Some("disabled") {
        sqlx::query("DELETE FROM sessions WHERE user_id = $1").bind(id).execute(&state.db).await?;
    }
    // Inscription validée : on envoie directement le lien de connexion.
    if was_pending && req.status.as_deref() == Some("active") {
        if let Some(email) = email {
            send_login_link(&state, id, &email, &name).await?;
        }
    }
    Ok(Json(()))
}

#[derive(Serialize, sqlx::FromRow)]
struct Invite {
    code: String,
    label: String,
    role: String,
    auto_approve: bool,
    active: bool,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
}

async fn list_invites(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<Invite>>> {
    user.require(Role::Council)?;
    Ok(Json(
        sqlx::query_as::<_, Invite>(
            "SELECT code, label, role, auto_approve, active, created_at FROM invite_codes ORDER BY created_at DESC",
        )
        .fetch_all(&state.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct NewInvite {
    label: String,
    role: String,
}

async fn create_invite(State(state): State<AppState>, user: CurrentUser, Json(req): Json<NewInvite>) -> AppResult<Json<String>> {
    user.require(Role::Council)?;
    if !["owner", "resident"].contains(&req.role.as_str()) {
        return Err(AppError::BadRequest("rôle invalide".into()));
    }
    let code = new_invite_code();
    sqlx::query("INSERT INTO invite_codes (code, label, role, auto_approve, created_by) VALUES ($1, $2, $3, $4, $5)")
        .bind(&code)
        .bind(req.label.trim())
        .bind(&req.role)
        .bind(false) // toute inscription passe par la validation d'un administrateur
        .bind(user.id)
        .execute(&state.db)
        .await?;
    Ok(Json(code))
}

#[derive(Deserialize)]
struct UpdateInvite {
    active: Option<bool>,
    auto_approve: Option<bool>,
}

async fn update_invite(State(state): State<AppState>, user: CurrentUser, Path(code): Path<String>, Json(req): Json<UpdateInvite>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    sqlx::query("UPDATE invite_codes SET active = COALESCE($2, active), auto_approve = COALESCE($3, auto_approve) WHERE code = $1")
        .bind(code)
        .bind(req.active)
        .bind(req.auto_approve)
        .execute(&state.db)
        .await?;
    Ok(Json(()))
}
