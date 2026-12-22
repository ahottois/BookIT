"""Voix naturelle de BookIt (gratuite, sur ce serveur) : Pocket TTS de Kyutai, modèle français, sur le processeur.
Petit serveur HTTP interne (pas de port ouvert sur le réseau) : GET /health, POST /tts {text, voice} -> WAV."""
import io, json, os, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from pocket_tts import TTSModel

torch.set_num_threads(int(os.environ.get("VOIX_THREADS", "4")))
LANG = os.environ.get("VOIX_LANGUAGE", "french")
VOICES = [v for v in os.environ.get("VOIX_VOICES", "estelle").split(",") if v]

model = TTSModel.load_model(language=LANG)
states = {}
lock = threading.Lock()


def state(voice):
    if voice not in states:
        states[voice] = model.get_state_for_audio_prompt(voice)
    return states[voice]


def to_wav(audio):
    pcm = (audio.clamp(-1, 1) * 32767).to(torch.int16).numpy().tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(model.sample_rate); w.writeframes(pcm)
    return buf.getvalue()


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, json.dumps({"ok": True, "language": LANG, "voices": VOICES}).encode())
        self._send(404, b"{}")

    def do_POST(self):
        if self.path != "/tts":
            return self._send(404, b"{}")
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0)) or 0) or b"{}")
            text = str(data.get("text", "")).strip()[:2000]
            voice = data.get("voice") if data.get("voice") in VOICES else VOICES[0]
            if not text:
                return self._send(400, b'{"error":"texte vide"}')
            with lock:  # une seule voix à la fois : on ne surcharge pas le serveur
                audio = model.generate_audio(state(voice), text)
            self._send(200, to_wav(audio.detach().cpu().flatten()), "audio/wav")
        except Exception as e:  # noqa: BLE001
            self._send(500, json.dumps({"error": str(e)[:300]}).encode())

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    for v in VOICES:
        state(v)  # prépare les voix au démarrage
    print(f"Voix naturelle prête ({LANG} : {', '.join(VOICES)})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
