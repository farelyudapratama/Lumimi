#!/usr/bin/env python3
"""Smoke proses core Linux tanpa GUI, network eksternal, atau data pribadi."""
from contextlib import ExitStack, contextmanager
import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
import urllib.error

HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
FAKE_SECRET = "fixture-key-only-not-a-real-key"


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def call(base, path, body=None, status=200, raw=False):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, headers={"Content-Type": "application/json"})
    try:
        with HTTP.open(req, timeout=5) as resp:
            code, content = resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        code, content = exc.code, exc.read()
    assert code == status, (path, code, status)
    return content if raw or code != 200 else json.loads(content)


def prepare(root, binary, broken=False):
    (root / "static").mkdir(parents=True)
    (root / ".lumimi-portable").touch()
    (root / "data" / "model").mkdir(parents=True)
    shutil.copy2(binary, root / "live2d-core")
    (root / "static" / "index.html").write_text("<html>Lumimi smoke</html>", encoding="utf-8")
    config = root / "data" / "config.json"
    config.write_text("{broken" if broken else json.dumps({
        "connections": [{"id": "fixture", "apiKey": FAKE_SECRET, "enabled": False}]
    }), encoding="utf-8")
    (root / "data" / "alias.json").symlink_to(config)
    (root / "data" / "model" / "config-alias.txt").symlink_to(config)
    (root / "outside.txt").write_text("outside fixture", encoding="utf-8")
    (root / "static" / "escape.txt").symlink_to(root / "outside.txt")


def spawn(root, listen_port, cwd, log, extra_env=None):
    env = {k: v for k, v in os.environ.items() if k not in ("DISPLAY", "WAYLAND_DISPLAY")}
    for key in ("LUMIMI_LAYOUT", "LUMIMI_APP_ROOT", "LUMIMI_STATIC_DIR", "LUMIMI_BROWSER_EXECUTABLE"):
        env.pop(key, None)
    env.update(LUMIMI_LAYOUT="portable", HOST="127.0.0.1", PORT=str(listen_port))
    env.update(extra_env or {})
    return subprocess.Popen([str(root / "live2d-core")], cwd=cwd, env=env, stdout=log, stderr=log)


@contextmanager
def serve(root, listen_port, cwd, extra_env=None):
    with (root / "smoke.log").open("w+b") as log:
        proc = spawn(root, listen_port, cwd, log, extra_env)
        base = f"http://127.0.0.1:{listen_port}"
        try:
            deadline = time.monotonic() + 12
            while True:
                assert proc.poll() is None, "standalone core exited"
                try:
                    assert call(base, "/health")["status"] == "ok"
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.15)
            yield base
        except Exception:
            log.seek(0)
            print(log.read().decode(errors="replace"))
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def smoke(binary):
    with tempfile.TemporaryDirectory(prefix="lumimi-core-smoke-") as scratch:
        outer = Path(scratch)
        one, two = outer / "Lumimi with spaces", outer / "Lumimi-桜"
        prepare(one, binary)
        prepare(two, binary, broken=True)
        p1, p2 = port(), port()
        while p2 == p1:
            p2 = port()
        with ExitStack() as stack:
            a = stack.enter_context(serve(one, p1, outer))
            b = stack.enter_context(serve(two, p2, outer))
            assert call(a, "/api/version")["instance"] != call(b, "/api/version")["instance"]
            assert b"Lumimi smoke" in call(a, "/", raw=True)
            assert b"Lumimi smoke" in call(b, "/some-ui-route", raw=True)
            assert FAKE_SECRET not in json.dumps(call(a, "/api/config"))
            assert "connections" in call(b, "/api/config")  # malformed JSON fallback
            for path in ("/config.json", "/CONFIG.JSON", "/alias.json",
                         "/model/config-alias.txt", "/escape.txt", "/%2e%2e/outside.txt"):
                assert FAKE_SECRET.encode() not in call(a, path, status=403, raw=True)
            assert call(a, "/api/mode", {"mode": "assistant"})["active"] == "assistant"
            assert call(b, "/api/mode")["active"] == "stage"
            call(a, "/api/mode", {"mode": "unknown"}, status=400)
            call(a, "/api/no-such-route", status=404)
            reject = call(a, "/api/pet/clickthrough", {"on": True})
            assert not reject["ok"] and not reject["clickThrough"]
            with (two / "collision.log").open("wb") as log:
                collision = spawn(two, p1, outer, log)
                try:
                    assert collision.wait(timeout=8) != 0, "port collision must fail"
                finally:
                    if collision.poll() is None:
                        collision.kill()
                        collision.wait()
            assert call(a, "/health")["status"] == "ok"
        # Installed: assets di paket read-only, cwd acak; XDG writable
        # berisi Unicode/spasi dan tidak mengubah data portable sebelumnya.
        package = outer / "readonly package"
        prepare(package, binary)
        data = outer / "xdg data 桜"
        env = {"LUMIMI_LAYOUT": "installed", "XDG_DATA_HOME": str(data),
               "LUMIMI_BROWSER_EXECUTABLE": str(outer / "missing" / "chromium")}
        (package / "static").chmod(0o555)
        with serve(package, p1, outer, env) as base:
            instance = call(base, "/api/version")["instance"]
            assert b"Lumimi smoke" in call(base, "/", raw=True)
            assert not call(base, "/api/browser/status")["available"]
            assert call(base, "/api/media/status")["tts"]["supertonic"]["runtime"]["supported"]
            call(base, "/api/config", {"action": "saveBrowser", "browser": {"engine": "chromium"}})
            config = data / "lumimi/data/config.json"
            assert json.loads(config.read_text())["browser"]["engine"] == "chromium"
            assert config.stat().st_mode & 0o077 == 0
            assert not (data / "lumimi/static").exists()
        with serve(package, p1, two, env) as base:
            assert call(base, "/api/version")["instance"] == instance
            assert call(base, "/api/browser/status")["enginePref"] == "chromium"
        assert  "fixture" in (package / "data/config.json").read_text()
        (package / "static").chmod(0o755)
        print("PASS installed XDG: separate assets/data, cwd change, permissions, missing browser, persistence")
        print("PASS standalone core: two instances, port conflict, malformed config, path traversal/symlink, mode isolation, no display")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", type=Path, required=True)
    smoke(parser.parse_args().binary.resolve())
