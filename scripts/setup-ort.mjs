// Setup ONNX Runtime host: manifest yang sama dengan core Rust.
// NuGet 1.22.0 resmi, ekstraksi entri terbatas dan hash sebelum publikasi.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const os = process.platform === "win32" ? "windows" : process.platform;
const arch = {x64: "x86_64", arm64: "aarch64"}[process.arch];
const all = JSON.parse(readFileSync(join(repo, "scripts/ort-runtime.json"), "utf8"));
const a = all[`${os}-${arch}`];
const out = resolve(repo, "engines/runtime");
const verify = (p, f) => existsSync(p) && statSync(p).isFile() && statSync(p).size === f.size &&
  createHash("sha256").update(readFileSync(p)).digest("hex") === f.sha256;
if (!a) {
  console.error("Runtime ONNX belum didukung:", os, arch);
  process.exit(1);
}
const allFiles = [...a.files, ...a.notices];
if (allFiles.every(f => verify(join(out, f.name), f))) {
  console.log("✓", a.description, "sudah terverifikasi", out);
  process.exit(0);
}
mkdirSync(out, {recursive: true});
const tmp = mkdtempSync(join(out, ".ort-"));
try {
  const localPackage = process.env.LUMIMI_ORT_PACKAGE;
  const pkg = localPackage ? resolve(localPackage) : join(tmp, "runtime.zip");
  console.log("→", a.description, localPackage ? "paket lokal" : a.url);
  if (!localPackage) {
    const res = await fetch(a.url, {signal: AbortSignal.timeout(600_000)});
    if (!res.ok) throw new Error("HTTP " + res.status);
    if (res.headers.get("content-length") && Number(res.headers.get("content-length")) !== a.size) throw new Error("ukuran paket salah");
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(pkg, buf);
  }
  if (!verify(pkg, a)) throw new Error("checksum/ukuran paket salah");
  for (const f of allFiles) {
    const dest = join(tmp, f.name);
    if (os === "windows") {
      const quote = s => "'" + s.replaceAll("'", "''") + "'";
      execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead(${quote(pkg)}); try { $e=$z.GetEntry(${quote(f.entry)}); [IO.Compression.ZipFileExtensions]::ExtractToFile($e,${quote(dest)},$false) } finally { $z.Dispose() }`], {stdio:"inherit"});
    } else {
      // unzip -p hanya entri persis dari manifest, tanpa path keluaran arsip.
      writeFileSync(dest, execFileSync("unzip", ["-p", pkg, f.entry], {maxBuffer: f.size + 1}));
    }
    if (!verify(dest, f)) throw new Error("checksum file salah: " + f.name);
  }
  for (const f of [...allFiles].reverse()) renameSync(join(tmp, f.name), join(out, f.name));
  console.log("✓", a.description, out);
} catch (e) {
  console.error("✗", e.message);
  process.exitCode = 1;
} finally {
  rmSync(tmp, {recursive: true, force: true});
}
