# Troubleshooting

Masalah umum dan solusinya. Detail arsitektur: [`AGENTS.md`](../AGENTS.md) untuk
kontributor, README untuk ringkasan produk.

- **Chat diam total atau panggung kosong?** Belum `bun run build`: `static/js/bundle.js` dan `static/js/live2d-view.mjs` tidak ada (dua-duanya di-gitignore), jadi `window.__agent` tidak terpasang dan renderer tidak termuat. Jalankan build, lalu refresh.
- **Karakter kurang atau terlalu lebay mengikuti mouse?** Panel konfigurasi, slider **Ekspresif kepala/mata/badan (gaze)**: per-model, live-apply, persist lewat Simpan.
- **Diam 30 menit?** Tab AI, **Kelakuan**, **Hidup**, Simpan. Otak membaca `quietMs` langsung dari `window.__appEvents` (live, tanpa restart).
- **0 emosi?** Cek console `[exp3] adopted N`. Kalau 0, model memang tanpa `.exp3`; bikin preset `emosi` di tab Sheet.
- **Motion karakter cuma "bawaan" di Motion Studio?** Semua `.motion3.json` di folder model kini kedetek:
  yang dideklarasikan di `FileReferences.Motions` model3.json DAN yang yatim (adopsi disk via
  `GET /api/model/motions`, console `[motion3] adopted N`). Tiap klip jadi entri terpisah
  (label "model"), termasuk klip di grup bernama `""`. ID mengikuti nama grup
  untuk grup satu klip, atau nama klip untuk grup lain, dengan dukungan alias.
  Re-inspeksi model bila sheet
  masih menunjukkan `motionGroups` lama (cache basi). Cek console `[motion] registry: N klip native`.
- **Motion sekali main lalu tak bisa diputar lagi / idle berhenti?** Sudah dibenerin (revisi
  2026-09-25): bug protokol prioritas framework membuat `_currentPriority` lengket — rebuild
  `bun run build` dan refresh. Klip `Meta.Loop` dihentikan otomatis saat clipUntil habis supaya
  auto-idle kembali.
- **Fetch gagal?** Browser dev memakai `location.origin`. Di `Lumimi.exe`,
  cek port aktual, handshake `/api/version`, dan hasil `initLoopback` dari
  [transport](../src/client/transport/index.ts). Port bisa bergeser saat
  `8310` terpakai.
- **Model CJK 404?** `safeJoin` men-decode `%E7%A5%9E` jadi `神宫白子`, ditangani `core/src/static_serve.rs`.
- **Upload model gagal?** Di Lumimi.exe tombol "Pick Model Folder" memakai
  dialog folder NATIVE lewat IPC (`import_model_dialog`): folder DISALIN
  langsung di disk ke `data/model/<nama>/` — tanpa upload base64 lewat
  WebView. Folder wajib memuat `*.model3.json`; nama model diambil dari stem
  file itu kecuali kamu mengisi kolom nama. Di dev browser (tanpa shell)
  upload jalan lewat JSON base64 ke `/api/upload` atau `/api/import-zip`
  dengan batas body 512 MB khusus dua rute itu. Untuk kegagalan upload
  folder besar, periksa respons HTTP dan ukuran payload base64. Di shell,
  gunakan dialog folder native.
- **Alamat bind server?** Default `127.0.0.1`. Variabel `HOST` mengubah
  alamat bind Axum. `HOST=0.0.0.0` membuka listener ke antarmuka jaringan,
  termasuk API lokal yang tidak memakai autentikasi pengguna.
- **Model blank di headless?** Untuk harness motion, cek status load dan
  hasil capture canvas sinkron. Jendela yang tidak terlihat bisa
  menghentikan rAF. Jalur capture ada di [Motion Studio](MOTION-SYSTEM-SPEC.md).
- **TTS 429 atau suara browser terus?** Kuota provider TTS habis (mis. Gemini free tier); sistem otomatis jatuh ke suara browser. Tunggu reset kuota atau isi billing. Detail provider di menu Mesin Suara.
- **Generate TTS lambat?** Panggung menunggu fase sintesis. Timeout
  `fetchTTSAudio` mulai dari 120 detik dan menyesuaikan panjang teks serta
  terjemahan bahasa. Error atau timeout dapat memicu fallback suara browser.
- **Suara panjang berjeda?** Saat memakai pipeline per segmen, segmen
  berikutnya disiapkan sambil memutar yang sekarang. Mode hemat request
  mengirim satu balasan utuh ke TTS.
- **VTuber Twitch feed kosong padahal "Terhubung"?** Sebagian ISP atau proxy memblokir TMI chat Twitch; coba VPN atau hotspot, atau pakai provider YouTube/mock.
- **Assistant menunggu izin?** Cek kartu persetujuan rencana atau tool.
  Izin "selalu izinkan" berlaku selama runtime dan cakupannya tergantung
  tool. Lihat [Assistant](MODES.md#ai-assistant).
- **STT tidak mulai merekam?** Karakter sedang bicara TTS; push-to-talk sengaja ditolak saat itu (anti-echo, supaya dia tidak mengobrol dengan dirinya sendiri).
- **STT native tidak tersedia?** `GET /api/media/status` menunjukkan
  `stt.compiled` dan `stt.available`. Whisper native di shell perlu
  `cargo build --release -p lumimi --features engine-stt`, CMake,
  LLVM/libclang, dan file model. Chat dengan provider `auto` atau `local`
  memakai STT browser ketika native belum tersedia. Pet memakai server
  langsung dan perlu STT native yang siap atau provider cloud yang dipilih.
  SuperTonic sudah didukung build bawaan dan memakai model yang berbeda.
- **Model suara native belum tersedia?** Unduh lewat panel Mesin Native
  (Pengaturan → Voice Engine). Paket hanya membawa engine. Unduhan
  SuperTonic dan Whisper berasal dari HuggingFace. Core mencari model
  di `engines/models/` dan bisa memakai cache SuperTonic bersama
  `~/.cache/supertonic3` bila lengkap. Status SuperTonic tersedia
  memerlukan 16 file manifest. Tombol Hapus memakai
  `POST /api/media/delete` dan turut membersihkan cache bersama untuk
  SuperTonic.
- **STT native kurang akurat?** Default model `base`. Ganti `stt.engineModel` ke `small` atau `medium` di `data/config.json` (lebih akurat, lebih berat, unduhan lebih besar). Model `tiny` paling ringan tapi paling sering salah kata.
- **STT error "stt.apiKey belum diisi" / "HTTP 401" saat provider `openai`?** Provider cloud ini hanya jalan bila `config.json` punya `"stt": { "provider": "openai", "apiKey": "sk-..." }`; 401/403 berarti kunci salah, 404 berarti `stt.endpoint` tidak memuat `/v1` (isi base URL, mis. `https://api.groq.com/openai/v1` — path `/audio/transcriptions` ditempel otomatis). Audio diunggah ke endpoint itu — provider ini pilihan sadar, tidak pernah default.
