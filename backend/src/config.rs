use std::{env, path::PathBuf};

#[derive(Clone, Debug)]
pub struct Config {
    /// Identité de la copropriété (une instance = une copro).
    pub copro: CoproConfig,
    pub database_url: String,
    pub bind_addr: String,
    /// URL publique de l'app, utilisée dans les liens envoyés par email.
    pub public_url: String,
    /// Racine de stockage des fichiers (documents importés et envoyés).
    pub storage_dir: PathBuf,
    /// Build du frontend (SPA) servi en statique, optionnel.
    pub frontend_dir: Option<PathBuf>,
    pub cookie_secure: bool,
    pub admin_email: Option<String>,
    pub admin_name: String,
    pub smtp: Option<SmtpConfig>,
    pub mail_from: String,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct CoproConfig {
    pub name: String,
    pub address: Option<String>,
    /// Bâtiments / escaliers proposés à l'inscription (COPRO_BUILDINGS, séparés par des ";").
    pub buildings: Vec<String>,
    /// RGPD : adresse à laquelle exercer ses droits (PRIVACY_CONTACT, à défaut ADMIN_EMAIL)
    pub privacy_contact: Option<String>,
    /// RGPD : hébergeur et lieu d'hébergement des données (HOSTING_INFO)
    pub hosting: Option<String>,
}

#[derive(Clone, Debug)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
}

fn var(name: &str) -> Option<String> {
    env::var(name).ok().filter(|v| !v.trim().is_empty())
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let public_url = var("PUBLIC_URL").unwrap_or_else(|| "http://localhost:5173".into());
        let smtp = match var("SMTP_HOST") {
            Some(host) => Some(SmtpConfig {
                host,
                port: var("SMTP_PORT").map(|p| p.parse()).transpose()?.unwrap_or(465),
                username: var("SMTP_USERNAME").unwrap_or_default(),
                password: var("SMTP_PASSWORD").unwrap_or_default(),
            }),
            None => None,
        };
        let copro = CoproConfig {
            name: var("COPRO_NAME").unwrap_or_else(|| "Ma copropriété".into()),
            address: var("COPRO_ADDRESS"),
            buildings: var("COPRO_BUILDINGS")
                .map(|b| b.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default(),
            privacy_contact: var("PRIVACY_CONTACT").or_else(|| var("ADMIN_EMAIL")),
            hosting: var("HOSTING_INFO"),
        };
        Ok(Self {
            mail_from: var("MAIL_FROM").unwrap_or_else(|| format!("{} <noreply@localhost>", copro.name)),
            copro,
            database_url: var("DATABASE_URL").ok_or_else(|| anyhow::anyhow!("DATABASE_URL manquant"))?,
            bind_addr: var("BIND_ADDR").unwrap_or_else(|| "127.0.0.1:8080".into()),
            cookie_secure: public_url.starts_with("https://"),
            public_url: public_url.trim_end_matches('/').to_string(),
            storage_dir: var("STORAGE_DIR").unwrap_or_else(|| "../data".into()).into(),
            frontend_dir: var("FRONTEND_DIR").map(PathBuf::from),
            admin_email: var("ADMIN_EMAIL").map(|e| e.to_lowercase()),
            admin_name: var("ADMIN_NAME").unwrap_or_else(|| "Administrateur".into()),
            smtp,
        })
    }
}
