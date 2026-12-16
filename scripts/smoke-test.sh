#!/usr/bin/env bash
# Test de bout en bout de l'API, contre un backend lancé SANS SMTP (les liens de
# connexion sont lus dans ses logs).
#
# Usage : scripts/smoke-test.sh <fichier_log_backend> [base_url] [admin_email]
#   base_url    défaut http://127.0.0.1:8080
#   admin_email défaut $ADMIN_EMAIL (doit correspondre à l'admin créé au démarrage)
#
# Crée des données de test (un résident "smoke-*", des annonces et tickets [TEST]) :
# à lancer sur une base de dev, jamais en production.
set -euo pipefail

LOG=${1:?usage: smoke-test.sh <log_backend> [base_url] [admin_email]}
BASE=${2:-http://127.0.0.1:8080}
ADMIN_EMAIL=${3:-${ADMIN_EMAIL:?ADMIN_EMAIL requis}}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

pass=0
ok()   { pass=$((pass + 1)); printf '  \033[32m✔\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✘ %s\033[0m\n' "$1"; exit 1; }
expect() { # expect <description> <code_attendu> <code_obtenu>
	[[ "$3" == "$2" ]] && ok "$1" || fail "$1 (HTTP $3, attendu $2)"
}
# call <jar> <method> <path> [json] -> écrit le corps dans $TMP/body, renvoie le code HTTP
call() {
	local jar=$1 method=$2 path=$3 data=${4:-}
	curl -s -o "$TMP/body" -w '%{http_code}' -b "$jar" -c "$jar" -X "$method" \
		${data:+-H 'Content-Type: application/json' --data "$data"} "$BASE/api$path"
}
body() { cat "$TMP/body"; }
json() { python3 -I -c "import json,sys; d=json.load(open('$TMP/body')); print(eval(sys.argv[1]))" "$1"; }

last_token() { sed 's/\x1b\[[0-9;]*m//g' "$LOG" | grep -o 'token=[0-9a-f]\{64\}' | tail -1 | cut -d= -f2; }
login() { # login <jar> <email>
	local before; before=$(last_token || true)
	call "$1" POST /auth/request "{\"email\":\"$2\"}" >/dev/null
	local tok=""
	for _ in $(seq 1 20); do tok=$(last_token || true); [[ -n "$tok" && "$tok" != "$before" ]] && break; sleep 0.2; done
	[[ -n "$tok" && "$tok" != "$before" ]] || fail "lien de connexion introuvable dans $LOG pour $2"
	expect "connexion $2" 200 "$(call "$1" POST /auth/verify "{\"token\":\"$tok\"}")"
}

echo "== Santé / config"
expect "GET /health" 200 "$(call "$TMP/anon" GET /health)"
expect "GET /config" 200 "$(call "$TMP/anon" GET /config)"
echo "     copro : $(json 'd["name"]')"
expect "GET /me sans session → 401" 401 "$(call "$TMP/anon" GET /me)"

echo "== Admin"
login "$TMP/admin" "$ADMIN_EMAIL"
call "$TMP/admin" GET /me >/dev/null
[[ $(json 'd["role"]') == admin ]] && ok "rôle admin" || fail "rôle admin attendu, reçu $(body)"
expect "lien déjà utilisé → refusé" 400 "$(call "$TMP/x" POST /auth/verify "{\"token\":\"$(last_token)\"}")"

echo "== Invitation QR (résident, validation auto)"
expect "création du code" 200 "$(call "$TMP/admin" POST /admin/invites '{"label":"[TEST] hall","role":"resident","auto_approve":true}')"
CODE=$(json 'd')
expect "page publique du code" 200 "$(call "$TMP/anon" GET "/join/$CODE")"
RES_EMAIL="smoke-$(date +%s)@example.test"
expect "inscription sans consentement → refusée" 400 "$(call "$TMP/anon" POST /join "{\"code\":\"$CODE\",\"email\":\"$RES_EMAIL\",\"display_name\":\"Résident Test\",\"consent\":false}")"
expect "inscription résident" 200 "$(call "$TMP/anon" POST /join "{\"code\":\"$CODE\",\"email\":\"$RES_EMAIL\",\"display_name\":\"Résident Test\",\"consent\":true}")"
login "$TMP/res" "$RES_EMAIL"

echo "== Annonces"
expect "annonce 'tous'" 200 "$(call "$TMP/admin" POST /announcements '{"title":"[TEST] Coupure d eau","body":"Mardi 9h-12h","audience":"all"}')"
ANN_ALL=$(json 'd')
expect "annonce 'copropriétaires'" 200 "$(call "$TMP/admin" POST /announcements '{"title":"[TEST] Compte rendu CS","body":"…","audience":"owners"}')"
ANN_OWN=$(json 'd')
call "$TMP/res" GET /announcements >/dev/null
[[ $(json "sum(1 for a in d if a['id']=='$ANN_ALL')") == 1 ]] && ok "le résident voit l'annonce 'tous'" || fail "annonce 'tous' invisible"
[[ $(json "sum(1 for a in d if a['id']=='$ANN_OWN')") == 0 ]] && ok "le résident ne voit pas l'annonce 'copropriétaires'" || fail "fuite d'annonce"
expect "le résident ne peut pas publier" 403 "$(call "$TMP/res" POST /announcements '{"title":"x","body":"y"}')"

echo "== Tickets"
expect "signalement par le résident" 200 "$(call "$TMP/res" POST /tickets '{"kind":"syndic","title":"[TEST] Ampoule grillée","location":"Escalier 2","audience":"council"}')"
TID=$(json 'd')
call "$TMP/res" GET "/tickets/$TID" >/dev/null
[[ $(json 'd["ticket"]["kind"]') == incident && $(json 'd["ticket"]["audience"]') == all ]] \
	&& ok "ticket résident forcé en 'incident' visible de tous" || fail "type/audience non forcés : $(body)"
expect "commentaire du résident" 200 "$(call "$TMP/res" POST "/tickets/$TID/comments" '{"body":"Toujours en panne"}')"
expect "le résident ne change pas le statut" 403 "$(call "$TMP/res" PATCH "/tickets/$TID" '{"status":"done"}')"
expect "l'admin passe en 'attente syndic'" 200 "$(call "$TMP/admin" PATCH "/tickets/$TID" '{"status":"waiting_syndic"}')"
expect "ticket conseil créé par l'admin" 200 "$(call "$TMP/admin" POST /tickets '{"kind":"project","title":"[TEST] Projet confidentiel","audience":"council"}')"
SECRET=$(json 'd')
expect "le résident ne voit pas un ticket 'conseil'" 404 "$(call "$TMP/res" GET "/tickets/$SECRET")"

echo "== Documents"
expect "le résident n'a pas accès aux documents" 403 "$(call "$TMP/res" GET /documents)"
expect "liste des documents (admin)" 200 "$(call "$TMP/admin" GET /documents)"
NDOCS=$(json 'len(d)')
ok "$NDOCS document(s) visibles"
if [[ "$NDOCS" -gt 0 ]]; then
	DOC=$(json 'd[0]["id"]')
	expect "téléchargement d'un document" 200 "$(call "$TMP/admin" GET "/documents/$DOC/file")"
	expect "le résident ne peut pas télécharger" 403 "$(call "$TMP/res" GET "/documents/$DOC/file")"
fi

echo "== Nettoyage"
call "$TMP/admin" DELETE "/announcements/$ANN_ALL" >/dev/null
call "$TMP/admin" DELETE "/announcements/$ANN_OWN" >/dev/null
call "$TMP/admin" PATCH "/admin/invites/$CODE" '{"active":false}' >/dev/null
call "$TMP/admin" POST /auth/logout >/dev/null
expect "déconnexion effective" 401 "$(call "$TMP/admin" GET /me)"

printf '\n\033[32m%d vérifications OK\033[0m\n' "$pass"
