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

# Certificat HTTPS pour la maison : sans lui, le navigateur refuse le micro (« Ma voix »).
LAN_IP_TLS=$(grep '^BOOKIT_LAN_IP=' .env | cut -d= -f2)
if [ ! -f donnees/tls/cert.pem ] || ! grep -qx "$LAN_IP_TLS" donnees/tls/ip 2>/dev/null; then
  command -v openssl >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq openssl >/dev/null; }
  mkdir -p donnees/tls
  if openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=BookIt" \
       -addext "subjectAltName=IP:${LAN_IP_TLS}" -keyout donnees/tls/key.pem -out donnees/tls/cert.pem >/dev/null 2>&1; then
    echo "$LAN_IP_TLS" > donnees/tls/ip
    chown -R 1000:1000 donnees/tls; chmod 600 donnees/tls/key.pem
  else
    echo "Attention : le certificat HTTPS n'a pas pu être créé (l'enregistrement de la voix ne marchera pas)."
  fi
fi

info "4. Construction et démarrage de BookIt (quelques minutes la première fois)"
docker compose up -d --build

LAN_IP=$(grep '^BOOKIT_LAN_IP=' .env | cut -d= -f2)
PORT=$(grep '^BOOKIT_PORT=' .env | cut -d= -f2); PORT=${PORT:-8080}
ADRESSE="http://${LAN_IP}:${PORT}"
HPORT=$(grep '^BOOKIT_HTTPS_PORT=' .env | cut -d= -f2); HPORT=${HPORT:-8443}
ADRESSE_S="https://${LAN_IP}:${HPORT}"

# Voix naturelle gratuite (facultative, ~2 Go). Pour ne pas l'installer : BOOKIT_VOIX=non dans .env
if ! grep -q '^BOOKIT_VOIX=non' .env; then
  info "4b. Voix naturelle gratuite (la première fois, cela peut prendre 10 minutes)"
  if docker compose --profile voix up -d --build voix; then
    echo "Voix naturelle installée. Elle apparaîtra dans BookIt d'ici une minute (« 🌿 Voix naturelle »)."
  else
    echo "Attention : la voix naturelle n'a pas pu être installée. BookIt marche sans elle (voix Maison et Gemini)."
  fi
fi

# Dictée gratuite (facultative, ~1,5 Go). Pour ne pas l'installer : BOOKIT_DICTEE=non dans .env
if ! grep -q '^BOOKIT_DICTEE=non' .env; then
  info "4c. Dictée gratuite (la première fois, cela peut prendre quelques minutes)"
  if docker compose --profile dictee up -d --build dictee; then
    echo "Dictée installée. Le bouton « 🎤 Dicter » apparaît sous les textes à écrire."
  else
    echo "Attention : la dictée n'a pas pu être installée. BookIt marche sans elle."
  fi
fi

# Si Ollama tourne déjà dans Docker sur ce serveur, on relie BookIt à son réseau (sans rien ouvrir de plus).
for C in $(docker ps --format '{{.Names}}' | grep -i '^ollama' || true); do
  for NET in $(docker inspect "$C" -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'); do
    [ "$NET" = "host" ] && continue
    docker network connect "$NET" bookit 2>/dev/null || true
    if [ "$NET" = "bridge" ]; then
      echo "BookIt est relié à Ollama ($C). Adresse à mettre dans ⚙️ Réglages : http://$(docker inspect "$C" -f '{{.NetworkSettings.Networks.bridge.IPAddress}}'):11434"
    else
      echo "BookIt est relié à Ollama. Adresse à mettre dans ⚙️ Réglages : http://$C:11434"
    fi
  done
done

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
  printf "  ║   Adresse web :  %-40s║\n" "$ADRESSE_S"
  echo "  ║                                                          ║"
  echo "  ║   Ouvrez cette adresse dans le navigateur du PC de la    ║"
  echo "  ║   maison et ajoutez-la en favori. La 1re fois, le        ║"
  echo "  ║   navigateur prévient : « Paramètres avancés » puis      ║"
  echo "  ║   « Continuer vers le site » (c'est normal à la maison). ║"
  printf "  ║   Sans HTTPS :   %-40s║\n" "$ADRESSE"
  echo "  ║   (marche aussi, mais sans le micro : ni dictée ni voix) ║"
  echo "  ║   Les clés IA se règlent dans BookIt : ⚙️  Réglages.      ║"
  echo "  ╚══════════════════════════════════════════════════════════╝"
  printf '\033[0m'
else
  echo "BookIt a été lancé, mais ne répond pas encore à l'adresse ${ADRESSE}."
  echo "Attendez une minute puis ouvrez-la dans un navigateur."
  echo "Si ça ne marche toujours pas, envoyez le résultat de :  sudo docker compose logs --tail 30"
fi
echo
