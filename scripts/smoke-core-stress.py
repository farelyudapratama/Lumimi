#!/usr/bin/env python3
"""Bounded Linux core stress; temporary data only and no external network."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.request
import urllib.error

spec = importlib.util.spec_from_file_location("smoke_core", Path(__file__).with_name("smoke-core.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


def raw_request(base, path, body, status):
    req = urllib.request.Request(base + path, data=body, headers={"Content-Type": "application/json"})
    try:
        with smoke.HTTP.open(req, timeout=10) as response:
            code = response.status
    except urllib.error.HTTPError as e:
        code = e.code
    assert code == status, (path, code, status)


def stress(binary, instances=4, rounds=24, threads=12):
    with tempfile.TemporaryDirectory(prefix="lumimi-stress-") as tmp:
        root = Path(tmp)
        roots = [root / f"instance {i} 桜" for i in range(instances)]
        ports = set()
        while len(ports) < instances:
            ports.add(smoke.port())
        ports = sorted(ports)
        for path in roots:
            smoke.prepare(path, binary)
        with ExitStack() as stack:
            bases = [stack.enter_context(smoke.serve(r, p, root)) for r, p in zip(roots, ports)]
            ids = [smoke.call(base, "/api/version")["instance"] for base in bases]
            assert len(set(ids)) == instances
            # All network requests are local; writer and reader race only in
            # synthetic config. Final value is last writer, not a prescribed order.
            def worker(worker_id):
                count = 0
                for j in range(rounds):
                    i = (worker_id + j) % instances
                    base = bases[i]
                    engine = ("chromium", "edge", "chrome", "auto")[(worker_id * 3 + j * 5) % 4]
                    smoke.call(base, "/api/config", {"action": "saveBrowser", "browser": {"engine": engine}})
                    cfg = json.loads((roots[i] / "data/config.json").read_text())
                    assert cfg["browser"]["engine"] in ("chromium", "edge", "chrome", "auto")
                    assert smoke.FAKE_SECRET not in json.dumps(smoke.call(base, "/api/config"))
                    assert smoke.call(base, "/health")["status"] == "ok"
                    assert b"Lumimi smoke" in smoke.call(base, "/", raw=True)
                    assert (roots[i] / "data/config.json").stat().st_mode & 0o077 == 0
                    count += 4
                    if j % 8 == 0:
                        raw_request(base, "/api/config", b"{invalid", 400)
                        smoke.call(base, "/api/mode", {"mode": "nonsense"}, status=400)
                        smoke.call(base, "/%2e%2e/outside.txt", status=403)
                        count += 3
                return count

            raw_request(bases[0], "/api/config", b" " * (3 * 1024 * 1024), 413)
            with ThreadPoolExecutor(max_workers=threads) as pool:
                total = sum(pool.map(worker, range(threads)))
            for i, base in enumerate(bases):
                # A deterministic final write after parallel writes tests persistence
                # across process stop/start and proves independent roots.
                engine = ("chromium", "edge", "chrome", "auto")[i % 4]
                smoke.call(base, "/api/config", {"action": "saveBrowser", "browser": {"engine": engine}})
                assert smoke.call(base, "/api/version")["instance"] == ids[i]
            print(f"PASS {instances} independent core instances, {threads} workers, {total} mixed HTTP requests + oversized body; JSON atomic and secret masked")
        for i, (path, p) in enumerate(zip(roots, ports)):
            with smoke.serve(path, p, root) as base:
                assert smoke.call(base, "/api/version")["instance"] == ids[i]
                assert smoke.call(base, "/api/browser/status")["enginePref"] == ("chromium", "edge", "chrome", "auto")[i % 4]
        # Deterministic unwritable-root fixture (a file where a dir is required),
        # and malformed explicit path. No silent fallback to repo or cwd.
        bad = root / "not-directory"
        bad.write_text("fixture")
        for env in ({"LUMIMI_APP_ROOT": str(bad)},
                    {"LUMIMI_STATIC_DIR": "relative"},
                    {"LUMIMI_LAYOUT": "unknown"}):
            with (root / "failure.log").open("wb") as log:
                proc = smoke.spawn(roots[0], smoke.port(), root, log, env)
                try:
                    assert proc.wait(timeout=8) != 0, env
                finally:
                    if proc.poll() is None:
                        proc.kill()
                        proc.wait()
        assert bad.read_text() == "fixture"
        print("PASS restart persistence and three invalid path/layout fail-fast cases")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--binary", type=Path, required=True)
    p.add_argument("--instances", type=int, default=4, choices=range(2, 9))
    p.add_argument("--rounds", type=int, default=24, choices=range(1, 101))
    p.add_argument("--threads", type=int, default=12, choices=range(1, 33))
    a = p.parse_args()
    stress(a.binary.resolve(strict=True), a.instances, a.rounds, a.threads)
