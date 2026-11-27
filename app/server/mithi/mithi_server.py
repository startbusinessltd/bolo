"""Mithi v2 Flash speech server for Bolo (lean: audio only, no debug traces).

    MITHI_MODEL_DIR=<folder with run.py + *.safetensors>  python mithi_server.py

POST /speak {text, lang, voice}  -> audio/wav (16-bit PCM, 24 kHz); header X-Synth-Ms = time spent synthesising
GET  /api/info                   -> voices, languages, threads (also used as the health check)
Env: MITHI_HOST (127.0.0.1), MITHI_PORT (8765), MITHI_THREADS (4)
"""
import io, os, sys, threading, time

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.environ.get("MITHI_MODEL_DIR") or os.path.join(HERE, "model")
if not os.path.isfile(os.path.join(MODEL_DIR, "run.py")):
    raise SystemExit(f"Mithi model not found in {MODEL_DIR} (set MITHI_MODEL_DIR)")
sys.path.insert(0, MODEL_DIR)
os.chdir(MODEL_DIR)

THREADS = int(os.environ.get("MITHI_THREADS", "4"))
torch.set_num_threads(THREADS)
torch.set_grad_enabled(False)
try:
    torch.set_flush_denormal(True)      # denormals make CPU convolutions crawl on quiet audio
except Exception:
    pass

from run import Mithi  # noqa: E402
import mithi_tts.tts as T  # noqa: E402

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from pydantic import BaseModel  # noqa: E402
import uvicorn  # noqa: E402

SR = 24000
t0 = time.time()
tts = Mithi(device="cpu")
LOAD_SECONDS = round(time.time() - t0, 2)
t0 = time.time()
for _text, _lang, _voice in (("नमस्ते", "hi", "vaidehi"), ("Hello.", "en", "anirban"), ("Nice! How are you today?", "en", "ahana")):
    tts.synthesize(_text, lang=_lang, voice=_voice)          # warm the normaliser, espeak and the conv kernels
print(f"Mithi ready: load {LOAD_SECONDS}s, warm-up {round(time.time() - t0, 1)}s, threads {THREADS}", flush=True)

LOCK = threading.Lock()      # one synthesis at a time: two at once on a CPU are slower than one after the other


def wav_bytes(audio):
    """16-bit PCM WAV without soundfile (one dependency less on the server)."""
    pcm = (np.clip(audio, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
    import struct
    head = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, SR, SR * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm))
    return head + pcm


class Req(BaseModel):
    text: str
    lang: str = "en"
    voice: str = "anirban"


app = FastAPI(title="Mithi v2 Flash for Bolo")


@app.get("/api/info")
def info():
    return {"voices": tts.voices, "langs": T.fe.LANGS, "sample_rate": SR, "load_seconds": LOAD_SECONDS, "device": "cpu", "threads": torch.get_num_threads()}


@app.post("/speak")
def speak(r: Req):
    if r.lang not in T.fe.LANGS:
        raise HTTPException(400, f"unknown language {r.lang}")
    if r.voice not in tts.voices:
        raise HTTPException(400, f"unknown voice {r.voice}")
    text = r.text.strip()[:600]
    if not text:
        raise HTTPException(400, "empty text")
    with LOCK:
        t = time.time()
        try:
            with torch.inference_mode():
                audio = tts.synthesize(text, lang=r.lang, voice=r.voice)
        except Exception as e:  # noqa
            raise HTTPException(500, f"{type(e).__name__}: {e}")
        ms = int((time.time() - t) * 1000)
    return Response(wav_bytes(audio), media_type="audio/wav", headers={"X-Synth-Ms": str(ms), "X-Audio-Ms": str(int(len(audio) * 1000 / SR))})


if __name__ == "__main__":
    uvicorn.run(app, host=os.environ.get("MITHI_HOST", "127.0.0.1"), port=int(os.environ.get("MITHI_PORT", "8765")), log_level="warning")
