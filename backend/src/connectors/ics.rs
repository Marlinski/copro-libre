//! Connecteur extranet ICS (logiciel utilisé par de nombreux syndics : extranet*.ics.fr).
//!
//! Import dans la table `documents` des fichiers synchronisés depuis l'extranet.
//! Lit `<STORAGE_DIR>/syndic/manifest.json` (produit par la synchro) et enregistre
//! uniquement la section "immeuble" : les documents personnels ("perso") du compte
//! utilisé pour la synchro ne doivent jamais être partagés avec les autres.

use std::collections::BTreeMap;

use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::Config;

#[derive(Deserialize)]
struct Entry {
    section: String,
    sha256: String,
    size: i64,
    content_type: String,
}

pub async fn run(db: &PgPool, cfg: &Config) -> anyhow::Result<()> {
    let manifest_path = cfg.storage_dir.join("syndic/manifest.json");
    let manifest: BTreeMap<String, Entry> = serde_json::from_slice(&tokio::fs::read(&manifest_path).await?)?;

    let (mut added, mut updated, mut skipped) = (0, 0, 0);
    for (rel, e) in manifest {
        if e.section != "immeuble" {
            skipped += 1;
            continue;
        }
        let (folder, file) = rel.rsplit_once('/').unwrap_or(("", &rel));
        let folder = folder.trim_start_matches("immeuble/").trim_start_matches("immeuble");
        let title = file.to_string();
        let content_type = e.content_type.split(';').next().unwrap_or("application/octet-stream").trim();
        // Certains PDF arrivent en octet-stream : on corrige d'après l'extension.
        let content_type = if content_type == "application/octet-stream" && title.to_lowercase().ends_with(".pdf") {
            "application/pdf"
        } else {
            content_type
        };

        let res: (bool,) = sqlx::query_as(
            "INSERT INTO documents (id, title, folder, visibility, source, source_ref, storage_path, sha256, size_bytes, content_type)
             VALUES ($1, $2, $3, 'owners', 'syndic', $4, $5, $6, $7, $8)
             ON CONFLICT (source, source_ref) DO UPDATE
               SET sha256 = EXCLUDED.sha256, size_bytes = EXCLUDED.size_bytes, content_type = EXCLUDED.content_type
             RETURNING (xmax = 0)",
        )
        .bind(Uuid::new_v4())
        .bind(&title)
        .bind(folder)
        .bind(&rel)
        .bind(format!("syndic/{rel}"))
        .bind(&e.sha256)
        .bind(e.size)
        .bind(content_type)
        .fetch_one(db)
        .await?;
        if res.0 { added += 1 } else { updated += 1 }
    }
    tracing::info!(added, updated, skipped, "import ICS terminé");
    Ok(())
}
