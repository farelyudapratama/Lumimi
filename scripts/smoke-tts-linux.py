#!/usr/bin/env python3
"""Smoke TTS CPU nyata. Aset model/runtime resmi harus tersedia lokal.
Tidak mengunduh model, tidak memakai API cloud, tidak menulis data user."""
import argparse
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import wave
import socket

def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]

parser = argparse.ArgumentParser()
parser.add_argument("--binary", type=Path, required=True)
parser.add_argument("--model-dir", type=Path, required=True)
parser.add_argument("--runtime-dir", type=Path, required=True)
parser.add_argument("--bundled-runtime", action="store_true")
parser.add_argument("--whisper-model", type=Path, help="Model ggml-tiny.bin resmi lokal; binary harus engine-stt")
args = parser.parse_args()
with tempfile.TemporaryDirectory(prefix="lumimi-tts-") as scratch:
    p = Path(scratch)
    assets = p / "package/static" if args.bundled_runtime else p / "static"
    assets.mkdir(parents=True)
    (assets / "index.html").write_text("fixture")
    (p / "home").mkdir()
    (p / "engines/models").mkdir(parents=True)
    (p / "engines/models/supertonic3").symlink_to(args.model_dir.resolve(), target_is_directory=True)
    if args.whisper_model:
        (p / "engines/models/ggml-tiny.bin").symlink_to(args.whisper_model.resolve())
        (p / "data").mkdir()
        (p / "data/config.json").write_text(json.dumps({"stt": {
            "provider": "local", "engineModel": "tiny", "language": "id"
        }}))
    runtime = assets.parent / "engines/runtime" if args.bundled_runtime else p / "engines/runtime"
    runtime.mkdir(parents=True)
    for f in args.runtime_dir.glob("*.so"):
        shutil.copy2(f, runtime / f.name)
    listen = port()
    env = dict(os.environ, LUMIMI_APP_ROOT=str(p), LUMIMI_STATIC_DIR=str(assets),
               LUMIMI_LAYOUT="installed", LUMIMI_TTS_ACCEL="cpu", HOME=str(p / "home"),
               HOST="127.0.0.1", PORT=str(listen))
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def call(path, body=None, timeout=5):
        req = urllib.request.Request(f"http://127.0.0.1:{listen}" + path,
            None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with http.open(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()
    with (p / "log").open("wb") as log:
        proc = subprocess.Popen([str(args.binary.resolve())], env=env, stdout=log, stderr=log)
        try:
            for _ in range(100):
                assert proc.poll() is None
                try:
                    if call("/health")[0] == 200:
                        break
                except OSError:
                    time.sleep(.1)
            assert json.loads(call("/api/media/status")[1])["tts"]["supertonic"]["available"]
            status, data = call("/api/tts", {"text": "Halo, ini uji suara lokal.",
                "tts": {"provider": "supertonic", "voice": "F1"}}, timeout=120)
            assert status == 200, (status, data[:500])
            with wave.open(io.BytesIO(data)) as w:
                assert w.getframerate() == 44100 and w.getnchannels() == 1 and w.getnframes() > 100
                print("PASS WAV:", w.getframerate(), w.getnframes(), len(data))
            assert json.loads(call("/api/media/status")[1])["tts"]["supertonic"]["accel"]["active"] == "cpu"
            if args.whisper_model:
                stt = json.loads(call("/api/media/status")[1])["stt"]
                assert stt["compiled"] and stt["available"], stt
                def transcribe(wav):
                    request = urllib.request.Request(f"http://127.0.0.1:{listen}/api/stt",
                        wav, {"Content-Type": "audio/wav"})
                    try:
                        with http.open(request, timeout=120) as resp:
                            return resp.status, json.loads(resp.read())
                    except urllib.error.HTTPError as err:
                        return err.code, json.loads(err.read())
                status, result = transcribe(data)
                assert status == 200 and result.get("text"), (status, result)
                text = result["text"].lower()
                assert any(word in text for word in ["halo", "uji", "suara", "lokal"]), result
                print("PASS native Whisper round trip:", result["text"])
                assert transcribe(b"invalid audio")[0] >= 400
                assert call("/health")[0] == 200
            if args.bundled_runtime:
                assert not (p / "engines/runtime").exists()
                print("PASS read-only resource runtime reused without writable copy")
        finally:
            proc.terminate()
            proc.wait(timeout=10)
            print((p / "log").read_text()[-3000:])
