# Voix naturelle gratuite (Pocket TTS, Kyutai) : tourne sur le processeur, sans carte graphique.
FROM python:3.12-slim
ENV PIP_NO_CACHE_DIR=1 HF_HOME=/opt/hf PYTHONUNBUFFERED=1
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install "pocket-tts==4.0.1" "tokenizers>=0.21,<1.0" scipy
# Les modèles sont téléchargés une fois, à la construction (pas d'accès Internet nécessaire ensuite).
ARG VOIX_VOICES=estelle
RUN python -c "from pocket_tts import TTSModel; m=TTSModel.load_model(language='french'); [m.get_state_for_audio_prompt(v) for v in '${VOIX_VOICES}'.split(',')]" \
 && chmod -R a+rX /opt/hf
COPY server.py /app/server.py
USER 1000:1000
ENV HF_HUB_OFFLINE=1
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["python", "/app/server.py"]
