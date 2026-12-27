# Dictée gratuite (Parakeet v3 de NVIDIA, avec sherpa-onnx) : tourne sur le processeur, sans carte graphique.
FROM python:3.12-slim
ENV PIP_NO_CACHE_DIR=1 PYTHONUNBUFFERED=1
RUN pip install "sherpa-onnx==1.13.8" "numpy>=2,<3"
# Le modèle (environ 490 Mo) est téléchargé une fois, à la construction (pas d'accès Internet nécessaire ensuite).
COPY modele.py /app/modele.py
RUN python /app/modele.py /opt/dictee
COPY server.py /app/server.py
USER 1000:1000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["python", "/app/server.py"]
