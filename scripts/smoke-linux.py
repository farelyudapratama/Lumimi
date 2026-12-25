#!/usr/bin/env python3
"""Smoke shell Linux in-process: temporary portable root, no real user data.
Run within a functioning display session, e.g. dbus-run-session -- xvfb-run -a.
No model, external requests or provider credentials required.
"""
import argparse
import json
import os
import re
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.request

REPO = Path(__file__).resolve().parent.parent
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(base, path, data=None):
    req = urllib.request.Request(base + path,
                                 data=None if data is None else json.dumps(data).encode(),
                                 headers={"Content-Type": "application/json"})
    with HTTP.open(req, timeout=8) as response:
        return json.loads(response.read())


def require(condition, msg):
    if not condition:
        raise AssertionError(msg)


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_window(title, present=True):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        tree = subprocess.check_output(["xwininfo", "-root", "-tree"], text=True, timeout=5)
        names = re.findall(r'0x[0-9a-fA-F]+\s+"([^"]+)"', tree)
        found = any("lumimi" in name.lower() and
                    ("pet" in name.lower()) == (title == "Lumimi Pet")
                    for name in names)
        if found == present:
            return
        time.sleep(0.25)
    raise AssertionError(f"window {title!r} present={present} never observed")


def smoke(binary, expect_overlay=False):
    subprocess.check_call(["xwininfo", "-root"], stdout=subprocess.DEVNULL, timeout=5)
    with tempfile.TemporaryDirectory(prefix="lumimi-smoke-") as scratch:
        root = Path(scratch) / "portable with space"
        root.mkdir()
        shutil.copy2(binary, root / "Lumimi")
        shutil.copytree(REPO / "static", root / "static")
        port = free_port()
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, LUMIMI_LAYOUT="portable", HOST="127.0.0.1",
                   XDG_SESSION_TYPE="x11", GDK_BACKEND="x11",
                   LUMIMI_X11_OVERLAY="1" if expect_overlay else "0")
        # Runner smoke X11 saja; jangan mengubah pilihan backend aplikasi produksi.
        # Override root dari lingkungan developer tidak boleh menyentuh data nyata.
        for key in ("LUMIMI_APP_ROOT", "LUMIMI_STATIC_DIR", "WAYLAND_DISPLAY", "APPIMAGE"):
            env.pop(key, None)
        log_path = Path(scratch) / "shell.log"
        with log_path.open("wb") as log:
            # Deliberately use a different cwd, no root/data in the repo.
            process = subprocess.Popen([str(root / "Lumimi"), "main", base], cwd=scratch,
                                       env=env, stdout=log, stderr=log, start_new_session=True)
            try:
                deadline = time.monotonic() + 35
                while True:
                    require(process.poll() is None, "shell exited before startup")
                    try:
                        version = request(base, "/api/version")
                        require(version.get("core_version"), "no core version")
                        break
                    except (OSError, ValueError):
                        if time.monotonic() >= deadline:
                            raise
                        time.sleep(0.3)
                # Server can start before the GUI; the Pet registration is in Tauri setup.
                wait_window("Lumimi")
                require(process.poll() is None, "GUI crashed after core startup")
                require(request(base, "/api/mode")["active"] == "stage", "initial mode")
                with HTTP.open(base + "/", timeout=5) as response:
                    require(b"Lumimi" in response.read(), "static resources missing")
                require(not request(base, "/api/pet/state")["running"], "initial pet active")
                reject = request(base, "/api/pet/clickthrough", {"on": True})
                require(not reject["ok"] and not reject["clickThrough"], "unsafe click-through")
                for _ in range(2):
                    launched = request(base, "/api/pet/launch", {})
                    require(launched.get("ok") and "in-process" in launched.get("how", ""), f"Pet failed: {launched}")
                    wait_window("Lumimi Pet")
                    state = request(base, "/api/pet/state")
                    require(state["running"] and state["shell"] == "tauri", f"Pet state {state}")
                    if expect_overlay:
                        deadline = time.monotonic() + 5
                        while not state["clickThroughSupported"] and time.monotonic() < deadline:
                            time.sleep(.2)
                            state = request(base, "/api/pet/state")
                        require(state["clickThroughSupported"], "X11 overlay sensor did not become ready")
                        require(request(base, "/api/pet/clickthrough", {"on": True})["ok"], "healthy X11 capability rejected")
                        require(request(base, "/api/pet/clickthrough", {"on": False})["ok"], "cannot restore X11 input")
                    else:
                        require(not state["clickThroughSupported"], "fallback must not advertise click-through")
                        require(not request(base, "/api/pet/clickthrough", {"on": True})["ok"], "fallback accepted click-through")
                    require(request(base, "/api/pet/close", {})["ok"], "close failed")
                    require(not request(base, "/api/pet/state")["running"], "Pet left active")
                    wait_window("Lumimi Pet", present=False)
                # Test transisi mode dan error invalid secara terpisah dari UI.
                for mode in ["assistant", "pet", "stage"]:
                    require(request(base, "/api/mode", {"mode": mode})["active"] == mode, "mode switch failed")
                require(process.poll() is None, "shell exited after Pet teardown")
                wait_window("Lumimi")
                print("PASS Linux shell + core, resources, Pet launch/close (twice), overlay requested:", expect_overlay)
            except Exception:
                log.flush()
                print(log_path.read_text(errors="replace")[-8000:])
                raise
            finally:
                # Kill only the isolated child process group owned by this smoke.
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", type=Path, required=True)
    parser.add_argument("--expect-overlay", action="store_true")
    args = parser.parse_args()
    smoke(args.binary.resolve(), args.expect_overlay)
