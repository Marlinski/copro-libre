---
name: copro-libre-ops
description: Lancer, tester et déployer copro-libre (backend Rust + frontend SvelteKit + PostgreSQL). À utiliser pour démarrer l'app en local, lancer le test de bout en bout (smoke test), construire/déployer la stack Docker de production, importer les documents du syndic (connecteur ICS), ou diagnostiquer un problème de démarrage.
---

# copro-libre — tester et déployer

Une instance = une copropriété. Toute la configuration propre à la copro est dans `.env`
(jamais dans le code). Modèle : `.env.example`.

## Règles

- Ne jamais committer `.env`, `data/` ni de données d'une copro réelle (noms, adresses, documents).
  Avant un commit, vérifier : `git status --short` ne liste aucun fichier de `data/`.
- Valeurs `.env` contenant espace, apostrophe, `;`, `<`, `(` : **entre guillemets doubles**
  (`COPRO_NAME="Résidence l'Orangerie"`). Sinon le backend refuse de démarrer (« fichier .env invalide »).
- Le smoke test crée des données `[TEST]` et un résident `smoke-*@example.test` :
  **jamais contre la production**.

## Développement local

Prérequis : Docker (utilisateur dans le groupe `docker`), Rust stable, Node ≥ 22.

```bash
cp .env.example .env             # renseigner au moins COPRO_NAME et ADMIN_EMAIL
ln -sf ../.env backend/.env      # le backend lit backend/.env
docker compose up -d db          # PostgreSQL sur 127.0.0.1:5432

cd backend && cargo run > /tmp/copro-backend.log 2>&1 &   # API 127.0.0.1:8080, migrations auto
cd frontend && npm ci && npm run dev                      # http://localhost:5173 (proxy /api → 8080)
```

Sans `SMTP_HOST`, les emails ne partent pas : le lien de connexion (`…/connexion/verifier?token=…`)
est écrit dans les logs du backend. Pour se connecter en dev :

```bash
sed 's/\x1b\[[0-9;]*m//g' /tmp/copro-backend.log | grep -o 'http[^ ]*token=[0-9a-f]*' | tail -1
```

Le premier admin (`ADMIN_EMAIL`) est créé au démarrage s'il n'existe pas.

## Vérifications

```bash
cd backend && cargo build                       # doit compiler sans warning
cd frontend && npm run check && npm run build   # 0 erreur, 0 warning
scripts/smoke-test.sh /tmp/copro-backend.log    # backend lancé sans SMTP ; ADMIN_EMAIL lu depuis l'env
```

`scripts/smoke-test.sh <log> [base_url] [admin_email]` vérifie de bout en bout : santé/config,
connexion par lien magique (usage unique), invitation QR + inscription résident (consentement obligatoire),
cloisonnement des annonces et tickets par rôle, interdiction des documents aux résidents,
téléchargement d'un document, déconnexion. Tout doit être ✔ ; il s'arrête au premier ✘.

## Documents du syndic (connecteur ICS)

Les fichiers synchronisés sont dans `$STORAGE_DIR/syndic/` avec `manifest.json`. Pour les enregistrer :

```bash
cd backend && cargo run -- import-ics            # en prod : docker compose exec app /app/copro-libre import-ics
```

Seule la section « immeuble » est importée ; les documents personnels du compte de synchro sont ignorés
(le log indique `added`, `updated`, `skipped`). Ré-exécutable sans doublon.

## Production (Docker)

Une machine avec Docker, un nom de domaine pointant dessus (enregistrement A/AAAA), ports 80/443 ouverts.

```bash
cp .env.example .env
# PUBLIC_URL=https://<domaine>   DOMAIN=<domaine>   POSTGRES_PASSWORD=<long et aléatoire>
# COPRO_*   ADMIN_EMAIL   SMTP_* (ex. OVH : ssl0.ovh.net:465)   MAIL_FROM
docker compose --profile prod up -d --build
docker compose --profile prod ps                 # db healthy, app et caddy Up
curl -fsS https://<domaine>/api/health           # {"status":"ok"}
```

- `app` sert l'API **et** le frontend compilé ; `caddy` obtient le certificat HTTPS tout seul.
- Données à sauvegarder : le volume `pgdata` (`docker compose exec db pg_dump -U copro copro > backup.sql`)
  et le dossier `./data` (documents).
- Mise à jour : `git pull && docker compose --profile prod up -d --build` (migrations appliquées au démarrage).
- Logs : `docker compose --profile prod logs -f app`.

Test local de la stack de prod : `DOMAIN=localhost docker compose --profile prod up -d --build`,
puis `https://localhost` (certificat interne Caddy : `curl -k`).

## Production (Kubernetes / k3s)

Manifests Kustomize dans `deploy/k8s/` : namespace `copro-libre`, PostgreSQL (StatefulSet + PVC),
app (Deployment + PVC `data` pour les documents, sondes `/api/health`), Ingress (Traefik).

```bash
# 1. Image : construire et pousser vers un registry lisible par le cluster
docker build -t <registry>/copro-libre:<tag> . && docker push <registry>/copro-libre:<tag>
#    puis reporter <registry>/copro-libre et <tag> dans deploy/k8s/kustomization.yaml (images:)

# 2. Configuration (fichiers NON versionnés, format env Kubernetes : pas de guillemets)
cp deploy/k8s/instance.env.example deploy/k8s/instance.env   # COPRO_*, PUBLIC_URL, ADMIN_EMAIL, SMTP_*
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > deploy/k8s/postgres.env
#    domaine dans deploy/k8s/ingress.yaml (+ annotation cert-manager et tls pour le HTTPS)

# 3. Déployer — TOUJOURS préciser le contexte kubectl visé
kubectl --context <ctx> apply -k deploy/k8s
kubectl --context <ctx> -n copro-libre rollout status deploy/app
```

- Mise à jour : nouveau tag d'image → modifier `newTag` → `apply -k`. Les migrations s'appliquent au démarrage.
- Changer la config : éditer `instance.env` → `apply -k` (le Secret change de nom, le Deployment redémarre).
- Documents du syndic dans le volume, puis import :
  ```bash
  POD=$(kubectl --context <ctx> -n copro-libre get pod -l app=copro-libre -o name | cut -d/ -f2)
  tar -C data -cf - syndic | kubectl --context <ctx> -n copro-libre exec -i "$POD" -- tar -C /data -xf -
  kubectl --context <ctx> -n copro-libre exec "$POD" -- /app/copro-libre import-ics
  ```
- Smoke test contre le cluster (instance SANS SMTP uniquement — jamais en prod réelle) :
  ```bash
  kubectl --context <ctx> -n copro-libre logs -f deploy/app > /tmp/pod.log &
  scripts/smoke-test.sh /tmp/pod.log http://<domaine> <ADMIN_EMAIL>
  ```
- Sauvegarde : `kubectl -n copro-libre exec db-0 -- pg_dump -U copro copro > backup.sql` + le PVC `data`.

### Machine de dev « minix » (k3s de test du mainteneur)

- Contexte `minix` (192.168.1.143). ⚠️ Le contexte **par défaut** du kubeconfig est `sysiphe`,
  un cluster de **production** hébergeant d'autres sites : ne jamais y déployer sans demande explicite.
- Registry : `localhost:5000` (hostPort du pod `registry`) ; image `localhost:5000/copro-libre:dev`.
- Docker est désactivé au boot : `sudo systemctl start docker` avant de construire.
- Ingress `copro.localhost` → `http://copro.localhost` depuis minix.

## Dépannage

| Symptôme | Cause / solution |
|---|---|
| `permission denied … docker.sock` | Utilisateur hors du groupe `docker` : `sudo usermod -aG docker $USER` puis se reconnecter. |
| `add the host (veth…) pair interfaces: operation not supported` | Noyau mis à jour sans redémarrage (modules absents) : redémarrer. |
| Build Docker : `Temporary failure resolving 'deb.debian.org'` | DNS des conteneurs cassé côté machine (ex. `daemon.json` pointant vers un DNS qui n'écoute pas). Tester : `docker run --rm busybox nslookup deb.debian.org`. À corriger dans la config Docker de la machine, pas dans le projet. |
| `/api/config` renvoie « Ma copropriété » | `.env` non lu : vérifier le lien `backend/.env` et les guillemets. |
| Lien de connexion « invalide ou expiré » | Valable 20 min et une seule fois : en redemander un. |
| `pkill -f copro-libre` tue aussi le shell appelant | Utiliser `pkill -x copro-libre`. |

## Maquette 3D et carnet d'identité (données ouvertes)

La page d'accueil affiche une maquette 3D de la copropriété, et `/carnet` sa fiche d'identité. Les deux lisent `<STORAGE_DIR>/site/` (`site.json` + `ortho.jpg`, et en option `model.glb`).

```bash
# Génère data/site/ : BAN (adresse), cadastre, IGN BD TOPO, LiDAR HD (hauteurs, contour, toit), photo aérienne
uv run scripts/site-from-opendata.py --address "<adresse>" --copro <SECTION><NUM> \
    [--asa <parcelle>] [--passage <parcelle>] --out data/site
# Copie dans le volume de l'app (k8s)
P=$(kubectl --context minix -n copro-libre get pods -o name | grep app- | head -1)
kubectl --context minix -n copro-libre cp data/site/site.json ${P#pod/}:/data/site/site.json
kubectl --context minix -n copro-libre cp data/site/ortho.jpg ${P#pod/}:/data/site/ortho.jpg
```

- Parcelles au format `<section><numéro sur 4 chiffres>` (ex. `AB0123`) ; voir cadastre.gouv.fr.
- Les `notes` (droit de passage, ASA…) et `model` ajoutés à la main dans `site.json` sont conservés quand on régénère.
- `model` : `{ "file": "model.glb", "position": [x, y, z], "rotation_deg": 0, "scale": 1 }` en mètres locaux. Un modèle photogrammétrique (drone, photos) remplace alors le volume LiDAR.
- Les sujets portent un point 3D (`pin_x/y/z`) : « Signaler à un endroit » sur la maquette, ou `?pin=x,y,z` sur `/tickets/nouveau`.
- La 3D photoréaliste Google (Map Tiles API) n'est pas disponible dans l'EEE : ne pas compter dessus.

### Maquette détaillée (mode « Maquette »)

Modélisation décrite à la main (`<STORAGE_DIR>/site/maquette.json`, activée par `"maquette": "maquette.json"` dans `site.json`), chaque élément réparable étant cliquable. Habillages Photos (défaut) / Simple / Pixel. Format, repères et procédure : **`docs/maquette.md`** ; référence des champs : `frontend/src/lib/maquette/types.ts`.

```bash
# photos redressées (coins relevés à la main) → data/site/maq-*.jpg + maquette.json → photos
uv run --with pillow --with numpy scripts/maquette-textures.py data/site/maquette-photos.json
# copie dans le volume (minix)
P=$(kubectl --context minix -n copro-libre get pods -o name | grep app- | head -1)
for f in data/site/maquette.json data/site/maq-*.jpg; do kubectl --context minix -n copro-libre cp $f ${P#pod/}:/data/site/$(basename $f); done
```

- Pas de motif répété sur murs, toits, sols : photo d'élément ou de façade entière, sinon aplat.
- Chaque photo note sa `source` (photo / image de vidéo) pour pouvoir la remplacer.
- Vue intérieure : `levels` dans maquette.json (coupe par niveau) ; espaces privatifs = éléments `space` avec `lot`.
- Lots : `data/site/lots.json` (tiré de l'EDD) copié dans `/data/site/`, puis page **Lots** → « Importer » (admin), rattachement des membres (conseil). Migration `0004_lots.sql` appliquée au démarrage.
- Voisins : positions d'après BD TOPO + cadastre + LiDAR (pas à l'œil), voir docs/maquette.md.
