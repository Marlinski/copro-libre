# copro-libre

L'app de **votre** copropriété, auto-hébergée : communication entre voisins, signalements, suivi du syndic,
documents. Une instance = une copropriété.

- **Copropriétaires** : documents de la copro (synchronisés depuis l'extranet du syndic), suivi des sujets avec le syndic, projets.
- **Locataires / résidents** : annonces, signalements (fuite, ampoule, porte…) et discussions — aucun accès aux documents.
- **Conseil syndical** : coordination, validation des inscriptions, QR codes d'invitation à afficher dans le hall.

Stack : backend **Rust** (Axum, SQLx, PostgreSQL), frontend **SvelteKit** en SPA, déploiement **docker-compose** + Caddy (HTTPS automatique).

## Rôles

| Rôle | Accès |
|---|---|
| `resident` (locataire / résident) | Annonces « tous », signalements, discussions. **Aucun document.** |
| `owner` (copropriétaire) | + documents, tickets syndic / projets / tâches, annonces « copropriétaires » |
| `council` (conseil syndical) | + validation des inscriptions, QR codes d'invitation, statut des tickets, annonces |
| `admin` | + attribution des rôles conseil / admin |

Connexion **sans mot de passe** : lien magique par email (valable 20 min, usage unique).
Inscription via **QR code** (`/rejoindre?code=…`), avec validation par le conseil syndical ou automatique selon le code.

## Configuration

Tout se règle dans `.env` (voir [`.env.example`](.env.example)) : nom et adresse de la copro (`COPRO_NAME`,
`COPRO_ADDRESS`, `COPRO_BUILDINGS`), domaine, SMTP, premier administrateur, connecteur syndic.

## Développement

```bash
cp .env.example .env          # renseigner au moins COPRO_NAME et ADMIN_EMAIL
docker compose up -d db       # PostgreSQL

cd backend && cargo run        # API sur 127.0.0.1:8080 (migrations automatiques)
cd frontend && npm i && npm run dev   # http://localhost:5173 (proxy /api → 8080)
```

Sans `SMTP_HOST`, les emails (liens de connexion) sont affichés dans les logs du backend.

## Connecteurs syndic

### ICS (extranet*.ics.fr)

De nombreux syndics utilisent l'extranet ICS. Les documents synchronisés sont stockés dans
`$STORAGE_DIR/syndic/` avec un `manifest.json`, puis enregistrés dans l'app :

```bash
cd backend && cargo run -- import-ics
```

Seuls les documents de l'immeuble sont importés ; les documents personnels du compte utilisé
pour la synchro ne sont jamais partagés. La synchro automatique (connexion avec code par email) est en cours de développement.

## Production

```bash
cp .env.example .env   # PUBLIC_URL=https://domaine, DOMAIN, POSTGRES_PASSWORD, SMTP_*, ADMIN_EMAIL, COPRO_*
docker compose --profile prod up -d --build
```

Caddy obtient le certificat HTTPS automatiquement pour `DOMAIN`. Les fichiers sont dans `./data` (à sauvegarder avec la base).
