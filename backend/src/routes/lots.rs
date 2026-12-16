//! Lots de la copropriété (état descriptif de division) et rattachement des personnes
//! (propriétaire, locataire, résident).
//!
//! Vie privée : qui habite où n'est pas public. La règle est appliquée ici, côté serveur,
//! par `visible_occupants` : le conseil syndical et les admins voient tout ; les autres membres
//! voient les noms des occupants de leurs propres lots, et seulement « occupé » pour les autres.

use std::collections::{HashMap, HashSet};

use axum::{
    Json, Router,
    extract::{Path, State},
    routing::{delete, get, post},
};
use serde::{Deserialize, Serialize};
use time::Date;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{CurrentUser, Role},
    error::{AppError, AppResult},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/lots", get(list_lots))
        .route("/lots/import", post(import_lots))
        .route("/lots/{id}/occupants", post(add_occupant))
        .route("/lots/{id}/occupants/{user_id}/{relation}", delete(remove_occupant))
}

const KINDS: &[&str] = &["appartement", "cave", "garage", "parking", "autre"];
const RELATIONS: &[&str] = &["owner", "tenant", "resident"];

#[derive(sqlx::FromRow)]
struct LotRow {
    id: Uuid,
    number: String,
    kind: String,
    building: Option<String>,
    stair: Option<String>,
    floor: Option<String>,
    label: String,
    tantiemes: Option<i32>,
    note: Option<String>,
}

#[derive(Clone, Serialize, sqlx::FromRow)]
pub struct Occupant {
    #[serde(skip)]
    lot_id: Uuid,
    user_id: Uuid,
    display_name: String,
    avatar: Option<String>,
    avatar_color: Option<String>,
    relation: String,
    since: Option<Date>,
}

#[derive(Serialize)]
struct LotView {
    id: Uuid,
    number: String,
    kind: String,
    building: Option<String>,
    stair: Option<String>,
    floor: Option<String>,
    label: String,
    tantiemes: Option<i32>,
    note: Option<String>,
    /// au moins une personne rattachée (toujours visible)
    occupied: bool,
    /// le lecteur est lui-même rattaché à ce lot
    mine: bool,
    /// occupants nommés, selon `visible_occupants`
    occupants: Vec<Occupant>,
}

/// Règle de visibilité des occupants d'un lot pour un lecteur donné.
pub fn visible_occupants(viewer: &CurrentUser, occupants: &[Occupant]) -> Vec<Occupant> {
    let mine = occupants.iter().any(|o| o.user_id == viewer.id);
    if viewer.role >= Role::Council || mine { occupants.to_vec() } else { Vec::new() }
}

async fn list_lots(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<LotView>>> {
    let lots = sqlx::query_as::<_, LotRow>(
        "SELECT id, number, kind, building, stair, floor, label, tantiemes, note FROM lots
         ORDER BY (CASE WHEN number ~ '^[0-9]+$' THEN number::int END), number",
    )
    .fetch_all(&state.db)
    .await?;
    let occ = sqlx::query_as::<_, Occupant>(
        "SELECT o.lot_id, o.user_id, u.display_name, u.avatar, u.avatar_color, o.relation, o.since
         FROM lot_occupants o JOIN users u ON u.id = o.user_id
         WHERE u.status = 'active'
         ORDER BY CASE o.relation WHEN 'owner' THEN 0 WHEN 'tenant' THEN 1 ELSE 2 END, u.display_name",
    )
    .fetch_all(&state.db)
    .await?;
    let mut by_lot: HashMap<Uuid, Vec<Occupant>> = HashMap::new();
    for o in occ {
        by_lot.entry(o.lot_id).or_default().push(o);
    }
    let out = lots
        .into_iter()
        .map(|l| {
            let all = by_lot.remove(&l.id).unwrap_or_default();
            LotView {
                occupied: !all.is_empty(),
                mine: all.iter().any(|o| o.user_id == user.id),
                occupants: visible_occupants(&user, &all),
                id: l.id,
                number: l.number,
                kind: l.kind,
                building: l.building,
                stair: l.stair,
                floor: l.floor,
                label: l.label,
                tantiemes: l.tantiemes,
                note: l.note,
            }
        })
        .collect();
    Ok(Json(out))
}

#[derive(Deserialize)]
struct LotIn {
    number: String,
    kind: String,
    building: Option<String>,
    stair: Option<String>,
    floor: Option<String>,
    label: String,
    tantiemes: Option<i32>,
    note: Option<String>,
}

#[derive(Serialize)]
struct ImportResult {
    imported: usize,
}

/// Importe (ou met à jour, par numéro) les lots décrits dans `<STORAGE_DIR>/site/lots.json`.
/// Les rattachements existants sont conservés.
async fn import_lots(State(state): State<AppState>, user: CurrentUser) -> AppResult<Json<ImportResult>> {
    user.require(Role::Admin)?;
    let path = state.cfg.storage_dir.join("site").join("lots.json");
    let bytes = tokio::fs::read(&path).await.map_err(|_| AppError::BadRequest("fichier site/lots.json introuvable".into()))?;
    let lots: Vec<LotIn> = serde_json::from_slice(&bytes).map_err(|e| AppError::BadRequest(format!("lots.json invalide : {e}")))?;
    let mut seen = HashSet::new();
    for l in &lots {
        if !KINDS.contains(&l.kind.as_str()) {
            return Err(AppError::BadRequest(format!("lot {} : type « {} » inconnu", l.number, l.kind)));
        }
        if !seen.insert(l.number.trim().to_string()) {
            return Err(AppError::BadRequest(format!("lot {} en double", l.number)));
        }
    }
    let mut tx = state.db.begin().await?;
    for l in &lots {
        sqlx::query(
            "INSERT INTO lots (id, number, kind, building, stair, floor, label, tantiemes, note)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (number) DO UPDATE SET kind = $3, building = $4, stair = $5, floor = $6,
               label = $7, tantiemes = $8, note = $9",
        )
        .bind(Uuid::new_v4())
        .bind(l.number.trim())
        .bind(&l.kind)
        .bind(&l.building)
        .bind(&l.stair)
        .bind(&l.floor)
        .bind(l.label.trim())
        .bind(l.tantiemes)
        .bind(&l.note)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Json(ImportResult { imported: lots.len() }))
}

#[derive(Deserialize)]
struct NewOccupant {
    user_id: Uuid,
    relation: String,
    since: Option<Date>,
}

async fn add_occupant(State(state): State<AppState>, user: CurrentUser, Path(id): Path<Uuid>, Json(req): Json<NewOccupant>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    if !RELATIONS.contains(&req.relation.as_str()) {
        return Err(AppError::BadRequest("relation invalide".into()));
    }
    sqlx::query(
        "INSERT INTO lot_occupants (lot_id, user_id, relation, since) VALUES ($1, $2, $3, $4)
         ON CONFLICT (lot_id, user_id, relation) DO UPDATE SET since = $4",
    )
    .bind(id)
    .bind(req.user_id)
    .bind(&req.relation)
    .bind(req.since)
    .execute(&state.db)
    .await?;
    Ok(Json(()))
}

async fn remove_occupant(State(state): State<AppState>, user: CurrentUser, Path((id, user_id, relation)): Path<(Uuid, Uuid, String)>) -> AppResult<Json<()>> {
    user.require(Role::Council)?;
    sqlx::query("DELETE FROM lot_occupants WHERE lot_id = $1 AND user_id = $2 AND relation = $3")
        .bind(id)
        .bind(user_id)
        .bind(relation)
        .execute(&state.db)
        .await?;
    Ok(Json(()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(role: Role) -> CurrentUser {
        CurrentUser {
            id: Uuid::new_v4(),
            email: None,
            phone: None,
            display_name: "x".into(),
            role,
            building: None,
            apartment: None,
            avatar: None,
            avatar_color: None,
        }
    }
    fn occ(id: Uuid) -> Occupant {
        Occupant { lot_id: Uuid::nil(), user_id: id, display_name: "y".into(), avatar: None, avatar_color: None, relation: "owner".into(), since: None }
    }

    #[test]
    fn visibilite_des_occupants() {
        let other = occ(Uuid::new_v4());
        // un membre ne voit pas les noms des occupants d'un lot qui n'est pas le sien
        assert!(visible_occupants(&user(Role::Owner), &[other.clone()]).is_empty());
        assert!(visible_occupants(&user(Role::Resident), &[other.clone()]).is_empty());
        // il voit ceux de son propre lot (co-occupants compris)
        let me = user(Role::Resident);
        assert_eq!(visible_occupants(&me, &[occ(me.id), other.clone()]).len(), 2);
        // le conseil syndical et les admins voient tout
        assert_eq!(visible_occupants(&user(Role::Council), &[other.clone()]).len(), 1);
        assert_eq!(visible_occupants(&user(Role::Admin), &[other]).len(), 1);
    }
}
