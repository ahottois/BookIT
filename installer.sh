#!/usr/bin/env bash
# Installation (ou mise à jour) de BookIt sur un serveur Debian.
# À lancer depuis le dossier bookit :  sudo ./installer.sh
set -euo pipefail
cd "$(dirname "$0")"

vert() { printf '\033[32m%s\033[0m\n' "$*"; }
info() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then echo "Lancez ce script avec sudo : sudo ./installer.sh"; exit 1; fi

info "1. Vérification de Docker"
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Docker n'est pas installé. Installation des paquets Debian (docker.io et docker-compose)..."
  apt-get update
  apt-get install -y docker.io docker-compose-v2 || apt-get install -y docker.io docker-compose-plugin
  systemctl enable --now docker
fi
vert "Docker est prêt : $(docker --version)"

info "2. Réglages"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Voici les adresses IP de ce serveur :"
  ip -4 -o addr show scope global | awk '{print "   - " $2 " : " $4}'
  echo "Choisissez celle du réseau de la maison (souvent 192.168.x.x), PAS celle qui va vers Internet."
  read -rp "Adresse IP du serveur dans la maison : " LAN_IP
  while :; do
    read -rsp "Mot de passe pour entrer dans BookIt : " PASS; echo
    [ -n "$PASS" ] && break
  done
  sed -i "s|^BOOKIT_LAN_IP=.*|BOOKIT_LAN_IP=${LAN_IP}|" .env
  # Le mot de passe est écrit tel quel, sans interprétation.
  python3 - "$PASS" <<'PY' 2>/dev/null || awk -v p="$PASS" 'BEGIN{FS=OFS="="} /^BOOKIT_PASSWORD=/{print "BOOKIT_PASSWORD", p; next} {print}' .env > .env.tmp && mv .env.tmp .env
import sys, re
p = sys.argv[1]
s = open('.env').read()
s = re.sub(r'^BOOKIT_PASSWORD=.*$', lambda m: 'BOOKIT_PASSWORD=' + p, s, flags=re.M)
open('.env', 'w').write(s)
PY
  chmod 600 .env
  vert "Réglages enregistrés dans le fichier .env"
else
  vert "Fichier .env déjà présent, on le garde."
fi

info "3. Dossiers des livres et des sauvegardes"
mkdir -p donnees sauvegardes
chown -R 1000:1000 donnees sauvegardes
vert "Dossiers prêts : $(pwd)/donnees et $(pwd)/sauvegardes"

info "4. Construction et démarrage de BookIt"
docker compose up -d --build
sleep 3
docker compose ps

LAN_IP=$(grep '^BOOKIT_LAN_IP=' .env | cut -d= -f2)
PORT=$(grep '^BOOKIT_PORT=' .env | cut -d= -f2); PORT=${PORT:-8080}
echo
vert "BookIt est installé !"
echo "Ouvrez ce lien sur l'ordinateur de la maison :  http://${LAN_IP}:${PORT}"
