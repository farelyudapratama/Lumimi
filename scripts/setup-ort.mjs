/**
 * setup-ort.mjs — unduh DLL ONNX Runtime DirectML (Microsoft) ke
 * engines/runtime/ supaya TTS SuperTonic bisa memakai GPU (DirectML) dan
 * fallback CPU di dalam proses yang sama.

 * Runtime ini juga diunduh otomatis oleh core saat TTS pertama bila belum
 * ada; script ini hanya mempercepat / menyiapkan paket offline (mis. untuk
 * `bun run dist` yang menyalin engines/runtime ke folder rilis).

 * Sumber resmi: paket NuGet Microsoft.ML.OnnxRuntime.DirectML 1.22.0
 * (API version 22, cocok dengan crate ort 2.0.0-rc.10).
 *
 * Jalur: bun run setup:ort
 */
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const VERSION = "1.22.0";
const URL = `https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime.directml/${VERSION}/microsoft.ml.onnxruntime.directml.${VERSION}.nupkg`;
const OUT_DIR = "engines/runtime";
const FILES = [
  ["runtimes/win-x64/native/onnxruntime.dll", "onnxruntime.dll", 1_000_000],
  ["runtimes/win-x64/native/onnxruntime_providers_shared.dll", "onnxruntime_providers_shared.dll", 1_000],
];

function ok() {
  return FILES.every(([, name, min]) => {
    const p = join(OUT_DIR, name);
    return existsSync(p) && statSync(p).size >= min;
  });
}

if (ok()) {
  console.log("✓ ONNX Runtime DirectML sudah ada di", OUT_DIR, "— skip (hapus dulu bila ingin unduh ulang)");
  process.exit(0);
}

if (process.platform !== "win32") {
  console.error(`✗ ONNX Runtime DirectML hanya untuk Windows (platform: ${process.platform})`);
  process.exit(1);
}

const tmp = join(tmpdir(), `lumimi-ort-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const pkg = join(tmp, `ort-directml-${VERSION}.nupkg`);

try {
  console.log(`→ Mengunduh ONNX Runtime DirectML ${VERSION}...`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`HTTP ${res.status} untuk ${URL}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1_000_000) throw new Error(`paket terlalu kecil (${buf.length} byte)`);
  writeFileSync(pkg, buf);

  mkdirSync(OUT_DIR, { recursive: true });
  // PowerShell sudah tersedia di Windows; .NET ZIP bisa memilih entri spesifik
  // tanpa mengekstrak seluruh paket (yang berisi build platform lain).
  const ps = [
    "Add-Type -AssemblyName System.IO.Compression.FileSystem",
    `$zip = [System.IO.Compression.ZipFile]::OpenRead('${pkg.replace(/'/g, "''")}')`,
    "try {",
    ...FILES.map(([entry, name]) => {
      const out = join(process.cwd(), OUT_DIR, name).replace(/'/g, "''");
      return `  $e = $zip.Entries | Where-Object { $_.FullName -eq '${entry}' }; if (-not $e) { throw 'entri ${entry} tidak ada' }; [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, '${out}', $true)`;
    }),
    "} finally { $zip.Dispose() }",
  ].join("\n");
  execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: "inherit" });

  if (!ok()) throw new Error("file hasil ekstrak tidak lengkap");
  for (const [, name] of FILES) {
    console.log(`✓ ${join(OUT_DIR, name)} (${(statSync(join(OUT_DIR, name)).size / 1024 / 1024).toFixed(2)} MB)`);
  }
} catch (e) {
  console.error("✗ Gagal menyiapkan ONNX Runtime DirectML:", e?.message || e);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
