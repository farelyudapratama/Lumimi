#!/usr/bin/env python3
"""Run Linux core and inspect shell linkage inside a prepared distro rootfs.

The rootfs must already contain the target runtime dependencies. No package
manager, network download, GUI, or host install is performed by this script.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import time

spec = importlib.util.spec_from_file_location("smoke_core", Path(__file__).with_name("smoke-core.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


def test(rootfs, binary, portable):
    with tempfile.TemporaryDirectory(prefix="lumimi-distro-") as tmp:
        root = Path(tmp)
        (root / "home").mkdir()
        port = smoke.port()
        base = f"http://127.0.0.1:{port}"
        args = [
            "bwrap", "--die-with-parent", "--unshare-user", "--uid", "1000", "--gid", "1000",
            "--ro-bind", str(rootfs), "/", "--dev", "/dev", "--proc", "/proc",
            "--tmpfs", "/tmp", "--bind", str(root), "/tmp/lumimi-run",
            "--ro-bind", str(binary), "/tmp/live2d-core",
            "--setenv", "PATH", "/usr/sbin:/usr/bin:/sbin:/bin",
            "--setenv", "HOME", "/tmp/lumimi-run/home",
            "--setenv", "XDG_DATA_HOME", "/tmp/lumimi-run/xdg",
            "--setenv", "LUMIMI_LAYOUT", "installed",
            "--unsetenv", "LUMIMI_APP_ROOT", "--unsetenv", "DISPLAY",
            "--unsetenv", "WAYLAND_DISPLAY", "--unsetenv", "LUMIMI_BROWSER_EXECUTABLE",
            "--setenv", "HOST", "127.0.0.1", "--setenv", "PORT", str(port),
            "--chdir", "/tmp"
        ]
        if portable:
            args.extend(["--ro-bind", str(portable), "/tmp/lumimi-package"])
            assets = "/tmp/lumimi-package/static"
            shell = "/tmp/lumimi-package/Lumimi"
        else:
            assets = "/usr/share/lumimi/static"
            shell = "/usr/lib/lumimi/Lumimi"
        args.extend(["--setenv", "LUMIMI_STATIC_DIR", assets, "--"])
        ldd = subprocess.run(args + ["/usr/bin/ldd", shell], text=True, capture_output=True, timeout=20)
        assert ldd.returncode == 0 and "not found" not in ldd.stdout + ldd.stderr, ldd.stdout + ldd.stderr
        instance = None
        for n in range(2):
            with (root / "core.log").open("ab") as log:
                proc = subprocess.Popen(args + ["/tmp/live2d-core"], stdout=log, stderr=log)
                try:
                    deadline = time.monotonic() + 15
                    while True:
                        assert proc.poll() is None, "core exited before health"
                        try:
                            if smoke.call(base, "/health")["status"] == "ok":
                                break
                        except OSError:
                            if time.monotonic() >= deadline:
                                raise
                        time.sleep(.15)
                    current = smoke.call(base, "/api/version")["instance"]
                    assert b"Lumimi" in smoke.call(base, "/", raw=True)
                    if n == 0:
                        instance = current
                        smoke.call(base, "/api/config", {"action": "saveBrowser", "browser": {"engine": "chromium"}})
                    else:
                        assert current == instance
                        assert smoke.call(base, "/api/browser/status")["enginePref"] == "chromium"
                    cfg = root / "xdg/lumimi/data/config.json"
                    assert json.loads(cfg.read_text())["browser"]["engine"] == "chromium"
                    assert cfg.stat().st_mode & 0o077 == 0
                except Exception:
                    print((root / "core.log").read_text(errors="replace"))
                    raise
                finally:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
        print("PASS rootfs shell linkage + non-root core with actual package assets, XDG persistence; not GUI or package configuration")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--rootfs", type=Path, required=True)
    p.add_argument("--binary", type=Path, required=True)
    p.add_argument("--portable", type=Path, help="optional portable package when the rootfs has no native package installed")
    a = p.parse_args()
    test(a.rootfs.resolve(strict=True), a.binary.resolve(strict=True),
         a.portable.resolve(strict=True) if a.portable else None)
