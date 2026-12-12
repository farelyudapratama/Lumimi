# GAP AUDIT: sisa follow-up

> Audit awal Phase A/B/C dibuat 2026-09-19. Daftar ini melacak gap
> implementasi dan verifikasi yang masih relevan. Kontrak perilaku ada di
> [ARSITEKTUR-TARGET.md](ARSITEKTUR-TARGET.md) dan perilaku runtime aktif
> dijelaskan di [MODES.md](MODES.md).

## Sisa follow-up

- **Verifikasi runtime visual VTuber overlay (OBS).** Wiring `window.__live2dView`
  sudah ada di `static/vtuber.html` (loadModel + setLipsyncProvider; ekspresi native
  aman no-op bila model tak punya yang cocok). Yang belum tercatat: menjalankan
  verifikasi runtime penuh model + TTS + overlay OBS bersamaan. (§7)
- **Worker satu slot.** `core/src/agent/assistant.rs` menolak task kedua
  ketika busy atau paused. Antrean, cancel berdasarkan ID, dan replacement
  yang mewarisi posisi antrean masih desain (§9–12 ARSITEKTUR-TARGET).
- **Gate proaktivitas Worker.** `brain.ts` mengecek `assistant.busy` dari
  mode, tetapi `core/src/mode.rs` mengembalikan placeholder. Kerja Assistant
  dari Chat atau CLI di mode `stage` belum bisa menahan idle lewat gate itu.
- **STT Pet.** Pet memakai `/api/stt` langsung. Inferensi STT browser dan
  fallback native-ke-browser saat ini hanya ada di panggung utama.
- **Routing chat stream.** Jika kandidat role `chat` kosong, fallback handler
  `/api/chat-stream` dapat mencoba koneksi yang dinonaktifkan. Panel routing
  menampilkan kandidat sebelum fallback. Lihat
  [API Management](ARCHITECTURE-TAURI-RUST.md#4-api-management-dan-model-ai).

## Known by-design (bukan TODO, jangan "diperbaiki" tanpa alasan)

- **Dua kanal tulis manual di order 900 hidup berdampingan:** `AppWriteUpdater`
  (jalur app.js) dan `ArbiterUpdater` (`ParameterArbiter`, praktis dormant di
  integrasi view). `coreModel` sengaja bocor sebagai pintu tulis legacy yang
  ditampung aman.

Saat mengubah kontrak, ikuti gate dan aturan guard di
[AGENTS.md](../AGENTS.md).

## Follow-up motion pipeline (baru diverifikasi 2026-10-17)

Bukan bagian Fase A/B/C, tapi sisa backlog [`PLAN-MOTION-PIPELINE.md`](PLAN-MOTION-PIPELINE.md)
dicatat di sini supaya tidak hilang. Rincian status per fase ada di blok
"Status implementasi" dokumen itu:

- Cache-hash/stale UI untuk **rig report** (approve panel kini memvalidasi
  `modelHash` entri approve, tapi laporan rig-report sendiri masih di-fetch
  ulang tiap buka studio/panel).
- Probe: sweep bersyarat `coupled_with`, atribusi per mesh/drawable, side
  sisi KARAKTER (side `layar_kiri/layar_kanan/tengah` + cross-check
  region-vs-pita-vertikal-konten SUDAH jalan 2026-10-25; sisi karakter
  butuh info arah hadap model).
- Refine LLM terpetaan per `beatId` (server kini refine dengan validator
  generik maks 3x; klien refine per-beat deterministik via panel Terima Batch).
- Feed distribusi jerk native dari disk ke critic numerik (UI masih heuristic;
  `motion-editor.js` saat ini mengirim `{ nativeJerkSamples: null }` —
  placeholder yang terlihat seperti sudah ter-wired padahal tidak).
- holdEnd beats: prompt beats menyuruh LLM "berakhir di pose", tapi compiler
  masih selalu pulang ke base (`returnToDefault` hardcoded) — buat holdEnd
  sungguhan di compiler, atau koreksi promptnya (tambahan 2026-10-24, lihat
  §17c `MOTION-SYSTEM-SPEC.md`).
- Kebijakan layering 4f — SEBAGIAN sudah ada lewat metode lain: `ParameterArbiter`
  (`src/live2d/ParameterArbiter.ts`) sudah menentukan pemenang per param
  (prioritas sumber menang, seri → seq terbaru = deterministik) + `hasConflict`;
  additive berjalan lewat updater ber-gate (blink/breath/look/lipsync) +
  `pokeAddParam`. Yang belum: log pemenang per field, test kebijakan eksplisit,
  dan dua tabel prioritas (arbiter render-side vs playback runtime) belum
  disatukan/diuji (koreksi 2026-10-24 — sebelumnya ditulis "belum ada").
- Fixture multi-model dengan label manual + pengukuran akurasi probe (Fase 5 penuh).
  Panel approve (2026-10-24) sudah menyediakan alur promosi; yang kurang tinggal
  fixture berlabel + metrik akurasi.

Selesai 2026-10-24 (dibangun sebagai "Fase 3 bentuk asli", lihat
`MOTION-SYSTEM-SPEC.md` §17c–§17d): panel approve batch + persist
`probeApprovals.user` (sheet v5), wiring `crossCheck` (region-vs-bbox di panel),
konsumen `modelHash` (badge stale + validasi entri), override role-mapping
tier 0 (`mapRoles` + `setRoleOverrides` runtime), beat kind param di planner
(`probeParams` → `parse_beats` → compiler track `kind:"param"`).
