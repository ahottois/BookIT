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
if ! docker info >/dev/null 2>&1; then
  echo "Démarrage du service Docker..."
  systemctl enable --now docker.socket docker.service 2>/dev/null || systemctl enable --now docker
  for _ in $(seq 1 20); do docker info >/dev/null 2>&1 && break; sleep 1; done
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker ne démarre pas. Regardez : sudo systemctl status docker"; exit 1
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
  grep -v '^BOOKIT_PASSWORD=' .env > .env.tmp
  printf 'BOOKIT_PASSWORD=%s\n' "$PASS" >> .env.tmp
  mv .env.tmp .env
  chmod 600 .env
  vert "Réglages enregistrés dans le fichier .env"
else
  vert "Fichier .env déjà présent, on le garde."
fi

info "3. Dossiers des livres et des sauvegardes"
mkdir -p donnees sauvegardes
chown -R 1000:1000 donnees sauvegardes
vert "Dossiers prêts : $(pwd)/donnees et $(pwd)/sauvegardes"

info "4. Construction et démarrage de BookIt (quelques minutes la première fois)"
docker compose up -d --build

LAN_IP=$(grep '^BOOKIT_LAN_IP=' .env | cut -d= -f2)
PORT=$(grep '^BOOKIT_PORT=' .env | cut -d= -f2); PORT=${PORT:-8080}
ADRESSE="http://${LAN_IP}:${PORT}"

info "5. Vérification"
OK=0
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "${ADRESSE}/api/me" 2>/dev/null || wget -qO /dev/null "${ADRESSE}/api/me" 2>/dev/null; then OK=1; break; fi
  sleep 2
done

echo
if [ "$OK" = 1 ]; then
  printf '\033[1;32m'
  echo "  ╔══════════════════════════════════════════════════════════╗"
  echo "  ║   BookIt est installé et fonctionne !                    ║"
  echo "  ║                                                          ║"
  printf "  ║   Adresse web :  %-40s║\n" "$ADRESSE"
  echo "  ║                                                          ║"
  echo "  ║   Ouvrez cette adresse dans le navigateur du PC de la    ║"
  echo "  ║   maison et ajoutez-la en favori.                        ║"
  echo "  ║   Les clés IA se règlent dans BookIt : ⚙️  Réglages.      ║"
  echo "  ╚══════════════════════════════════════════════════════════╝"
  printf '\033[0m'
else
  echo "BookIt a été lancé, mais ne répond pas encore à l'adresse ${ADRESSE}."
  echo "Attendez une minute puis ouvrez-la dans un navigateur."
  echo "Si ça ne marche toujours pas, envoyez le résultat de :  sudo docker compose logs --tail 30"
fi
echo
