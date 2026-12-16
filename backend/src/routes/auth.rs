use axum::{Json, Router, extract::{Path, State}, routing::{get, post}};
use axum_extra::extract::{CookieJar, cookie::{Cookie, SameSite}};
use serde::Deserialize;
use serde_json::{Value, json};
use time::Duration;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, SESSION_COOKIE, hash_token, new_token},
    error::{AppError, AppResult},
};

const LOGIN_TOKEN_TTL: Duration = Duration::minutes(20);
const SESSION_TTL: Duration = Duration::days(60);

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/request", post(request_link))
        .route("/auth/verify", post(verify))
        .route("/auth/logout", post(logout))
        .route("/me", get(me))
        .route("/join/{code}", get(join_info))
        .route("/join", post(join))
}

/// Crée un jeton de connexion et envoie le lien par email.
pub async fn send_login_link(state: &AppState, user_id: Uuid, email: &str, name: &str) -> AppResult<()> {
    let token = new_token();
    sqlx::query("INSERT INTO login_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3)")
        .bind(hash_token(&token))
        .bind(user_id)
        .bind(LOGIN_TOKEN_TTL)
        .execute(&state.db)
        .await?;
    let link = format!("{}/connexion/verifier?token={token}", state.cfg.public_url);
    let copro = &state.cfg.copro.name;
    let body = format!(
        "Bonjour {name},\n\nVoici votre lien de connexion à l'espace {copro} \
         (valable 20 minutes, utilisable une seule fois) :\n\n{link}\n\n\
         Si vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message."
    );
    state.mailer.send(email, &format!("Votre lien de connexion — {copro}"), &body).await?;
    Ok(())
}

#[derive(Deserialize)]
struct RequestLink {
    email: String,
}

/// Répond toujours la même chose, pour ne pas révéler quels emails existent.
async fn request_link(State(state): State<AppState>, Json(req): Json<RequestLink>) -> AppResult<Json<Value>> {
    let email = req.email.trim().to_lowercase();
    let user: Option<(Uuid, String)> =
        sqlx::query_as("SELECT id, display_name FROM users WHERE email = $1 AND status = 'active'")
            .bind(&email)
            .fetch_optional(&state.db)
            .await?;
    if let Some((id, name)) = user {
        send_login_link(&state, id, &email, &name).await?;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct Verify {
    token: String,
}

async fn verify(State(state): State<AppState>, jar: CookieJar, Json(req): Json<Verify>) -> AppResult<(CookieJar, Json<Value>)> {
    let user_id: Uuid = sqlx::query_scalar(
        "UPDATE login_tokens SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
         RETURNING user_id",
    )
    .bind(hash_token(req.token.trim()))
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::BadRequest("lien invalide ou expiré".into()))?;

    let session = new_token();
    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3)")
        .bind(hash_token(&session))
        .bind(user_id)
        .bind(SESSION_TTL)
        .execute(&state.db)
        .await?;

    let cookie = Cookie::build((SESSION_COOKIE, session))
        .path("/")
        .http_only(true)
        .secure(state.cfg.cookie_secure)
        .same_site(SameSite::Lax)
        .max_age(SESSION_TTL)
        .build();
    Ok((jar.add(cookie), Json(json!({ "ok": true }))))
}

async fn logout(State(state): State<AppState>, jar: CookieJar) -> AppResult<(CookieJar, Json<Value>)> {
    if let Some(c) = jar.get(SESSION_COOKIE) {
        sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(hash_token(c.value()))
            .execute(&state.db)
            .await?;
    }
    Ok((jar.remove(Cookie::build(SESSION_COOKIE).path("/")), Json(json!({ "ok": true }))))
}

async fn me(user: CurrentUser) -> Json<CurrentUser> {
    Json(user)
}

/// Infos publiques d'un code d'invitation (page ouverte par le QR code).
async fn join_info(State(state): State<AppState>, Path(code): Path<String>) -> AppResult<Json<Value>> {
    let (label, role): (String, String) =
        sqlx::query_as("SELECT label, role FROM invite_codes WHERE code = $1 AND active")
            .bind(code.trim().to_uppercase())
            .fetch_optional(&state.db)
            .await?
            .ok_or(AppError::NotFound)?;
    Ok(Json(json!({ "label": label, "role": role })))
}

#[derive(Deserialize)]
struct Join {
    code: String,
    email: String,
    phone: Option<String>,
    display_name: String,
    building: Option<String>,
    apartment: Option<String>,
    consent: bool,
}

async fn join(State(state): State<AppState>, Json(req): Json<Join>) -> AppResult<Json<Value>> {
    if !req.consent {
        return Err(AppError::BadRequest("le consentement est nécessaire pour créer un compte".into()));
    }
    let email = req.email.trim().to_lowercase();
    let name = req.display_name.trim();
    if !email.contains('@') || name.is_empty() {
        return Err(AppError::BadRequest("email et nom sont obligatoires".into()));
    }
    let (role, auto_approve): (String, bool) =
        sqlx::query_as("SELECT role, auto_approve FROM invite_codes WHERE code = $1 AND active")
            .bind(req.code.trim().to_uppercase())
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::BadRequest("code d'invitation invalide".into()))?;

    let status = if auto_approve { "active" } else { "pending" };
    let id = Uuid::new_v4();
    let inserted = sqlx::query(
        "INSERT INTO users (id, email, phone, display_name, role, status, building, apartment, consent_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT (email) DO NOTHING",
    )
    .bind(id)
    .bind(&email)
    .bind(req.phone.as_deref().map(str::trim).filter(|p| !p.is_empty()))
    .bind(name)
    .bind(&role)
    .bind(status)
    .bind(req.building.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(req.apartment.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .execute(&state.db)
    .await?
    .rows_affected()
        == 1;

    if inserted && auto_approve {
        send_login_link(&state, id, &email, name).await?;
    }
    // Même réponse si l'email existait déjà (pas d'énumération des comptes).
    Ok(Json(json!({ "ok": true, "pending": !auto_approve })))
}
