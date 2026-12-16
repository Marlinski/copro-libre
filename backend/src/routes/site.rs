use axum::{
    Router,
    extract::{Path, State},
    http::header,
    response::{IntoResponse, Response},
    routing::get,
};

use crate::{
    AppState,
    auth::CurrentUser,
    error::{AppError, AppResult},
};

/// Maquette de la copropriété générée par `scripts/site-from-opendata.py` dans `<STORAGE_DIR>/site/`.
/// Réservée aux membres connectés (résidents compris : ils signalent des problèmes sur la maquette).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/site", get(site))
        .route("/site/ortho.jpg", get(ortho))
        .route("/site/cover.jpg", get(cover))
        .route("/site/model/{file}", get(model))
}

async fn read(state: &AppState, name: &str) -> AppResult<Vec<u8>> {
    tokio::fs::read(state.cfg.storage_dir.join("site").join(name)).await.map_err(|_| AppError::NotFound)
}

async fn site(State(state): State<AppState>, _user: CurrentUser) -> AppResult<Response> {
    let json = read(&state, "site.json").await?;
    Ok(([(header::CONTENT_TYPE, "application/json")], json).into_response())
}

async fn ortho(State(state): State<AppState>, _user: CurrentUser) -> AppResult<Response> {
    let bytes = read(&state, "ortho.jpg").await?;
    Ok(([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "private, max-age=86400")], bytes).into_response())
}

/// Maquette 3D décrite en JSON (`maquette.json`) et ses textures (extraits de photos).
/// Seuls des noms simples avec une extension connue sont servis (pas de parcours de répertoire).
async fn model(State(state): State<AppState>, _user: CurrentUser, Path(file): Path<String>) -> AppResult<Response> {
    let ok_name = !file.is_empty() && file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) && !file.starts_with('.');
    let ctype = match file.rsplit_once('.').map(|(_, e)| e) {
        Some("json") => "application/json",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => return Err(AppError::NotFound),
    };
    if !ok_name {
        return Err(AppError::NotFound);
    }
    let bytes = read(&state, &file).await?;
    // la description JSON est souvent retouchée : toujours revalider
    let cache = if ctype == "application/json" { "private, no-cache" } else { "private, max-age=86400" };
    Ok(([(header::CONTENT_TYPE, ctype), (header::CACHE_CONTROL, cache)], bytes).into_response())
}

/// Image d'aperçu publique (`cover.jpg`) : affichée par WhatsApp & co. sous un lien d'invitation.
/// Sans session, et volontairement anodine (une photo de façade, pas de données de la copro).
pub async fn cover(State(state): State<AppState>) -> AppResult<Response> {
    let bytes = read(&state, "cover.jpg").await?;
    Ok(([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "public, max-age=86400")], bytes).into_response())
}
