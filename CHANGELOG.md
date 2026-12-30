# CHANGELOG

> Format mengikuti [Keep a Changelog](https://keepachangelog.com/) +
> [SemVer](https://semver.org/). Bahasa kerja repo ini Indonesia; commit dan
> entri di sini ikut konvensi itu.
>
> Catatan kalibrasi: angka `2.0.0` yang sempat hidup di manifest adalah klaim
> internal "parity v1→v2" (arsip Bun lama), bukan klaim rilis publik — produk
> belum pernah punya trace rilis (nol tag). Rilis pertama yang ditandai
> karena itu mulai dari `0.1.0`.

## [Belum dirilis]

### Ditambahkan
- **Preview Linux native** — satu workspace dengan Windows, WebKitGTK, root data
  XDG untuk paket terpasang, ONNX Runtime CPU, dan Pet berjendela biasa secara
  bawaan. Overlay X11 bersifat opsional. Ada paket portable, `.deb`, RPM dan
  AppImage preview, serta CI terpisah per OS.
- **Paket gerak Lumine dan DeepSeek-chan** — 40 koreografi bersama, dengan
  adaptasi per rig yang diverifikasi lewat hash; DeepSeek-chan memiliki
  total 82 klip paket, termasuk pantomim dan interaksi properti.

### Diperbaiki
- Renderer mengenali penggerak sudut yang ditimpa fisika tanpa mengalahkan
  override pengguna. Director memuat hingga 96 deskripsi gerak.
- Browser Assistant memulihkan sesi saat WebSocket CDP putus tanpa meninggalkan
  proses Chromium lama.
- Perakitan paket portable melindungi data pengguna; build menolak artefak
  executable yang salah OS atau arsitektur.

### Verifikasi
- Lihat [status port Linux](docs/STATUS-LINUX-PORT.md) untuk hasil uji native
  Windows, hasil Linux yang tersedia, dan batas preview.

## [0.2.1] — 2026-12-27

### Diperbaiki
- Balasan Chat dan Bacakan teks saya kembali meminta audio ke mesin suara,
  termasuk VOICEVOX, dengan atau tanpa emosi.

### Ditambahkan
- Panduan interaktif untuk koneksi Chat, suara lokal, Laya, dan Jev dengan
  pintasan ke pengaturan serta penjelasan izin pengiriman teks.

## [0.2.0] — 2026-12-27

### Ditambahkan
- **System One lintas fitur** — keputusan kontekstual untuk Chat, Pet, dan VTuber
  dengan Laya multilingual lokal, Jev, atau aturan. Jev dapat dijadikan cadangan
  dengan persetujuan. Analisis gambar Jev eksperimental memerlukan konfirmasi
  setiap pengiriman.
- **Afinitas karakter** — kehangatan sementara, pemulihan hubungan, batas
  perubahan skor, dan pencapaian opsional. VTuber dapat mengenali penonton
  Twitch dan YouTube dari riwayat lokal yang bisa dihapus.
- **Percakapan dan suara** — variasi balasan, rewrite opsional, VOICEVOX dan
  AivisSpeech, transkrip sementara lokal, serta interupsi suara ketika pengguna
  mulai bicara. VTuber bisa memilih komentar dari jendela dua detik.

## [0.1.3] — 2026-12-16

### Added
- **Lumimi untuk pemakaian sehari-hari (PR 01–12)** — paket fitur companion harian; rincian cakupan dan batas verifikasi di `docs/RENCANA-DAILY-COMPANION.md`, perilaku runtime di `docs/MODES.md`.
- **Agenda lokal tanpa API** (`core/src/agenda.rs`) — catatan, pengingat, timer fokus, pengulangan kalender lokal, tunda, selesai/undo, dan riwayat; SQLite v1 transaksional di `data/daily.sqlite3` dengan konflik revisi, impor ID legacy, serta ekspor JSON. Parser perintah lokal (`src/client/shell/agenda.ts`) berjalan sebelum chat dan tidak membatalkan toggle otak.
- **Satu percakapan Chat–Pet** (`core/src/companion_session.rs`) — sesi Companion di RAM (maks. 400 giliran/proses), urutan/epoch/kepemilikan permintaan lewat IPC, transkrip Pet dikirim via BroadcastChannel ber-port shell, satu pemilik suara. Clear Chat mereset percakapan tanpa menghapus agenda atau memori.
- **AI lokal opsional** (`core/src/local_ai.rs`) — Ollama/llama.cpp hanya lewat loopback (proxy/redirect diblokir), probe dua pesan sintetis yang tidak menjalankan tool dan tidak menyalin kunci, serta mode **Agenda saja / AI lokal / Koneksi terpilih** di pengaturan Chat dan Pet. Default routing lama tidak berubah bila preferensi tidak diisi.
- **Status Worker bersama** (`src/client/agent/worker-status.ts`) — Chat dan Workbench memakai satu pembaca status (`approval | busy | idle | off | unknown`); komentar idle ditahan saat Worker sibuk/approval; chip status bisa dibuka lewat keyboard tanpa mengirim ulang tugas atau menyetujui apa pun.
- **Kendali memori** — cari, koreksi, hapus satu/semua, dan jeda ekstraksi di panel "Yang Lumimi ingat"; konflik teks dan hasil ekstraksi lama ditolak.
- **Rutinitas dan ringkasan 7 hari** — preset pagi/malam/kebiasaan, target harian, serta saran pola dari riwayat penyelesaian tujuh tanggal lokal; semua data tetap lokal.
- **Integrasi Windows** (`agent-shell/src/desktop.rs`) — startup per pengguna, baki + notifikasi jumlah pengingat, pintasan `Ctrl+Alt+L` (Chat) dan `Ctrl+Alt+N` (catatan cepat di jendela `capture`), hide-on-close, dan Quit eksplisit dari menu baki.
- **Jendela catatan cepat** (`static/capture.html`) dengan capability `capture`; penyimpanan lewat IPC dan i18n id/en.

### Catatan
- Verifikasi perangkat yang belum dilakukan (lihat `docs/RENCANA-DAILY-COMPANION.md`): siklus sleep/perubahan zona waktu level OS, mic dan akurasi STT nyata, startup login + notifikasi Windows di akun pengguna asli, serta kapasitas model AI lokal di perangkat tujuan.

### Tests
- Gate hijau penuh: `bun run build`, `bunx tsc --noEmit`, `bun run test` (770 unit + 338 guard), `cargo test --workspace` (286 core + 8 engine; 2 ignored).
- Uji baru: `agenda`, `daily`, `companion-desktop`, `worker-status`; perluasan `companion-concurrency` dan `companion-memory`.

## [0.1.2] — 2026-10-12

### Added
- **Agent Workbench dibangun ulang clean-slate ala ZCode** (`src/client/agent/panel/`): dock presence resizable dengan collapse/expand eksplisit, tab dock, transcript/term-log/registry model murni; Fase 3–4 plus visual rework.
- **Plan-approval gate** — rencana agent wajib disetujui user sebelum mutasi pertama; allowlist izin sesi ("selalu izinkan") di kartu approval; kartu approval login.
- **Streaming chat SSE + tombol Stop** — balasan chat mengalir token-demi-token; stop membatalkan end-to-end.
- **Harness agent tangguh** — scheduler antar-task, cancel end-to-end, verifikasi hasil, store observability (`/api/assistant/runs`).
- **API Management terpusat di core** — routing per role, `enabled` eksplisit per koneksi, panel AI baru (daftar koneksi + rencana routing read-only).
- **Dukungan native function-calling** — model FC (gpt-oss dkk.) memanggil tool lewat jalur native provider; tak lagi 400 "tool called a tool".
- **Multi-session assistant** — fungsionalitas antar-sesi + UI.
- **Preferensi engine browser terkontrol** (auto/edge/chrome) + deteksi captcha advisory.
- **Companion** — bubble dihapus, respons penuh di chat; TTS panjang tak terpotong lagi.
- **Filter chat penonton (moderasi komentar)** — komentar audience VTuber kini disaring dua lapis sebelum diproses LLM: blocklist kata/frasa milik user (instan, gratis) dan mesin keputusan opsional via role baru `moderation`. Mesin keputusan memprioritaskan koneksi SystemOne (Jev cloud / Laya lokal) lewat endpoint `v1/systemone` (pola yang sama dengan role `behavior`), fallback ke LLM mana pun yang ditandai role `moderation` eksplisit. Komentar ditahan tetap tampil di feed plus alasan, tapi tidak dibalas; mesin gagal/timeout → fail-open (komentar diteruskan) supaya stream tidak mati. Panel "Filter Chat" baru di tab AI (toggle, blocklist, aturan tambahan bebas) menyimpan via action `saveChatFilter` pada `/api/config`.

### Fixed
- Transport: handshake token instalasi + self-heal port loopback di exe.
- Browser CDP yang ditutup user di-auto-relaunch (task agent tak menggantung lagi); guard auto-relaunch menutup pintu `browser_open` (task browser selalu "CDP terputus"); pesan error jujur & actionable — LLM tak lagi mengarang "ga ada internet"/"tidak aman".
- Panel: transcript re-sync saat task masuk dari luar panel; todo stale tak tampil lagi; spinner berjalan abadi dihapus; model diarahkan jaga status plan; tab dock tanpa scrollbar — label collapse ke ikon saat dock sempit.

### Tests
- Gate hijau penuh: unit bun 611, guard 326, cargo 277 (+11 test filter chat), tsc, build.

## [0.1.1] — 2026-10-04

### Added
- **Memory companion dua lapis** — session context di RAM (jendela terakhir +
  retrieval potongan lama berdasar relevansi + kompresi bergulir via LLM) dan
  long-term memory persisten (`data/companion-memory.json`): retrieval
  relevansi di sisi server, dedupe, `replacesId` untuk koreksi/kontradiksi,
  forget satu/semua, eviksi entri terlemah. Balasan assistant kini ikut masuk
  context; limit efektif 24-pesan dihapus — percakapan panjang tetap menemukan
  konteks awal lewat recent + ringkasan + retrieval.
- **Routing intent chat→agent tanpa command** — gerbang recall longgar +
  klasifikasi makna oleh LLM (role baru `memory`, bisa di-bind ke model murah
  di panel koneksi); tugas diteruskan ke Agent lengkap dengan ringkasan sesi
  + memori relevan; gagal LLM/429 → jatuh ke chat biasa (fail-soft).
- **Tool `memory_recall`** (safe, read-only) di agent — memori companion jadi
  infrastruktur shared: agent bisa menarik fakta user sendiri saat tugas
  membutuhkannya.
- Endpoint `/api/companion/*`: memory (GET/POST/forget/extract), intent,
  summarize.

### Fixed
- Tombol "Clear" chat kini benar-benar mengosongkan sesi otak — dulu hanya
  mengganti referensi properti di `window.__agent`, array internal brain tetap
  terisi. Long-term memory tidak ikut terhapus.

### Tests
- Gate hijau penuh: unit bun 563 (+4), cargo 201 (+5), guard 324, tsc, build.
- Verifikasi E2E lewat browser: binding role `memory` dari panel koneksi
  (simpan → reload → persist), handoff tugas sampai hasil agent muncul di
  chat, clear chat mengosongkan sesi.

## [0.1.0] — 2026-09-24

Rilis pertama dengan trace: tag git + changelog. Merangkum seluruh sejarah
sejak commit awal 2026-08-29 (252 commit).

### Added
- **Lumimi.exe** — satu exe satu proses: shell Tauri (WebView2) meng-host
  backend Rust (`core/`, axum HTTP loopback) secara in-process; dobel-klik
  menyalakan server dan jendela sekaligus.
- **Agent bawaan** sebagai fitur produk: loop obrolan, 21 tool (file, kode,
  perintah dengan kartu persetujuan + cancel), directive gerak `[EMOTION:]`
  yang menggerakkan model lewat MotionRuntime, proaktif saat idle, menyapa
  saat user pergi/balik, deteksi mood dari webcam (inferensi 100% lokal).
- **4 mode runtime** — `stage` (dasar), `vtuber`, `assistant`, `pet`
  (overlay klik-tembus) — satu pintu `POST /api/mode` dengan teardown penuh.
- **Suara lokal** — TTS SuperTonic (4 model ONNX via `ort`) dan STT Whisper
  (`whisper-rs`) jalan in-process di core; mode `browser` sebagai fallback
  tanpa unduhan model.
- **Dukungan model agnostik** — Cubism 4/5 apa pun tinggal impor folder
  `.model3.json`; kemampuan model diukur dari disk (Inspeksi Model), bukan
  dari daftar nama; sistem sheet (`user` > `ai`) dengan re-inspeksi aman.
- **Pipeline motion** — LLM memilih id semantik; `motion-dsl` sebagai satu-
  satunya sanitizer; MotionRuntime pemutar tunggal (priority + blend +
  watchdog rAF); Motion Taxonomy mengklasifikasi klip `.motion3.json`.
- **Panel agent** ala IDE (stream/transcript/diff) dan **Motion Studio**
  untuk mengedit gerak.
- **i18n** id + en (parity dijaga test); protokol directive tetap Indonesia.
- **Transport IPC per-domain** bertahap (core_version, server_port, mode) —
  HTTP loopback tersisa untuk adapter eksternal (CLI/OBS/dev).
- **Landing page statis** (`landing/`) + aset identitas brand.
- **Rilis portable Windows** — `bun run dist` merakit `dist/Lumimi/` +
  installer Inno Setup per-user (tanpa admin).

### Changed
- Rename brand penuh `Live2D Agent`/`Companion` → **Lumimi** (binary, crate
  shell `lumimi`, identifier `com.lumimi.app`, folder rilis, installer,
  ikon).
- Runtime backend pindah Bun → Rust; arsip `src/server/` (Bun) dihapus.
- Renderer satu jalur: **Pixi 8 + Cubism SDK Framework 5-r.5** (teruji Core
  6.0.1); stack Pixi 6 + pixi-live2d + MOC-hack dipensiunkan.

### Removed
- PixiJS 6 dari runtime — `emotion-overlay` diport ke Canvas 2D murni.
- Binary sidecar engine (TTS/STT kini library in-process), `start.bat`
  (digantikan dobel-klik exe), dependensi non-runtime (playwright).

### Gate (terverifikasi pada commit ini)
- 420 unit test TS + 362 guard legacy (7 suite) + 115 test Rust
  (109 core + 6 engine) + `tsc --noEmit` + build — hijau.
- Tanpa test yang memanggil jaringan atau menulis `data/config.json`.

[0.1.0]: https://github.com/farelyudapratama/live2d-agent/releases/tag/v0.1.0
