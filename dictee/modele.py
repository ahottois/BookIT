"""Télécharge le modèle de dictée une seule fois, à la construction, et vérifie que le fichier est bien le bon."""
import hashlib, os, sys, tarfile, tempfile, urllib.request

URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2"
SHA256 = "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d"
WANTED = {"encoder.int8.onnx", "encoder.int8.weights", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"}

target = sys.argv[1]
os.makedirs(target, exist_ok=True)
with tempfile.TemporaryFile() as tmp:
    digest = hashlib.sha256()
    with urllib.request.urlopen(URL, timeout=60) as r:
        while block := r.read(1 << 20):
            digest.update(block)
            tmp.write(block)
    if digest.hexdigest() != SHA256:
        sys.exit("Le modèle de dictée téléchargé n'est pas celui attendu.")
    tmp.seek(0)
    with tarfile.open(fileobj=tmp, mode="r:bz2") as tar:
        for m in tar:
            name = os.path.basename(m.name)
            if m.isfile() and name in WANTED:
                path = os.path.join(target, name)
                with open(path, "wb") as out:
                    src = tar.extractfile(m)
                    while block := src.read(1 << 20):
                        out.write(block)
                os.chmod(path, 0o644)
                WANTED.discard(name)
if WANTED:
    sys.exit(f"Fichiers manquants dans le modèle : {WANTED}")
