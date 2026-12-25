/**
 * Cubism Core resmi untuk Framework 5-r.5. URL lama /cubismcore/ menyajikan
 * Cubism 5.2 (legacy), bukan Core 6.x. Jangan mempublikasikan Core tersendiri
 * di repo; patuhi Live2D Proprietary Software License Agreement.
 */
import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { isCompatibleCubismCore } from "./core-compat.mjs";

const OUT = "static/js/live2dcubismcore.min.js";
// Jalur Cubism 5.3 yang dicantumkan situs resmi Live2D, bukan "Latest".
const SOURCE = "https://cubism.live2d.com/sdk-web/core/06/live2dcubismcore.min.js";
const tmp = OUT + "." + process.pid + ".tmp";
try {
  const previous = await readFile(OUT, "utf8").catch(e => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (previous && isCompatibleCubismCore(previous)) {
    console.log("✓ Core 6.x kompatibel sudah ada di", OUT);
    process.exit(0);
  }
  if (previous) console.warn("Core lokal tidak kompatibel dengan Framework 5-r.5 — mencoba Core 6.x resmi.");
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const source = await res.text();
  if (!isCompatibleCubismCore(source)) throw new Error("Core tidak punya API minimum moc v6 / render order");
  await writeFile(tmp, source, { flag: "wx" });
  await rename(tmp, OUT);
  console.log("✓ Cubism Core 6.x terunduh:", OUT);
} catch (e) {
  console.error("✗ Gagal menyiapkan Core kompatibel:", e?.message || e);
  console.error("Unduh SDK Web 5-r.5 resmi (https://www.live2d.com/sdk/download/web/), lalu salin Core/live2dcubismcore.min.js ke static/js/.");
  process.exitCode = 1;
} finally {
  await rm(tmp, { force: true }).catch(() => {});
}
