#!/usr/bin/env bash
# Met en ligne la version poussée sur GitHub sur le serveur web de la section CIEL.
#
# À lancer depuis Git Bash, à la racine du projet (même script dans les trois dépôts) :
#   bash deploiement/deployer-ciel.sh
#
# Serveur : SRV-WEB-CIEL (7.22.0.20, Apache), accès SSH root par clé
#   /var/www/<site>/html/   <- ce script ne touche qu'à ce dossier (logs/ et la conf Apache restent intacts)
# Publié en HTTPS par le proxy Nginx Proxy Manager de DOCKER-01 (7.22.0.23) : https://<site>.eetaae.fr/
#
# Étapes :
#   1. refuse s'il reste des modifications non validées ou un commit non poussé sur GitHub
#   2. SimuCircuit (projet Vite) : tests + construction, envoi de dist/ ;
#      autres sites : fichiers suivis par git (sans deploiement/, .git*, README.md, package.json)
#   3. copie de l'ancienne version dans /var/www/<site>/html.precedent.tgz, puis remplacement
#      (rsync --delete : le dossier html/ lui-même est conservé), propriétaire www-data
#   4. vidage du cache « Cache Assets » du proxy pour ce site (sinon JS/CSS anciens jusqu'à 30 min)
#   5. contrôle : la page d'accueil servie en HTTPS doit être identique à celle envoyée
#
# Variables modifiables : SERVEUR, PROXY (SSH root par clé), CLE (clé SSH privée), DOMAINE
set -euo pipefail

SERVEUR="${SERVEUR:-root@7.22.0.20}"
PROXY="${PROXY:-root@7.22.0.23}"
CLE="${CLE:-$HOME/.ssh/pve_claude}"
DOMAINE="${DOMAINE:-eetaae.fr}"
SSHO=(-i "$CLE" -o BatchMode=yes -o ConnectTimeout=8)

cd "$(dirname "$0")/.."
SITE=$(basename "$PWD" | tr '[:upper:]' '[:lower:]')
DEST=/var/www/$SITE/html
URL="https://$SITE.$DOMAINE/"

echo "1/5 Vérification du dépôt ($SITE)…"
if [ -n "$(git status --porcelain)" ]; then
  echo "Des modifications ne sont pas validées (commit) :" >&2
  git status --short >&2
  exit 1
fi
git fetch -q origin
if [ "$(git rev-parse HEAD)" != "$(git rev-parse '@{u}')" ]; then
  echo "La version locale et GitHub diffèrent : faites « git push » (ou « git pull ») avant." >&2
  git status -sb | head -1 >&2
  exit 1
fi
VERSION=$(git log -1 --format='%h %s')
echo "    version : $VERSION"

echo "2/5 Préparation des fichiers…"
TRAVAIL=$(mktemp -d)
trap 'rm -rf "$TRAVAIL"' EXIT
# Le dossier html/ du dépôt correspond exactement à /var/www/<site>/html du serveur.
if ls vite.config.* >/dev/null 2>&1; then
  # Projet construit (SimuCircuit) : html/ versionné doit être à jour avec les sources
  npm test --silent
  npm run build --silent
  if [ -n "$(git status --porcelain -- html)" ]; then
    echo "La construction a modifié html/ : validez et poussez html/ avant de déployer." >&2
    exit 1
  fi
fi
# core.autocrlf=false : avec un sous-arbre (HEAD:html), le .gitattributes de la racine (eol=lf) ne
# s'applique pas et Git pour Windows livrerait des fins de ligne CRLF
git -c core.autocrlf=false archive --format=tar.gz -o "$TRAVAIL/site.tgz" HEAD:html
mkdir "$TRAVAIL/contenu"
tar -xzf "$TRAVAIL/site.tgz" -C "$TRAVAIL/contenu"
INDEX_MD5=$(md5sum < "$TRAVAIL/contenu/index.html" | cut -c1-32)

echo "3/5 Envoi et installation sur $SERVEUR…"
scp "${SSHO[@]}" -q "$TRAVAIL/site.tgz" "$SERVEUR:/tmp/$SITE-deploiement.tgz"
ssh "${SSHO[@]}" "$SERVEUR" bash -s <<EOF
set -euo pipefail
test -d $DEST
NOUVEAU=\$(mktemp -d)
tar --no-same-owner -xzf /tmp/$SITE-deploiement.tgz -C "\$NOUVEAU"
rm -f /tmp/$SITE-deploiement.tgz
test -f "\$NOUVEAU/index.html"
tar -czf /var/www/$SITE/html.precedent.tgz -C $DEST .
rsync -a --delete "\$NOUVEAU/" $DEST/
rm -rf "\$NOUVEAU"
chown -R www-data:www-data $DEST
find $DEST -type d -exec chmod 755 {} +
find $DEST -type f -exec chmod 644 {} +
echo "    \$(find $DEST -type f | wc -l) fichiers en place (ancienne version : /var/www/$SITE/html.precedent.tgz)"
EOF

echo "4/5 Vidage du cache du proxy pour $SITE.$DOMAINE…"
# Le cache est dans le conteneur NPM ; on ne supprime que les entrées de ce site
ssh "${SSHO[@]}" "$PROXY" "docker exec npm-app-1 sh -c 'grep -rlF \"KEY: $SITE.$DOMAINE/\" /var/lib/nginx/cache/public 2>/dev/null | xargs -r rm -f; echo \"    cache vidé\"'" \
  || echo "    (cache du proxy non vidé : les élèves peuvent voir l'ancienne version jusqu'à 30 min)"

echo "5/5 Contrôle…"
CODE=$(curl -s --retry 3 --retry-all-errors -o "$TRAVAIL/servi.html" -w '%{http_code}' "$URL" || true)
[ -f "$TRAVAIL/servi.html" ] || : > "$TRAVAIL/servi.html"
SERVI_MD5=$(md5sum < "$TRAVAIL/servi.html" | cut -c1-32)
echo "    $URL -> $CODE"
if [ "$CODE" != 200 ] || [ "$SERVI_MD5" != "$INDEX_MD5" ]; then
  echo "La page servie n'est pas celle envoyée : à vérifier." >&2
  exit 1
fi
echo "Terminé ($VERSION). Les élèves rechargent la page (F5)."
