use axum::{Json, Router, extract::{Path, State}, routing::{get, post}};
use axum_extra::extract::{CookieJar, cookie::{Cookie, SameSite}};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use time::Duration;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, SESSION_COOKIE, hash_token, new_token},
    error::{AppError, AppResult},
};

const LOGIN_TOKEN_TTL: Duration = Duration::minutes(20);
/// Session longue : on ne redemande pas de se connecter (déconnexion possible, révoquée si le compte est désactivé).
const SESSION_TTL: Duration = Duration::days(365);
/// Essais permis pour le code à 6 chiffres avant qu'il ne soit invalidé.
const MAX_CODE_ATTEMPTS: i32 = 5;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/request", post(request_link))
        .route("/auth/device-link", post(device_link))
        .route("/auth/verify", post(verify))
        .route("/auth/code", post(verify_code))
        .route("/auth/logout", post(logout))
        .route("/me", get(me).patch(update_me).delete(delete_me))
        .route("/me/export", get(export_me))
        .route("/people", get(people))
        .route("/join/{code}", get(join_info))
        .route("/join", post(join))
}

/// Crée un jeton de connexion et envoie le lien par email.
pub async fn send_login_link(state: &AppState, user_id: Uuid, email: &str, name: &str) -> AppResult<()> {
    let token = new_token();
    let code = login_code();
    sqlx::query("INSERT INTO login_tokens (token_hash, user_id, expires_at, code_hash) VALUES ($1, $2, now() + $3, $4)")
        .bind(hash_token(&token))
        .bind(user_id)
        .bind(LOGIN_TOKEN_TTL)
        .bind(hash_token(&format!("{user_id}:{code}")))
        .execute(&state.db)
        .await?;
    let link = format!("{}/connexion/verifier?token={token}", state.cfg.public_url);
    let copro = &state.cfg.copro.name;
    let body = format!(
        "Bonjour {name},\n\n\
         Votre code de connexion à l'espace {copro} : {code}\n\n\
         Ou cliquez sur ce lien :\n{link}\n\n\
         Le code et le lien sont valables 20 minutes et ne servent qu'une fois. \
         Une fois connecté, vous le restez sur cet appareil.\n\n\
         Si vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message."
    );
    state.mailer.send(email, &format!("{code} — votre code de connexion ({copro})"), &body).await?;
    Ok(())
}

/// Code à 6 chiffres (000000–999999), tiré au hasard.
fn login_code() -> String {
    use rand::Rng;
    format!("{:06}", rand::thread_rng().gen_range(0..1_000_000))
}

/// Ouvre une session et pose le cookie.
async fn open_session(state: &AppState, jar: CookieJar, user_id: Uuid) -> AppResult<(CookieJar, Json<Value>)> {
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

#[derive(Deserialize)]
struct VerifyCode {
    email: String,
    code: String,
}

/// Connexion avec le code à 6 chiffres reçu par email (pratique sur téléphone : pas besoin d'ouvrir le lien).
async fn verify_code(State(state): State<AppState>, jar: CookieJar, Json(req): Json<VerifyCode>) -> AppResult<(CookieJar, Json<Value>)> {
    let bad = || AppError::BadRequest("code incorrect ou expiré".into());
    let email = req.email.trim().to_lowercase();
    let code: String = req.code.chars().filter(|c| c.is_ascii_digit()).collect();
    if code.len() != 6 {
        return Err(bad());
    }
    let user_id: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1 AND status = 'active'")
        .bind(&email)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(bad)?;
    // Dernier code valide de cette personne ; chaque essai compte, même réussi.
    let row: Option<(String, Option<String>, i32)> = sqlx::query_as(
        "UPDATE login_tokens SET attempts = attempts + 1
         WHERE token_hash = (SELECT token_hash FROM login_tokens
                             WHERE user_id = $1 AND used_at IS NULL AND expires_at > now() AND code_hash IS NOT NULL
                             ORDER BY created_at DESC LIMIT 1)
         RETURNING token_hash, code_hash, attempts",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?;
    let (token_hash, code_hash, attempts) = row.ok_or_else(bad)?;
    if attempts > MAX_CODE_ATTEMPTS || code_hash.as_deref() != Some(hash_token(&format!("{user_id}:{code}")).as_str()) {
        if attempts >= MAX_CODE_ATTEMPTS {
            sqlx::query("UPDATE login_tokens SET used_at = now() WHERE token_hash = $1").bind(&token_hash).execute(&state.db).await?;
        }
        return Err(bad());
    }
    sqlx::query("UPDATE login_tokens SET used_at = now() WHERE token_hash = $1").bind(&token_hash).execute(&state.db).await?;
    open_session(&state, jar, user_id).await
}

/// Lien de connexion pour un autre appareil de l'utilisateur déjà connecté (affiché en QR code),
/// à usage unique et valable 10 minutes : pas besoin d'email pour se connecter sur son téléphone.
async fn device_link(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Value>> {
    let token = new_token();
    sqlx::query("INSERT INTO login_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '10 minutes')")
        .bind(hash_token(&token))
        .bind(user.id)
        .execute(&state.db)
        .await?;
    let url = format!("{}/connexion/verifier?token={token}", state.cfg.public_url);
    Ok(Json(json!({ "url": url, "expires_in": 600 })))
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

    open_session(&state, jar, user_id).await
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
    // Logements proposés à l'inscription (numéro et nature seulement, jamais les occupants)
    let lots: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_agg(jsonb_build_object('number', number, 'label', label, 'floor', floor, 'stair', stair)
                ORDER BY stair NULLS FIRST, length(number), number), '[]')
         FROM lots WHERE kind = 'appartement'",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(Json(json!({ "label": label, "role": role, "lots": lots })))
}

#[derive(Deserialize)]
struct Join {
    code: String,
    email: String,
    phone: Option<String>,
    display_name: String,
    building: Option<String>,
    apartment: Option<String>,
    /// numéro de lot indiqué par la personne (facultatif), et sa relation au lot
    lot: Option<String>,
    relation: Option<String>,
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
    let relation = req.relation.as_deref().filter(|r| ["owner", "tenant", "resident"].contains(r));
    let role: String =
        sqlx::query_scalar("SELECT role FROM invite_codes WHERE code = $1 AND active")
            .bind(req.code.trim().to_uppercase())
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::BadRequest("code d'invitation invalide".into()))?;

    // Toute inscription est validée par un administrateur (et rattachée à son logement à ce moment-là).
    // Le rôle suit la relation déclarée : seul un propriétaire obtient l'accès aux documents,
    // même s'il est arrivé par le lien des copropriétaires (l'administrateur valide ensuite).
    let role = match relation {
        Some("owner") => "owner".to_string(),
        Some(_) => "resident".to_string(),
        None => role,
    };
    let id = Uuid::new_v4();
    let inserted = sqlx::query(
        "INSERT INTO users (id, email, phone, display_name, role, status, building, apartment, consent_at, requested_lot, requested_relation)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, now(), $8, $9)
         ON CONFLICT (email) DO NOTHING",
    )
    .bind(id)
    .bind(&email)
    .bind(req.phone.as_deref().map(str::trim).filter(|p| !p.is_empty()))
    .bind(name)
    .bind(&role)
    .bind(req.building.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(req.apartment.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(req.lot.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(relation)
    .execute(&state.db)
    .await?
    .rows_affected()
        == 1;

    if inserted {
        notify_admins_of_signup(&state, name).await;
    }
    // Même réponse si l'email existait déjà (pas d'énumération des comptes).
    Ok(Json(json!({ "ok": true, "pending": true })))
}

/// Prévient les administrateurs qu'une inscription attend leur validation (sans bloquer l'inscription si l'envoi échoue).
async fn notify_admins_of_signup(state: &AppState, name: &str) {
    let admins: Vec<String> = sqlx::query_scalar("SELECT email FROM users WHERE role = 'admin' AND status = 'active' AND email IS NOT NULL")
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    let copro = &state.cfg.copro.name;
    let body = format!(
        "Bonjour,\n\n{name} demande à rejoindre l'espace {copro}.\n\n\
         Vérifiez qu'il s'agit bien d'un habitant, rattachez-le à son logement et validez :\n{}/admin\n",
        state.cfg.public_url
    );
    for a in admins {
        if let Err(e) = state.mailer.send(&a, &format!("Inscription à valider — {name}"), &body).await {
            tracing::warn!("notification admin non envoyée : {e}");
        }
    }
}

const AVATAR_COLORS: &[&str] = &["sun", "green", "sky", "brick", "plum", "sand", "mint", "rose"];

#[derive(Deserialize)]
struct UpdateMe {
    display_name: Option<String>,
    /// "" ou null = initiales ; "doodle" ; "emoji:<un emoji>"
    avatar: Option<String>,
    avatar_color: Option<String>,
}

/// Chacun modifie son nom affiché et sa bouille.
async fn update_me(State(state): State<AppState>, user: CurrentUser, Json(req): Json<UpdateMe>) -> AppResult<Json<Value>> {
    if let Some(n) = &req.display_name {
        if n.trim().is_empty() || n.trim().chars().count() > 60 {
            return Err(AppError::BadRequest("nom invalide".into()));
        }
    }
    let avatar = match req.avatar.as_deref().map(str::trim) {
        None => user.avatar.clone(),
        Some("") => None,
        Some("doodle") => Some("doodle".to_string()),
        Some(a) if a.starts_with("emoji:") && (1..=4).contains(&a[6..].chars().count()) => Some(a.to_string()),
        Some(_) => return Err(AppError::BadRequest("avatar invalide".into())),
    };
    let color = match req.avatar_color.as_deref() {
        None => user.avatar_color.clone(),
        Some("") => None,
        Some(c) if AVATAR_COLORS.contains(&c) => Some(c.to_string()),
        Some(_) => return Err(AppError::BadRequest("couleur invalide".into())),
    };
    sqlx::query("UPDATE users SET display_name = COALESCE($2, display_name), avatar = $3, avatar_color = $4 WHERE id = $1")
        .bind(user.id)
        .bind(req.display_name.as_deref().map(str::trim))
        .bind(avatar)
        .bind(color)
        .execute(&state.db)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Serialize, sqlx::FromRow)]
struct PersonRow {
    id: Uuid,
    display_name: String,
    avatar: Option<String>,
    avatar_color: Option<String>,
}

/// Bouilles des membres actifs (sans coordonnées) pour afficher les avatars partout.
async fn people(State(state): State<AppState>, _user: CurrentUser) -> AppResult<Json<Vec<PersonRow>>> {
    Ok(Json(
        sqlx::query_as::<_, PersonRow>("SELECT id, display_name, avatar, avatar_color FROM users WHERE status = 'active'")
            .fetch_all(&state.db)
            .await?,
    ))
}

/// RGPD (droit d'accès / portabilité) : toutes les données liées à la personne, en JSON.
async fn export_me(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Value>> {
    let profile: Value = sqlx::query_scalar(
        "SELECT to_jsonb(u) - 'id' FROM (SELECT email, phone, display_name, role, status, building, apartment,
                consent_at, created_at, avatar, avatar_color FROM users WHERE id = $1) u",
    )
    .bind(user.id)
    .fetch_one(&state.db)
    .await?;
    let lots: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_agg(jsonb_build_object('lot', l.number, 'libelle', l.label, 'relation', o.relation, 'depuis', o.since)), '[]')
         FROM lot_occupants o JOIN lots l ON l.id = o.lot_id WHERE o.user_id = $1",
    )
    .bind(user.id)
    .fetch_one(&state.db)
    .await?;
    let tickets: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_agg(jsonb_build_object('titre', title, 'texte', body, 'cree_le', created_at)), '[]')
         FROM tickets WHERE created_by = $1",
    )
    .bind(user.id)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(json!({ "profil": profile, "lots": lots, "sujets_crees": tickets })))
}

/// RGPD (droit à l'effacement) : le compte est anonymisé ; les sujets et messages restent
/// pour l'historique de la copropriété, signés « Ancien membre ».
async fn delete_me(State(state): State<AppState>, jar: CookieJar, user: CurrentUser) -> AppResult<(CookieJar, Json<Value>)> {
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM lot_occupants WHERE user_id = $1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = $1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM login_tokens WHERE user_id = $1").bind(user.id).execute(&mut *tx).await?;
    sqlx::query(
        "UPDATE users SET email = NULL, phone = 'supprimé-' || id::text, display_name = 'Ancien membre', status = 'disabled',
                building = NULL, apartment = NULL, avatar = NULL, avatar_color = NULL, requested_lot = NULL, requested_relation = NULL
         WHERE id = $1",
    )
    .bind(user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((jar.remove(Cookie::build(SESSION_COOKIE).path("/")), Json(json!({ "ok": true }))))
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Lien d'invitation court à partager (groupe WhatsApp, email…) : `/i/<code>`.
/// Renvoie une petite page avec les balises Open Graph (aperçu du lien : nom de la copro,
/// explication, photo) puis redirige aussitôt vers le formulaire `/rejoindre?code=…`.
pub async fn invite_page(State(state): State<AppState>, Path(code): Path<String>) -> axum::response::Html<String> {
    let code: String = code.trim().to_uppercase().chars().filter(|c| c.is_ascii_alphanumeric()).take(32).collect();
    let role: Option<String> = sqlx::query_scalar("SELECT role FROM invite_codes WHERE code = $1 AND active")
        .bind(&code)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    let copro = &state.cfg.copro;
    let public = &state.cfg.public_url;
    let who = if role.as_deref() == Some("owner") { "des copropriétaires" } else { "des habitants" };
    let title = format!("Rejoindre l'espace {who} — {}", copro.name);
    let mut desc = String::new();
    if let Some(a) = &copro.address {
        desc.push_str(a);
        desc.push_str(" · ");
    }
    desc.push_str("Signaler un problème, suivre les sujets avec le syndic, retrouver les documents de la copropriété. Inscription en une minute, validée par le conseil syndical.");
    let image = if state.cfg.storage_dir.join("site").join("cover.jpg").exists() {
        format!(r#"<meta property="og:image" content="{public}/api/site/cover.jpg" /><meta name="twitter:card" content="summary_large_image" />"#)
    } else {
        String::new()
    };
    let target = format!("/rejoindre?code={code}");
    let (t, d) = (html_escape(&title), html_escape(&desc));
    axum::response::Html(format!(
        r#"<!doctype html><html lang="fr"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{t}</title>
<meta name="description" content="{d}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="{name}" />
<meta property="og:title" content="{t}" />
<meta property="og:description" content="{d}" />
<meta property="og:url" content="{public}/i/{code}" />
{image}
<meta http-equiv="refresh" content="0;url={target}" />
</head><body><script>location.replace({target_js})</script>
<p><a href="{target}">{t}</a></p></body></html>"#,
        name = html_escape(&copro.name),
        target_js = serde_json::to_string(&target).unwrap_or_default(),
    ))
}
