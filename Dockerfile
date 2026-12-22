# --- Voix de la maison (Piper) : binaire + voix françaises, téléchargés une fois à la construction ---
FROM debian:bookworm-slim AS piper
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/piper/voices; \
    case "$TARGETARCH" in arm64) A=aarch64 ;; *) A=x86_64 ;; esac; \
    ( curl -fsSL "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_${A}.tar.gz" | tar xz -C /opt \
      && for v in siwis/medium upmc/medium tom/medium; do \
           n="fr_FR-${v%/*}-${v#*/}"; \
           curl -fsSL -o "/opt/piper/voices/$n.onnx" "https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/$v/$n.onnx" || exit 1; \
           curl -fsSL -o "/opt/piper/voices/$n.onnx.json" "https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/$v/$n.onnx.json" || exit 1; \
         done ) \
    || { echo "Attention : la voix de la maison n'a pas pu etre telechargee (BookIt marchera sans)."; rm -rf /opt/piper/piper; mkdir -p /opt/piper/voices; }

FROM node:22-slim
ENV NODE_ENV=production \
    BOOKIT_DATA_DIR=/data \
    BOOKIT_BACKUP_DIR=/backups \
    PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY src ./src
COPY public ./public
COPY --from=piper /opt/piper /opt/piper
RUN mkdir -p /data /backups && chown -R node:node /data /backups
USER node
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/api/me').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings", "server.js"]
