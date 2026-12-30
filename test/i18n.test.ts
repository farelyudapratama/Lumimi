/**
 * test/i18n.test.ts — guard sistem localization.
 *
 * Menjaga tiga kontrak:
 *  1. PARITY  — setiap kunci dict-id ada di dict-en, dan sebaliknya. Menambah
 *     kunci di satu file tanpa pasangannya = gagal di sini.
 *  2. COVERAGE — semua nilai data-i18n* di index.html & pet.html harus jadi
 *     kunci yang dikenal (mencegah typo kunci → UI menampilkan nama kunci).
 *  3. CORE — t(): fallback ke kamus id, fallback terakhir ke nama kunci,
 *     interpolasi {var} dan variabel tak dikenal dibiarkan apa adanya.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "fs";
import { extname, join } from "path";
import { DICT_ID } from "../src/client/i18n/dict-id";
import { DICT_EN } from "../src/client/i18n/dict-en";
import { t } from "../src/client/i18n/index";

const REPO = join(import.meta.dir, "..");

const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "target", "data", "cubism", "i18n"]);
const IGNORE_FILES = new Set([
  "bundle.js",
  "i18n.js",
  "live2d-view.mjs",
  "pet.js",
  "harness-motion.mjs",
  "pixi8.mjs",
  "live2dcubismcore.min.js",
]);

function walkCode(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkCode(full, out);
    else if ([".ts", ".js", ".html"].includes(extname(name)) && !IGNORE_FILES.has(name)) out.push(full);
  }
  return out;
}

function runtimeKeys(): { file: string; key: string }[] {
  const hits: { file: string; key: string }[] = [];
  // Cocokkan literal penuh t("...") / __t("...") / i18n.t("...") / __i18n.t("...")
  // sambil mengabaikan konkatenasi dinamis seperti t("prefix." + x).
  const re = /(?:\b(?:__i18n|i18n)\.)?\b(?:__t|t)\(\s*(["'])([a-zA-Z0-9_]+\.[a-zA-Z0-9_.-]+)\1\s*[,)]/g;
  for (const full of [...walkCode(join(REPO, "src")), ...walkCode(join(REPO, "static"))]) {
    const src = readFileSync(full, "utf8");
    const rel = full.slice(REPO.length + 1);
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const key = m[2];
      // Lewati ekstensi file atau string domain yang bukan kunci kamus.
      if (/\.(js|ts|css|html|json|png|svg|wav|mp3|onnx|bin|txt|md|exe|dll|zip|moc3|cdi3|physics3|pose3|motion3|exp3|model3|jpg|jpeg|webp|wasm)$/i.test(key)) {
        continue;
      }
      hits.push({ file: rel, key });
    }
  }
  return hits;
}

function htmlKeys(file: string): string[] {
  const html = readFileSync(join(REPO, file), "utf8");
  const re = /data-i18n(?:-html|-ph|-title|-aria)?="([^"]+)"/g;
  const keys: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) keys.push(m[1]);
  return keys;
}

describe("i18n dictionaries", () => {
  test("setiap pilihan mesin keputusan dan AI percakapan menjelaskan dampaknya", () => {
    const html = readFileSync(join(REPO, "static/index.html"), "utf8");
    const select = html.match(/<select[^>]+id="decision-mode"[^>]*>([\s\S]*?)<\/select>/)![1];
    const keys = [
      ...Array.from(select.matchAll(/<option value="([^"]+)"/g), m => "impact.decision." + m[1]),
      ...["configured", "local", "agenda"].map(mode => "impact.ai." + mode),
    ];
    for (const dict of [DICT_ID, DICT_EN]) {
      const hints = keys.map(k => dict[k]);
      for (const hint of hints) expect(hint?.length).toBeGreaterThan(30);
      expect(new Set(hints).size).toBe(keys.length);
    }
  });

  test("parity: dict-id ↔ dict-en", () => {
    const id = Object.keys(DICT_ID);
    const en = Object.keys(DICT_EN);
    const onlyId = id.filter((k) => !(k in DICT_EN));
    const onlyEn = en.filter((k) => !(k in DICT_ID));
    expect(onlyId).toEqual([]);
    expect(onlyEn).toEqual([]);
  });

  test("tidak ada nilai kosong", () => {
    for (const [k, v] of Object.entries(DICT_ID)) expect(typeof v === "string" && v.length > 0, `${k} kosong di dict-id`).toBe(true);
    for (const [k, v] of Object.entries(DICT_EN)) expect(typeof v === "string" && v.length > 0, `${k} kosong di dict-en`).toBe(true);
  });

  test("placeholder {var} konsisten antar bahasa", () => {
    const vars = (s: string) => (s.match(/\{(\w+)\}/g) || []).sort().join(",");
    for (const k of Object.keys(DICT_ID)) {
      expect(vars(DICT_EN[k] ?? ""), `placeholder beda pada kunci ${k}`).toBe(vars(DICT_ID[k]));
    }
  });
});

describe("i18n markup coverage", () => {
  for (const file of ["static/index.html", "static/pet.html", "static/vtuber.html", "static/capture.html"]) {
    test(`${file} — semua kunci data-i18n* dikenal`, () => {
      const missing = htmlKeys(file).filter((k) => !(k in DICT_ID) || !(k in DICT_EN));
      expect(missing).toEqual([]);
    });
  }

  test("semua kunci literal t()/i18n.t()/__t() di src/ dan static/ dikenal", () => {
    const missing = runtimeKeys().filter(({ key }) => !(key in DICT_ID) || !(key in DICT_EN));
    expect(missing).toEqual([]);
  });

  test("index.html memuat core i18n via bundle.js; pet.html via i18n.js", () => {
    expect(readFileSync(join(REPO, "static/index.html"), "utf8")).toContain('src="js/bundle.js"');
    expect(readFileSync(join(REPO, "static/pet.html"), "utf8")).toContain('src="js/i18n.js');
  });

  test("elemen ber-data-i18n tidak boleh punya elemen anak — sweep menimpa textContent dan akan menghapusnya (kasus #btn-add-conn)", () => {
    // Tanda bahaya: tag pembuka ber-atribut data-i18n= (bukan -html/-ph/-title/
    // -aria) langsung diikuti tag lain — berarti ada elemen anak yang akan
    // terhapus saat apply() menimpa textContent.
    const dangerous = /<[a-zA-Z]+[^>]*\sdata-i18n="[^"]*"[^>]*>\s*</;
    for (const file of ["static/index.html", "static/pet.html", "static/vtuber.html"]) {
      const hit = readFileSync(join(REPO, file), "utf8").match(dangerous);
      expect(hit === null, `${file} memuat data-i18n pada elemen beranak: ${hit ? hit[0].slice(0, 90) : ""}`).toBe(true);
    }
  });
});

describe("i18n core t()", () => {
  test("kunci dikenal → teks kamus", () => {
    expect(t("chat.send")).toBe("Kirim");
  });

  test("kunci tidak dikenal → jatuh ke nama kunci (tidak pernah crash)", () => {
    expect(t("__kunci_palsu_42__")).toBe("__kunci_palsu_42__");
  });

  test("interpolasi {var} + variabel tak dikenal dibiarkan", () => {
    const out = t("chat.greetName", { name: "Hatsune", tidakAda: "x" });
    expect(out).toContain("Hatsune");
    expect(out).not.toContain("{name}");
  });
});
