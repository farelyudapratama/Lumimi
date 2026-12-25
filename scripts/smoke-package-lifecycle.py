#!/usr/bin/env python3
"""Real dpkg lifecycle in a disposable root; no dependency or GUI certification.

Uses an unprivileged bubblewrap user namespace and a read-only host. The
empty package database deliberately lacks dependencies, so --force-depends is
used ONLY in this transaction test; dependency resolution needs a distro VM.
"""
import argparse
import hashlib
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=90)
    if result.returncode:
        raise RuntimeError(f"{shlex.join(map(str,args))}\n{result.stdout}\n{result.stderr}")
    return result.stdout


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def lifecycle(deb, scratch):
    assert os.getuid() == 0, "must run in isolated user namespace"
    root = scratch / "package-root"
    state = root / "var/lib/dpkg"
    state.mkdir(parents=True)
    (state / "status").touch()
    (root / "var/log").mkdir()
    dpkg = ["dpkg", f"--root={root}", f"--admindir={state}",
            f"--log={root}/var/log/dpkg.log", "--force-depends"]
    query = ["dpkg-query", f"--admindir={state}"]
    package = run("dpkg-deb", "-f", str(deb), "Package").strip()
    version = run("dpkg-deb", "-f", str(deb), "Version").strip()
    assert package == "lumimi", package
    old_tree = scratch / "old-tree"
    run("dpkg-deb", "--raw-extract", str(deb), str(old_tree))
    control = old_tree / "DEBIAN/control"
    # Do not execute any unexpected maintainer scripts even in a scratch root.
    assert not any((old_tree / "DEBIAN" / s).exists()
                   for s in ("preinst", "postinst", "prerm", "postrm"))
    old_version = version + "~fixture"
    control.write_text(control.read_text().replace(f"Version: {version}\n",
                                                   f"Version: {old_version}\n", 1))
    older = scratch / "older.deb"
    run("dpkg-deb", "--root-owner-group", "-Zgzip", "--build", str(old_tree), str(older))
    assert run("dpkg-deb", "-f", str(older), "Version").strip() == old_version
    home = root / "home/fixture/.local/share/lumimi"
    data = home / "data/config.json"
    data.parent.mkdir(parents=True)
    data.write_bytes(b'{"fixture":"do not delete"}')
    data.chmod(0o600)
    note = home / "engines/models/user-model.fixture"
    note.parent.mkdir(parents=True)
    note.write_bytes(b"fixture model")
    expected = (digest(data), digest(note))
    binary = root / "usr/lib/lumimi/Lumimi"
    asset = root / "usr/share/lumimi/static/index.html"

    def preserved():
        assert (digest(data), digest(note)) == expected
        assert data.stat().st_mode & 0o077 == 0

    def installed(v):
        assert run(*query, "-W", "-f", "${Version} ${db:Status-Status}", package).strip() == f"{v} installed"
        assert binary.is_file() and binary.stat().st_mode & 0o111 == 0o111
        assert asset.is_file()
        assert digest(binary) == digest(old_tree / "usr/lib/lumimi/Lumimi")
        assert root.stat().st_mode & 0o777 == 0o755
        preserved()

    run(*dpkg, "--install", str(older))
    installed(old_version)
    run(*dpkg, "--install", str(deb))
    installed(version)
    run(*dpkg, "--install", str(deb))
    installed(version)
    run(*dpkg, "--remove", package)
    assert not binary.exists() and not asset.exists()
    preserved()
    run(*dpkg, "--purge", package)
    preserved()
    run(*dpkg, "--install", str(deb))
    installed(version)
    run(*dpkg, "--purge", package)
    assert not binary.exists() and not asset.exists()
    preserved()
    print("PASS dpkg transaction-only: install, upgrade from synthetic older version, reinstall, remove, purge, reinstall; user data intact")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--deb", type=Path, required=True)
    parser.add_argument("--inside-root", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    deb = args.deb.resolve(strict=True)
    if args.inside_root:
        lifecycle(deb, args.inside_root)
        return
    if not shutil.which("bwrap"):
        raise SystemExit("bubblewrap required (no host installation fallback)")
    with tempfile.TemporaryDirectory(prefix="lumimi-dpkg-") as tmp:
        subprocess.run([
            "bwrap", "--die-with-parent", "--unshare-user", "--uid", "0", "--gid", "0",
            "--ro-bind", "/", "/", "--bind", tmp, tmp, "--dev", "/dev", "--proc", "/proc",
            "--setenv", "TMPDIR", tmp,
            "--", sys.executable, str(Path(__file__).resolve()),
            "--deb", str(deb), "--inside-root", tmp
        ], check=True, timeout=180)


if __name__ == "__main__":
    main()
