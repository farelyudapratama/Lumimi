#!/usr/bin/env python3
"""Offline browser-manager smoke: real TCP/WS CDP transport, synthetic peer.

This is NOT a real Chromium rendering or browser-security test. The fixture
never visits a webpage, and has no external-network dependencies.
"""
import argparse
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import shlex
import struct
import sys
import tempfile
import time

spec = importlib.util.spec_from_file_location("smoke_core", Path(__file__).with_name("smoke-core.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
SECRET = "synthetic-password-fixture"


def fixture(profile):
    """Small CDP protocol peer for lifecycle/authorization and AX redaction."""
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == "/json/list":
                result = [{"id": "fixture", "type": "page", "url": "about:blank",
                           "title": "fixture", "webSocketDebuggerUrl": f"ws://127.0.0.1:{self.server.server_port}/devtools/page/fixture"}]
                body = json.dumps(result).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if self.path != "/devtools/page/fixture" or not self.headers.get("Sec-WebSocket-Key"):
                self.send_error(404)
                return
            key = self.headers["Sec-WebSocket-Key"]
            accept = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
            self.send_response(101)
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", accept)
            self.end_headers()
            self.close_connection = True
            url = "about:blank"
            while True:
                header = self.rfile.read(2)
                if len(header) != 2:
                    break
                opcode, length = header[0] & 15, header[1] & 127
                if length == 126:
                    length = struct.unpack("!H", self.rfile.read(2))[0]
                elif length == 127:
                    length = struct.unpack("!Q", self.rfile.read(8))[0]
                assert length < 1024 * 1024
                mask = self.rfile.read(4) if header[1] & 128 else None
                data = self.rfile.read(length)
                if mask:
                    data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
                if opcode == 8:
                    break
                if opcode != 1:
                    continue
                msg = json.loads(data)
                method = msg["method"]
                result = {}
                if method == "Page.navigate":
                    url = msg["params"]["url"]
                    result = {"frameId": "fixture"}
                elif method == "Page.getFrameTree":
                    result = {"frameTree": {"frame": {"url": url}}}
                elif method == "Page.getNavigationHistory":
                    result = {"currentIndex": 0, "entries": [{"id": 1, "url": url, "title": "fixture"}]}
                elif method == "Accessibility.getFullAXTree":
                    result = {"nodes": [
                        {"role": {"value": "button"}, "name": {"value": "Fixture button"}, "backendDOMNodeId": 1},
                        {"role": {"value": "textbox"}, "name": {"value": "Password"}, "value": {"value": SECRET}}
                    ]}
                elif method == "Browser.close":
                    # Core owns/terminates the fixture process shortly after reply.
                    result = {}
                response = json.dumps({"id": msg["id"], "result": result}).encode()
                prefix = (bytes((0x81, len(response))) if len(response) < 126 else
                          bytes((0x81, 126)) + struct.pack("!H", len(response)))
                self.wfile.write(prefix + response)
                self.wfile.flush()
                if method == "Page.navigate" and url.endswith("/disconnect"):
                    # Drop WS while the browser process remains alive.
                    return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    profile.mkdir(parents=True, exist_ok=True)
    (profile / "fixture.pid").write_text(str(os.getpid()))
    (profile / "DevToolsActivePort").write_text(f"{server.server_port}\n/devtools/browser/fixture\n")
    server.serve_forever()


def test(binary):
    with tempfile.TemporaryDirectory(prefix="lumimi-cdp-smoke-") as scratch:
        root = Path(scratch) / "app"
        smoke.prepare(root, binary)
        exe = Path(scratch) / "chromium"
        command = "exec " + shlex.quote(sys.executable) + " " + shlex.quote(str(Path(__file__).resolve())) + ' --fixture "$@"'
        exe.write_text("#!/bin/sh\n" + command + "\n")
        exe.chmod(0o700)
        profile = root / "data/browser/profile"
        profile.mkdir(parents=True)
        (profile / "DevToolsActivePort").write_text("invalid stale port")
        with smoke.serve(root, smoke.port(), Path(scratch), {"LUMIMI_BROWSER_EXECUTABLE": str(exe)}) as base:
            orphan_pid = None
            try:
                assert smoke.call(base, "/api/browser/status")["available"]
                state = smoke.call(base, "/api/browser/open", {})
                assert state["running"] and state["connected"]
                pid = int((profile / "fixture.pid").read_text())
                url = "http://127.0.0.1:34567/fixture"
                smoke.call(base, "/api/browser/navigate", {"url": url}, status=400)
                state = smoke.call(base, "/api/browser/open", {"url": url, "allowPrivate": True})
                assert state["url"] == url and state["originGranted"]
                snap = smoke.call(base, "/api/browser/inspect", {})
                assert "Fixture button" in snap["text"] and SECRET not in snap["text"]
                assert snap["count"] == 2
                assert smoke.call(base, "/api/browser/inspect", {"snapshotId": snap["snapshotId"]})["snapshotId"] == snap["snapshotId"]
                smoke.call(base, "/api/browser/navigate", {"url": "file:///etc/passwd"}, status=400)
                # Kill ONLY our synthetic peer, then verify automatic relaunch.
                os.kill(pid, 9)
                deadline = time.monotonic() + 4
                while smoke.call(base, "/api/browser/status")["running"]:
                    assert time.monotonic() < deadline
                    time.sleep(.05)
                state = smoke.call(base, "/api/browser/navigate", {"url": url})
                assert state["running"] and state["connected"]
                assert int((profile / "fixture.pid").read_text()) != pid
                orphan_pid = int((profile / "fixture.pid").read_text())
                smoke.call(base, "/api/browser/navigate", {"url": url.rsplit("/", 1)[0] + "/disconnect"})
                deadline = time.monotonic() + 4
                while smoke.call(base, "/api/browser/status")["connected"]:
                    assert time.monotonic() < deadline
                    time.sleep(.05)
                assert smoke.call(base, "/api/browser/status")["running"]
                assert smoke.call(base, "/api/browser/open", {})["connected"]
                assert int((profile / "fixture.pid").read_text()) != orphan_pid
                assert not Path(f"/proc/{orphan_pid}").exists(), "old managed browser leaked after CDP-only disconnect"
                orphan_pid = int((profile / "fixture.pid").read_text())
                smoke.call(base, "/api/browser/navigate", {"url": url.rsplit("/", 1)[0] + "/disconnect"})
                deadline = time.monotonic() + 4
                while smoke.call(base, "/api/browser/status")["connected"]:
                    assert time.monotonic() < deadline
                    time.sleep(.05)
                assert smoke.call(base, "/api/browser/navigate", {"url": url})["connected"]
                assert int((profile / "fixture.pid").read_text()) != orphan_pid
                assert not Path(f"/proc/{orphan_pid}").exists(), "old managed browser leaked on automatic CDP reconnect"
                smoke.call(base, "/api/browser/close", {})
                assert not smoke.call(base, "/api/browser/status")["running"]
                smoke.call(base, "/api/browser/navigate", {"url": url}, status=400)
                # Same discovered executable now fails immediately; no stale
                # DevTools file, no leaked process, retry remains possible.
                exe.write_text("#!/bin/sh\nexit 23\n")
                smoke.call(base, "/api/browser/open", {}, status=400)
                state = smoke.call(base, "/api/browser/status")
                assert not state["running"] and not state["connected"] and state.get("error")
                assert smoke.call(base, "/health")["status"] == "ok"
                exe.write_text("#!/bin/sh\n" + command + "\n")
                assert smoke.call(base, "/api/browser/open", {})["connected"]
                print("PASS synthetic CDP TCP/WS: launch, private-origin gate, AX redaction, crash/relaunch, CDP-only reconnect without leaked child, deliberate close, failure/retry")
            finally:
                smoke.call(base, "/api/browser/close", {})
                if orphan_pid is not None:
                    try:
                        cmdline = Path(f"/proc/{orphan_pid}/cmdline").read_bytes()
                        if str(profile).encode() in cmdline and b"--fixture" in cmdline:
                            os.kill(orphan_pid, 9)
                    except (FileNotFoundError, ProcessLookupError):
                        pass


if __name__ == "__main__":
    if "--fixture" in sys.argv:
        profile_arg = next(a for a in sys.argv if a.startswith("--user-data-dir="))
        fixture(Path(profile_arg.split("=", 1)[1]))
    else:
        p = argparse.ArgumentParser(description=__doc__)
        p.add_argument("--binary", type=Path, required=True)
        test(p.parse_args().binary.resolve(strict=True))
