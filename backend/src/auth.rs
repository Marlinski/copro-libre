use axum::{extract::FromRequestParts, http::request::Parts};
use axum_extra::extract::CookieJar;
use rand::RngCore;
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{AppState, error::AppError};

pub const SESSION_COOKIE: &str = "copro_session";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
pub enum Role {
    // L'ordre compte : chaque rôle inclut les droits des précédents.
    Resident,
    Owner,
    Council,
    Admin,
}

impl Role {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "resident" => Role::Resident,
            "owner" => Role::Owner,
            "council" => Role::Council,
            "admin" => Role::Admin,
            _ => return None,
        })
    }

    /// Audiences visibles pour ce rôle (annonces, tickets).
    pub fn audiences(self) -> &'static [&'static str] {
        match self {
            Role::Resident => &["all"],
            Role::Owner => &["all", "owners"],
            Role::Council | Role::Admin => &["all", "owners", "council"],
        }
    }

    pub fn can_see_audience(self, audience: &str) -> bool {
        self.audiences().contains(&audience)
    }
}

/// Utilisateur authentifié et actif, extrait du cookie de session.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct CurrentUser {
    pub id: Uuid,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub display_name: String,
    pub role: Role,
    pub building: Option<String>,
    pub apartment: Option<String>,
    pub avatar: Option<String>,
    pub avatar_color: Option<String>,
}

impl CurrentUser {
    pub fn require(&self, min: Role) -> Result<(), AppError> {
        if self.role >= min { Ok(()) } else { Err(AppError::Forbidden) }
    }
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar.get(SESSION_COOKIE).ok_or(AppError::Unauthorized)?.value().to_owned();
        sqlx::query_as::<_, CurrentUser>(
            "SELECT u.id, u.email, u.phone, u.display_name, u.role, u.building, u.apartment, u.avatar, u.avatar_color
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'",
        )
        .bind(hash_token(&token))
        .fetch_optional(&state.db)
        .await?
        .ok_or(AppError::Unauthorized)
    }
}

pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

/// Code court pour les QR codes d'invitation (sans caractères ambigus).
pub fn new_invite_code() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    (0..10).map(|_| ALPHABET[(rng.next_u32() as usize) % ALPHABET.len()] as char).collect()
}
