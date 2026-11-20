#!/usr/bin/env bash
# Construit SimuCircuit et met à jour sa copie sur le serveur nginx du LXC DOCKER-LAB.
#
# À lancer depuis Git Bash, à la racine du projet :
#   bash deploiement/deployer.sh            # met à jour le site seulement
#   bash deploiement/deployer.sh --config   # met aussi à jour nginx.conf (validé avant d'être appliqué)
#
# Organisation sur le serveur (depuis le 2026-11-17) :
#   /srv/docker/nginx/compose.yaml          conteneur « nginx » (géré par l'utilisateur, jamais écrasé ici)
#   /srv/docker/nginx/nginx.conf            trois sites : /simucircuit/, /simuoscillo/, /simuotdr/
#   /srv/docker/nginx/site/simucircuit/     <- ce script ne touche qu'à ce dossier
#   /srv/docker/nginx/site/simuoscillo/     autre site, non concerné
#
# Chemin suivi : poste Windows --scp--> nœud Proxmox --pct push--> LXC
# Variables modifiables : NOEUD (nœud Proxmox, SSH root par clé), CTID (n° du LXC), CLE (clé SSH privée)
set -euo pipefail

NOEUD="${NOEUD:-root@172.20.200.141}"
CTID="${CTID:-102}"
CLE="${CLE:-$HOME/.ssh/pve_claude}"
RACINE=/srv/docker/nginx
DEST=$RACINE/site/simucircuit
AVEC_CONFIG=0
[ "${1:-}" = "--config" ] && AVEC_CONFIG=1
SSH=(ssh -i "$CLE" -o BatchMode=yes "$NOEUD")

cd "$(dirname "$0")/.."

echo "1/4 Tests et construction…"
npm test --silent
npm run build --silent

echo "2/4 Archive…"
TRAVAIL=$(mktemp -d)
trap 'rm -rf "$TRAVAIL"' EXIT
# Propriétaire root dans l'archive : l'uid Windows (ex. 197121) n'existe pas dans le LXC
tar --owner=0 --group=0 -czf "$TRAVAIL/simucircuit.tgz" -C dist .

echo "3/4 Envoi vers le nœud puis le LXC $CTID…"
scp -i "$CLE" -o BatchMode=yes -q "$TRAVAIL/simucircuit.tgz" "$NOEUD:/tmp/simucircuit.tgz"
"${SSH[@]}" "pct push $CTID /tmp/simucircuit.tgz /tmp/simucircuit.tgz && rm -f /tmp/simucircuit.tgz"
if [ "$AVEC_CONFIG" = 1 ]; then
  scp -i "$CLE" -o BatchMode=yes -q deploiement/nginx.conf "$NOEUD:/tmp/simucircuit-nginx.conf"
  "${SSH[@]}" "pct push $CTID /tmp/simucircuit-nginx.conf $RACINE/nginx.conf.nouveau && rm -f /tmp/simucircuit-nginx.conf"
fi

echo "4/4 Installation…"
"${SSH[@]}" "pct exec $CTID -- bash -s" <<EOF
set -eo pipefail
# Le serveur doit déjà être en place (dossier et conteneur créés par l'utilisateur)
test -f $RACINE/compose.yaml
# Commandes séparées (pas de « && ») : avec set -e, la moindre erreur arrête le script.
# On vide le dossier puis on extrait dedans, sans recréer le dossier (montage Docker par inode).
mkdir -p $DEST
find $DEST -mindepth 1 -delete
tar --no-same-owner -xzf /tmp/simucircuit.tgz -C $DEST
rm /tmp/simucircuit.tgz
chmod -R a+rX $DEST
if [ $AVEC_CONFIG = 1 ]; then
  cd $RACINE
  # Validation dans un conteneur jetable avant de remplacer la configuration en service
  docker run --rm -v "$RACINE/nginx.conf.nouveau:/etc/nginx/conf.d/default.conf:ro" \
    -v "$RACINE/site:/usr/share/nginx/html:ro" nginx:stable-alpine nginx -t </dev/null 2>&1 | tail -1
  cp -p nginx.conf nginx.conf.precedent
  cat nginx.conf.nouveau > nginx.conf   # réécriture en place : le fichier monté garde son inode
  rm nginx.conf.nouveau
  docker exec nginx nginx -s reload </dev/null
fi
docker ps --filter name=^nginx\$ --format '{{.Names}}  {{.Status}}  {{.Ports}}'
EOF

echo "Terminé : http://172.20.200.5/simucircuit/"
