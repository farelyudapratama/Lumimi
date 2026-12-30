# AGENTS.md: Panduan AI Agent untuk repo ini

> **File ini untuk siapa pun yang mengerjakan kode Lumimi: kontributor manusia
> maupun AI agent** (ZCode, Claude Code, Cursor, dsb.). `README.md` adalah
> perkenalan produk untuk pengguna; begitu kamu mulai mengubah kode, file ini
> bersama `docs/` jadi acuan kerja yang **mengikat**. `README.md` sendiri menunjuk
> kontributor ke sini. Jika dokumen dan kode bertentangan, **kode yang benar;
> perbaiki dokumennya.**

> **Branding (rename dieksekusi 2026-09-24).** Produk bernama **Lumimi**. Identitas
> build sudah ikut: `productName` Tauri = `Lumimi`, binary `Lumimi.exe` di Windows
> dan `Lumimi` di Linux, crate shell
> `lumimi` (dibangun `-p lumimi`), `identifier` `com.lumimi.app`, `name` di
> `package.json` = `lumimi`. Lihat [build dan distribusi](docs/BUILD-AND-DISTRIBUTION.md)
> untuk output per OS.
> Yang sengaja TETAP: crate internal `live2d-core` dan `live2d-engine` (nama teknis,
> bukan brand), dan kelas speech `companion`/`companion_proactive` (istilah perilaku
> di `speech-policy.ts`, bukan nama produk).

## Ringkasan proyek

Aplikasi Live2D yang dikendalikan oleh AI: karakter Cubism 4/5 **apa pun** di
`data/model/<nama>/` dianimasikan oleh agent. Dia ngobrol (teks atau STT),
bergerak (directive → MotionRuntime), bersuara (TTS), proaktif saat idle, membaca
mood dari webcam, dan punya mode dasar `stage` plus 3 mode (VTuber, Assistant,
Pet). Backend **Rust** (`core/`, axum HTTP loopback) di-host **in-process di dalam
shell Tauri** (`agent-shell/`): jendela dan server berjalan dalam **satu
executable, satu proses** di Windows dan Linux preview. Inti logika **TypeScript**
(`src/`) dibundel menjadi lima entry frontend (lihat peta kode). Driver
panggung utama dan sebagian UI ada di `static/js/app.js` (dijaga guard).
**Bun = alat build/dev saja** (bundle, test, tsc), bukan runtime. Renderer satu
jalur: **Pixi 8 + Cubism SDK Framework 5-r.5** (teruji dengan Core 6.0.1) di
`src/live2d/view/`; stack lama (Pixi 6 + pixi-live2d) sudah dipensiunkan.

Produk ini juga membawa **Agent** sebagai fitur (loop, registry tool,
dan permission gate di `core/src/agent/`). Jangan tertukar: itu kode produk, bukan instruksi untukmu.

## Urutan baca wajib (mengikat)

| # | Dokumen | Baca sebelum… |
|---|---------|---------------|
| 1 | [`docs/MODEL-AGNOSTIC-RULES.md`](docs/MODEL-AGNOSTIC-RULES.md) | menyentuh **apa pun** yang menyimpulkan makna parameter/role/motion |
| 2 | [`docs/SHEET-SYSTEM.md`](docs/SHEET-SYSTEM.md) | menyentuh sheet, preset, migrasi, atau analisa LLM |
| 3 | [`docs/MOTION-SYSTEM-SPEC.md`](docs/MOTION-SYSTEM-SPEC.md) | menyentuh pipeline motion / Motion Studio |
| 4 | [`docs/MODES.md`](docs/MODES.md) | menyentuh mode, runtime, atau teardown |
| 5 | [`docs/ARSITEKTUR-TARGET.md`](docs/ARSITEKTUR-TARGET.md) | menyentuh kontrak perilaku (concurrency, speech ownership, proactive gate, lifecycle request) — HANYA §§1–18 + §§32–34 + §36; sisanya arsip |
| 6 | [`docs/ARCHITECTURE-TAURI-RUST.md`](docs/ARCHITECTURE-TAURI-RUST.md) | menyentuh **apa pun** terkait backend Rust / shell Tauri / transport (IPC per-domain untuk domain yang sudah migrasi; HTTP loopback = adapter eksternal + jembatan transisi) |
| 7 | [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) | debugging perilaku yang dilaporkan user |
| 8 | [`docs/BUILD-AND-DISTRIBUTION.md`](docs/BUILD-AND-DISTRIBUTION.md) | menyentuh setup, CI, build native, atau packaging |
| — | `docs/STATUS-CUBISM5-EFEK.md` (LOKAL, di-gitignore — handoff sesi pribadi, bukan acuan contributor) | **awal sesi lokal**: baca entri teratas bila file ada · **akhir sesi**: tambah entri baru (tetap lokal, jangan di-push) |

## Perintah & definisi "selesai"

```bash
bun run desktop        # bundle dan jalankan shell native di OS host
bun run build          # WAJIB sebelum run: static/js/bundle.js di-gitignore
bun run test           # unit TS di test/ dan guard legacy
bun run test:unit      # hanya unit test TS
bun run test:guards    # hanya guard legacy
bun run tsc --noEmit    # TypeScript dari bun.lock
cargo test --workspace --locked # test workspace Rust, bagian gate
```

**Selesai** = build bersih + `tsc` bersih + `bun run test` hijau +
`cargo test --workspace --locked` hijau. Tidak ada test yang memanggil jaringan (endpoint LLM di-stub
ke provider `mock`) dan tidak ada test yang menulis `data/config.json`;
pertahankan begitu. `bun test` di-scope ke `test/` (bukan root) supaya file
`.test.js` milik ekstensi browser di `data/browser/profile/` tidak ikut
ter-scan — jangan kembalikan ke `bun test` polos.

## Rilis produksi (build yang diedarkan)

`bun` cuma penjalan skrip; yang meng-compile Rust selalu `cargo`. Urutan rilis:

```bash
bun run setup:core     # WAJIB sekali: unduh Cubism Core ke static/ (dist TIDAK mengunduhnya)
bun run setup:ort      # disarankan: ONNX Runtime host ke engines/runtime/ (tanpa ini diunduh otomatis saat TTS pertama)
bun run dist           # bundle frontend + cargo build --release -p lumimi + rakit paket OS host
```

Windows: hasil `dist/Lumimi/` (portable: `Lumimi.exe` + `static/` + BACA-SAYA.txt) dan, bila
Inno Setup 6 terpasang, `dist/Lumimi-Setup.exe` (installer per-user, tanpa admin).
`bun run build:pet` (`bunx @tauri-apps/cli build`) hanya meng-compile exe-nya saja;
`bun run dist` yang merakit paket lengkap. Linux host membuat
`dist/linux-<arch>/Lumimi/` dan tar.gz; `bun run dist:linux:packages` juga
membuat .deb; `dist:linux:rpm` dan `dist:linux:appimage` opsional, membutuhkan
rpmbuild/appimagetool lokal. AppImage memakai library sistem (bukan bundle
universal). Artifact diverifikasi, tidak menimpa folder rilis berisi data user.
CI native Windows tetap independen; matriks distro/ARM64 dan workflow artefak
Linux preview dijalankan manual, dengan review lisensi sebelum upload.

Jebakan yang harus diingat:

- **Core diunduh terpisah.** `bun run dist` cuma mem-bundle frontend, tidak memanggil
  `setup:core`. Packaging menolak Core yang hilang atau tidak kompatibel. Jalankan
  `setup:core` (atau `bun run build`) dulu.
- **Runtime ONNX Runtime DirectML.** TTS memakai `ort` dengan `load-dynamic`: DLL
  `engines/runtime/onnxruntime.dll` + `onnxruntime_providers_shared.dll` (NuGet
  Microsoft.ML.OnnxRuntime.DirectML 1.22.0) tidak di-commit. `setup:ort` mengunduhnya;
  Linux x64/ARM64 menggunakan CPU ONNX Runtime .so dari NuGet resmi. Manifest
  bersama di scripts/ort-runtime.json (hash paket dan file).
  Core juga mengunduh otomatis saat TTS pertama bila belum ada. `dist` menyalinnya ke
  rilis bila ada. `LUMIMI_TTS_ACCEL=cpu|gpu|auto` dan `LUMIMI_DML_DEVICE=<indeks DXGI>`
  untuk uji; mode `auto` memilih GPU diskrit (DirectML), fallback CPU saat GPU gagal/tak ada.
- **STT native tidak ikut default.** `dist` memanggil cargo tanpa `--features engine-stt`,
  jadi rilis dapat TTS SuperTonic tapi bukan STT Whisper native (STT mode `browser` tetap
  jalan). Untuk mengikutkan STT native, gunakan `bun run dist --stt` (mesin build butuh
  cmake + LLVM/libclang). Flag opsional pada host Windows maupun Linux.
- **Versi produk selaras di semua manifest.** Saat menaikkan versi, ubah
  `package.json`, `agent-shell/tauri.conf.json`, `Cargo.toml` ketiga crate, dan
  fallback `APP_VERSION` di `installer.iss`. Skrip dist meneruskan versi dari
  `package.json` ke ISCC. IPC `core_version` dan `/api/version` melaporkan versi
  crate core lewat `CARGO_PKG_VERSION`. Perbarui `Cargo.lock` dengan
  `cargo update --workspace`.
- **Trace rilis = tag + changelog.** Angka manifest saja bukan trace. Setiap rilis
  ditandai annotated tag `v<semver>` dan punya entri di [`CHANGELOG.md`](CHANGELOG.md);
  ketiganya (bump versi, entri changelog, tag) dibuat pada commit yang sama.
- **Per-OS + writable.** Build untuk OS host; lihat README untuk dependensi
  native. Paket Linux masih preview. Folder portable harus bisa ditulis karena
  `data/` berada di samping executable. Installer Windows memakai
  `%LOCALAPPDATA%\Programs\Lumimi`; instalasi Linux memakai root data XDG.

## Aturan inti (ringkasan; detail wajib di dokumen masing-masing)

1. **Model-agnostic.** Tidak ada id bernomor (`Param91`), nama model, atau range
   spesifik di tabel universal; makna tidak boleh diambil dari indeks array
   (`lipSyncIds[0]`); menulis ke parameter **hanya lewat role space**
   (`pokeRoleRef` / `pokeRoleNorm` / `roleDefault`) yang memetakan skala referensi
   ke range model; kemampuan model diukur dari **disk**, bukan hanya manifest.
   → [`docs/MODEL-AGNOSTIC-RULES.md`](docs/MODEL-AGNOSTIC-RULES.md)
2. **Sistem sheet.** `user` > `ai` **mutlak** (re-inspeksi tidak boleh menghapus
   tulisan user); `paramGroups` ≠ `presets`, dua struktur, jangan digabung;
   benturan nama gerak dicegah saat **simpan**; angka hanya dari engine (LLM tidak
   pernah boleh mengirim range). → [`docs/SHEET-SYSTEM.md`](docs/SHEET-SYSTEM.md)
3. **Motion.** LLM chat memilih id semantik dan properti tingkat tinggi.
   Planner Motion Studio boleh memilih role kanonik atau param ekstra dari
   daftar persetujuan user. Compiler menentukan nilai dari rig, `motion-dsl`
   menjadi gerbang sanitize dan runtime menangani prioritas, blend, serta
   watchdog rAF. → [`docs/MOTION-SYSTEM-SPEC.md`](docs/MOTION-SYSTEM-SPEC.md)
4. **Mode.** Satu mode aktif di core. Pindah panel melepas lifecycle UI lama
   dan menghentikan speech panggung. HTTP `POST /api/mode` dan IPC `set_mode`
   memakai fungsi core yang sama. VTuber berhenti saat mode ditinggalkan.
   Runtime Assistant dan overlay Pet punya kontrol siklus hidup sendiri.
   → [`docs/MODES.md`](docs/MODES.md)
5. **Keamanan & privasi.** `data/config.json` tidak pernah disajikan via HTTP;
   bind loopback default; batas body per endpoint; guard path traversal; **frame
   webcam TIDAK PERNAH di-upload** (inferensi kamera 100% lokal, aturan tak
   berubah). **Audio mic.** Chat dan Pet memakai Whisper in-process lewat
   loopback saat jalur native tersedia. Jika tidak, setelan `auto`/`local`
   memilih inferensi Whisper di browser/webview. Provider cloud hanya dipakai
   bila user memilihnya secara sadar.

## Aturan kerja

- **Satu executable satu proses.** Produk = `Lumimi.exe` di Windows atau
  `Lumimi` di Linux: Tauri + Rust core (library,
  in-process via `ensure_server`) + frontend ter-embed (`frontendDist`). Transport
  internal = IPC per-domain bertahap (aturan di `ARCHITECTURE-TAURI-RUST.md`
  §aturan-migrasi: selubung tipis atas `live2d_core` + helper bernama di
  `transport/` + jembatan dicabut per-domain). HTTP loopback = adapter EKSTERNAL
  (CLI/OBS/dev) plus jembatan transisi; jangan jadikan jalur internal baru. Render
  loop / per-frame tidak pernah lewat IPC. `src/server/` sudah **DIHAPUS** (Batch A
  2026-09-23); seluruh backend ada di `core/src/`, tambah rute/fitur di sana.
- **Satu jalur render.** Stack lama (Pixi 6 + pixi-live2d) sudah dipensiunkan;
  jangan menambah cabang dual-stack. Kepemilikan gerak: framework memutar
  motion/ekspresi/physics/pose plus efek blink/breath/gaze/lipsync (updater ber-gate
  di `Live2DUserModel`); app.js menyumbang liveliness/emosi secara **aditif** lewat
  `pokeAddParam`, jangan menulis SET absolut di atas param yang sama di luar
  aiLock/motion-layer.
- **Panel agent** sudah TS (`src/client/agent/panel/`); `mode-runtime.js` hanya
  bridge `window.__agentPanel.start()`, logic panel baru ditulis di TS.
- **Guard menguji kode asli.** Guard legacy mengekstrak fungsi dari `app.js` via
  `vm`, bukan salinan. Saat mengubah kontrak fungsi yang dijaga, guard ikut
  diperbarui di commit yang sama, bukan dihapus.
- **Invariansi nama.** Logika penyimpulan makna harus tetap benar setelah semua
  nama diganti (`m_001`, hash, bahasa lain). Guard sudah menguji ini (role-mapping);
  kalau menambah logika baru, uji ulang dengan nama yang diganti, dan bila
  distribusi hasilnya kolaps berarti logikanya masih bergantung nama.
- **i18n.** String UI baru wajib ada di **kedua** kamus (`src/client/i18n/`, id +
  en); parity dan coverage dijaga `test/i18n.test.ts`. Kosakata directive
  (`[EMOTION:]` dst.) tetap Indonesia, itu protokol antar-komponen.
- **Bahasa kerja.** Komentar kode, commit, dan dokumen: Indonesia —
  pengecualian: `README.md` berbahasa Inggris (etalase utama) dengan
  padanannya `README-ID.md`. Issue/PR/diskusi bahasa Inggris welcome.
  Pesan commit gaya conventional plus deskripsi Indonesia (lihat `git log`): `feat(ui): …`,
  `fix(core): …`, `docs: …`, `test: …`, `refactor: …`, `chore: …`.

## Jebakan yang sering terjadi

- Jalankan `bun run build` sebelum dev atau build shell. Bundel frontend dan
  Cubism Core hasil setup diabaikan Git. Tanpa bundel, Chat, panggung, atau
  Pet dapat kehilangan fungsinya.
- Hardcode `127.0.0.1:8310` → pakai `location.origin` (frontend) atau `appRoot()`
  (`src/shared/paths.ts`, akar app dev vs exe compile).
- Menulis angka literal ke param role (bypass skala) → gagal senyap, karakter datar;
  rig `eyeOpen` 0..100 menerima nilai `1` sebagai 1% terbuka.
- Timeout absolut pada LLM streaming → pakai **idle timeout** (reset per chunk) saat
  `conn.stream=true`.
- Thinking model (mis. gemini-2.5) memakan budget output untuk reasoning → JSON
  terpotong; gunakan `salvageJSONArrayOfObjects` plus warning eksplisit.
- Sheet di disk adalah **cache scan**, bukan sumber kebenaran; kalau logika
  role-mapping berubah, sheet lama basi dan perlu re-scan.

## Peta kode

```text
core/                        backend Rust (axum, loopback), SATU-SATUNYA backend
                             (src/server/ dihapus Batch A 2026-09-23; logika + testnya
                             semua di core/src/)
  motion_analysis.rs         analisis motion model dari DISK: range observasi,
                             base pose, output physics3 (angka hanya dari engine)
  motion_validation.rs       validator independen draft Motion Asset (advisory;
                             sanitize tetap gerbang akhir)
  agent/motion_tools.rs      tool motion agent bawaan: motion_analyze /
                             motion_validate / motion_save / motion_verify
                             (loop analisis → desain → validasi → verifikasi
                             visual → simpan dengan approval)
  motion_vision.rs           critic visual: harness render → filmstrip 8 frame
                             → LLM role `motion-vision` (koneksi HARUS
                             ditandai eksplisit; model harus menerima gambar)
  rig_report.rs              laporan rig per model dari disk: provenance per
                             param (cdi3 + observasi + physics), modelHash,
                             daftar unclassified → GET /api/model/rig-report
  motion_probe.rs            probe canvas runtime: sweep param di harness
                             (settle physics + capture sinkron + metrik diff
                             piksel) + cross-check VLM → POST /api/model/probe
  (sheet v5)                 probeApprovals.user: hasil approve panel probe
                             ("Setujui Param" di Motion Studio) — override
                             role-mapping tier 0 (mapRoles) + param ekstra
                             untuk beat planner; lihat MOTION-SYSTEM-SPEC §17d
  companion_memory.rs        memory jangka panjang companion (data/
                             companion-memory.json) + keputusan latar role
                             "memory": intent chat→agent, ringkas sesi,
                             ekstraksi memori — semua fail-soft. Agent membaca
                             lewat tool memory_recall (shared, read-only).
                             Session context (RAM) ada di src/client/agent/
                             companion-memory.ts (lihat MODES.md)
  chat_filter.rs             filter komentar penonton (moderasi): blocklist
                             kata milik user (section `chatFilter` config) +
                             mesin keputusan role "moderation" — SystemOne
                             (Jev/Laya) didahulukan, fallback LLM yang
                             DITANDAI eksplisit; dipasang di
                             vtuber.rs::spawn_run SETELAH gerbang
                             dedup/cooldown, fail-open saat mesin gagal.
                             Panel: "Filter Chat" di tab AI (chat-filter.ts)
static/harness-motion.html   halaman harness render critic visual (juga
src/client/harness/          entry build ke-4 harness-motion.mjs) — capture
                             sinkron canvas.toDataURL, tanpa rAF/kompositor
agent-shell/                 shell Tauri: Axum in-process, command IPC, jendela
                             utama dan Pet, serta event kursor native
src/client/transport/        HTTP (apiBase/apiUrl/apiFetch/getJson/postJson),
                             helper IPC mode/versi/impor, discovery loopback
src/shared/                  types, config, llm-client (role routing)
src/client/animation/        easing, motion-dsl, motion-io (dua arah .motion3.json),
                             motion-registry, motion-runtime, motion-compiler
                             (beat → keyframe deterministik), motion-critic
                             (critic numerik kurva), motion-probe (metrik
                             diff piksel probe)
src/client/engine/           motion-taxonomy (klasifikasi klip .motion3.json),
                             native-clips (daftar per-file + alias rename),
                             role-mapping (inferensi role), native-expressions
src/client/agent/            brain + directive-parser → window.__agent
src/client/agent/panel/      Workbench: workbench/workbench-view/workbench-model,
                             stream, transcript, actor, diff, md, registry
                             → window.__agentPanel
src/client/browser/          control plane browser preview/CDP → window.__browserPanel
src/client/shell/            rail projek shell (sesi & project) → window.__shellProjek
src/client/i18n/             core i18n zero-dep + kamus id/en
src/client/pet/              interaksi kursor, reaksi, doze, chat suara Pet
src/build.ts                 keluaran ke static/js/: bundle.js, i18n.js,
                             live2d-view.mjs, harness-motion.mjs, pet.js
src/dist.ts                  bun run dist, rakit paket Windows atau Linux sesuai host
src/cli/agent.ts             bun run agent, REPL Assistant di terminal
src/live2d/                  renderer satu jalur: Pixi 8 + Cubism 5-r.5 (teruji Core 6.0.1)
  view/                      Live2DView (facade + backend tulis) + framing + entry
  Live2DUserModel.ts         pipeline update dua fase + updater efek ber-gate
  Live2DRenderer.ts          draw, tekstur, role/arbiter, setGazeGain
  cubism/                    Cubism Framework 5-r.5 vendored + PATCH renderOrders/blend
static/js/app.js             driver karakter & UI (±9.800 baris), dijaga guard
static/js/mode-runtime.js    switcher mode; panel assistant tinggal bridge
                             window.__agentPanel
static/js/{voice-input,motion-editor,camera-presence}.js
test/                        bun test (unit): frontend TS (motion/i18n/transport/brain)
test/legacy/                 guard legacy: mengekstrak fungsi app.js via vm
data/                        data user, TIDAK di-commit
```

## Jangan

- ❌ Commit `data/` (model berlisensi, `config.json` berisi apiKey, sheet user,
  `.agent-memory/`) atau output build (`static/js/bundle.js`, `static/js/i18n.js`);
  semuanya di-gitignore, jangan dipaksa masuk.
- ❌ Menyetel parameter hanya untuk model yang sedang dites.
- ❌ Menambah regex/id khusus satu model (begitulah 7 pola khusus Ichika dulu
  menyusup).
- ❌ Menggabungkan `paramGroups` dan `presets` jadi satu.
- ❌ Melewatkan teardown UI saat pindah panel atau meninggalkan feed VTuber aktif.
- ❌ Mengirim frame webcam ke server/provider mana pun (tetap mutlak).
- ❌ Mengirim audio mic ke **cloud** sebagai default; loopback lokal (whisper
  in-process di core) boleh, cloud HANYA bila user memilih provider cloud sadar.
- ❌ Memperbaiki balik aturan yang terkunci di `docs/`; kalaupun kelihatan bisa
  disederhanakan, itu sudah dibalik orang dan punya alasan.





