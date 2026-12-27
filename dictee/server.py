"""Dictée de BookIt (gratuite, sur ce serveur) : Parakeet TDT 0.6b v3 de NVIDIA, 25 langues dont le français,
sur le processeur avec sherpa-onnx. Petit serveur HTTP interne (pas de port ouvert sur le réseau) :
GET /health, POST /transcribe (WAV 16 kHz mono 16 bits) -> {"text": "..."}.
Le son n'est jamais écrit sur le disque. Le modèle est chargé à la première dictée, puis retiré de la mémoire
quand personne ne dicte, pour laisser la place au reste du serveur."""
import ctypes, gc, io, json, os, threading, time, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import sherpa_onnx

MODEL_DIR = os.environ.get("DICTEE_MODEL", "/opt/dictee")
THREADS = int(os.environ.get("DICTEE_THREADS", "4"))
IDLE_SECONDS = int(os.environ.get("DICTEE_IDLE", "600"))
PORT = int(os.environ.get("DICTEE_PORT", "8000"))
RATE = 16000
MAX_BYTES = 12 * 1024 * 1024  # un peu plus de 6 minutes
CHUNK_SECONDS = 25  # la mémoire utilisée grandit avec la durée : on coupe les longues dictées

lock = threading.Lock()
recognizer = None
last_used = 0.0


def load():
    global recognizer
    if recognizer is None:
        f = lambda n: os.path.join(MODEL_DIR, n)
        recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=f("encoder.int8.onnx"), decoder=f("decoder.int8.onnx"), joiner=f("joiner.int8.onnx"),
            tokens=f("tokens.txt"), num_threads=THREADS, model_type="nemo_transducer")
    return recognizer


def unload_when_idle():
    global recognizer
    while True:
        time.sleep(min(30, IDLE_SECONDS))
        with lock:
            if recognizer is not None and time.monotonic() - last_used > IDLE_SECONDS:
                recognizer = None
                gc.collect()
                try:
                    ctypes.CDLL("libc.so.6").malloc_trim(0)
                except (OSError, AttributeError):
                    pass


def read_wav(body):
    with wave.open(io.BytesIO(body)) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != RATE:
            raise ValueError("format")
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768


def split(audio):
    """Coupe les longues dictées à l'endroit le plus silencieux, pour ne pas couper un mot."""
    size, frame = CHUNK_SECONDS * RATE, RATE // 10
    while len(audio) > size:
        start = size * 2 // 5
        zone = audio[start:size]
        energy = (zone[: len(zone) // frame * frame].reshape(-1, frame) ** 2).mean(axis=1)
        smooth = np.convolve(energy, np.ones(3), "same")
        smooth[0] = smooth[-1] = np.inf  # bords mal mesurés
        cut = start + int(smooth.argmin()) * frame + frame // 2
        yield audio[:cut]
        audio = audio[cut:]
    yield audio


def transcribe(audio):
    peak = float(np.abs(audio).max()) if len(audio) else 0.0
    if len(audio) < RATE // 3 or peak < 0.01:
        return ""
    audio = audio * min(20.0, 0.9 / peak)  # micro trop faible : on remonte le son
    rec = load()
    texts = []
    for part in split(audio):
        stream = rec.create_stream()
        stream.accept_waveform(RATE, part)
        rec.decode_stream(stream)
        # Signe que le modèle ne sait pas écrire (guillemets, tirets…) : on l'enlève plutôt que d’afficher « <unk> ».
        texts.append(" ".join(stream.result.text.replace("<unk>", " ").split()))
    return " ".join(t for t in texts if t)


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send(200, {"ok": True}) if self.path == "/health" else self._send(404, {})

    def do_POST(self):
        global last_used
        if self.path != "/transcribe":
            return self._send(404, {})
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= MAX_BYTES:
            return self._send(413, {"error": "taille"})
        try:
            audio = read_wav(self.rfile.read(size))
        except (ValueError, wave.Error, EOFError):
            return self._send(400, {"error": "format"})
        try:
            with lock:  # une seule dictée à la fois : on ne surcharge pas le serveur
                text = transcribe(audio)
                last_used = time.monotonic()
            self._send(200, {"text": text})
        except Exception as e:  # noqa: BLE001
            print("[dictée]", e, flush=True)
            self._send(500, {"error": str(e)[:300]})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    if not os.path.exists(os.path.join(MODEL_DIR, "tokens.txt")):
        raise SystemExit(f"Modèle de dictée introuvable dans {MODEL_DIR}")
    threading.Thread(target=unload_when_idle, daemon=True).start()
    print("Dictée prête", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
