#!/usr/bin/env python3
"""Smoke compositor Wayland nested/headless (Weston), tanpa mengakali izin.
Jalankan di runner non-root dengan bus sesi: dbus-run-session -- python3 ...
Bukan bukti GNOME/KDE atau GPU fisik."""
import argparse
import json
import os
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
def call(base, path, body=None):
    req = urllib.request.Request(base+path,
        None if body is None else json.dumps(body).encode(),
        {"Content-Type": "application/json"})
    with HTTP.open(req, timeout=8) as res:
        return json.loads(res.read())

def stop(proc):
    if proc is None: return
    try: os.killpg(proc.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    try: proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait()

def smoke(binary):
    with tempfile.TemporaryDirectory(prefix="lumimi-wayland-") as tmp:
        root=Path(tmp)
        run=root/"run";run.mkdir(mode=0o700)
        package=root/"app";package.mkdir()
        shutil.copy2(binary,package/"Lumimi")
        shutil.copytree(REPO/"static",package/"static")
        env=dict(os.environ,XDG_RUNTIME_DIR=str(run),WAYLAND_DISPLAY="lumimi-test",
            XDG_SESSION_TYPE="wayland",GDK_BACKEND="wayland",
            LUMIMI_X11_OVERLAY="1",LUMIMI_LAYOUT="portable",HOST="127.0.0.1")
        env.pop("DISPLAY",None)
        for key in ("LUMIMI_APP_ROOT","LUMIMI_STATIC_DIR","APPIMAGE"): env.pop(key,None)
        with socket.socket() as s:
            s.bind(("127.0.0.1",0));port=s.getsockname()[1]
        base=f"http://127.0.0.1:{port}"
        weston=app=None
        try:
            with (root/"weston.log").open("wb") as wl, (root/"app.log").open("wb") as al:
                weston=subprocess.Popen(["weston","--backend=headless-backend.so",
                    "--socket=lumimi-test","--idle-time=0"],env=env,cwd=root,
                    stdout=wl,stderr=wl,start_new_session=True)
                deadline=time.monotonic()+15
                while not (run/"lumimi-test").exists():
                    assert weston.poll() is None and time.monotonic()<deadline,"Weston tidak siap"
                    time.sleep(.2)
                app=subprocess.Popen([str(package/"Lumimi"),"main",base],env=env,cwd=root,
                    stdout=al,stderr=al,start_new_session=True)
                deadline=time.monotonic()+35
                while True:
                    assert app.poll() is None and weston.poll() is None
                    try:
                        if call(base,"/api/version")["core_version"]: break
                    except OSError:
                        if time.monotonic()>=deadline:raise
                    time.sleep(.2)
                # Backend bind mendahului Tauri setup; tunggu Pet host siap.
                deadline=time.monotonic()+20
                while True:
                    result=call(base,"/api/pet/launch",{})
                    if result.get("ok"):break
                    assert app.poll() is None and time.monotonic()<deadline,result
                    time.sleep(.5)
                for _ in range(2):
                    assert call(base,"/api/pet/state")["running"]
                    assert not call(base,"/api/pet/state")["clickThroughSupported"]
                    assert not call(base,"/api/pet/clickthrough",{"on":True})["ok"]
                    assert call(base,"/api/pet/close",{})["ok"]
                    assert not call(base,"/api/pet/state")["running"]
                    time.sleep(.5)
                    assert call(base,"/api/pet/launch",{})["ok"]
                assert call(base,"/api/pet/close",{})["ok"]
                assert call(base,"/health")["status"]=="ok"
                assert app.poll() is None
                print("PASS Wayland nested backend + Pet safe fallback (no global input)")
        except Exception:
            for name in ["weston.log","app.log"]:
                p=root/name
                if p.exists(): print(name,p.read_text(errors="replace")[-4000:])
            raise
        finally:
            stop(app);stop(weston)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--binary",type=Path,required=True)
    smoke(parser.parse_args().binary.resolve())
