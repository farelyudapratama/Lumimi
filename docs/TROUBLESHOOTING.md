# Troubleshooting

Masalah umum dan solusinya. Detail arsitektur: [`AGENTS.md`](../AGENTS.md) untuk
kontributor, README untuk ringkasan produk.

- **Aplikasi tidak terbuka setelah dipasang?** Pastikan paket dan
  arsitekturnya cocok. Windows memerlukan WebView2; paket Linux memerlukan
  GTK3, WebKitGTK 4.1 dan library yang kompatibel dengan distro. Lihat
  [build dan distribusi](BUILD-AND-DISTRIBUTION.md).
- **Profil Linux terlihat kosong setelah pindah dari portable?** Portable
  memakai root di samping executable. Paket terpasang memakai
  `$XDG_DATA_HOME/lumimi` (bawaan `~/.local/share/lumimi`). Lihat
  [tabel lokasi data](ARCHITECTURE-TAURI-RUST.md#2-shell-dan-server-dalam-satu-executable).
- **Build paket menolak output lama?** `bun run dist` melindungi output
  yang sudah berisi profil atau perubahan. Gunakan checkout bersih untuk
  membuat paket berikutnya.
- **Chat tidak membalas?** Ketik `Agenda` untuk memeriksa alur lokal.
  Jika daftar muncul, Chat siap dipakai meski belum ada model Live2D.
  Untuk percakapan AI, pilih **Minta jawaban AI**. Jika yang terlihat
  **Chat dan agenda**, periksa koneksi lewat status AI di bawah nama. Saat ada
  pesan kegagalan, buka **Koneksi AI**. Pastikan koneksi untuk chat
  diaktifkan. Untuk akses ditolak, cek kunci dan izin model. Untuk 402,
  cek saldo. Untuk 429, tunggu atau periksa kuota. Setelah memperbaiki
  koneksi, pilih **Coba lagi** tanpa mengetik ulang pesan.
- **Pengingat tidak muncul?** Ketik `Agenda` dan cek waktu yang tersimpan.
  Di desktop, periksa folder data yang berisi `daily.sqlite3`. Di browser
  dev, pakai profil dan origin yang sama. Pengingat yang terlewat muncul
  saat Lumimi dibuka kembali.
- **Pintasan tidak bekerja?** Aktifkan pintasan di Integrasi Windows lalu
  simpan. Jika aplikasi lain memakai salah satu kombinasi, kedua pintasan
  dibatalkan. Bebaskan kombinasi tersebut dan coba lagi.
- **Pengingat Windows tidak muncul?** Aktifkan baki dan notifikasi, lalu
  periksa pengaturan notifikasi Windows. Agenda dalam aplikasi tetap
  menampilkan tenggat. Sebelum memindahkan instalasi portable, matikan
  startup dan simpan. Aktifkan kembali dari lokasi baru.
- **Pengingat Linux tidak muncul di luar Lumimi?** Cek pengaturan notifikasi,
  `notify-send` (paket `libnotify-bin` di Debian/Ubuntu), dan sesi D-Bus
  desktop. Agenda tetap dapat dilihat dari dalam aplikasi. Linux preview
  belum mendukung baki dan pintasan global.
- **Agenda lama belum muncul?** Buka profil asal. Impor pertama memeriksa
  `lumimi.agenda.v1.*` dan menyimpan ID lama. Untuk profil berbeda, pilih
  **Chat → Agenda → Data agenda → Ekspor agenda** lalu impor JSON di
  profil tujuan. Periksa jumlah dan isi sebelum membersihkan salinan lama.
  Ekspor sebelum downgrade. Versi lama tidak membaca SQLite dan tidak
  mendukung seluruh aturan pengulangan.
- **Database gagal dibuka?** Tutup aplikasi dan salin folder data ke
  tempat aman. Periksa ruang serta izin. Untuk memulihkan, gunakan salinan
  database dari aplikasi yang sudah ditutup atau impor ekspor ke instalasi
  bersih. Jangan menimpa berkas yang rusak sebelum membuat salinan.
- **AI lokal tidak merespons?** Pastikan server yang dipilih berjalan,
  model tersedia dan alamat memakai IP loopback seperti
  `http://127.0.0.1:11434/v1`. Aktifkan koneksi dan uji dari **Pengaturan → Percakapan**.
  Tombol uji di daftar koneksi memeriksa jawaban teks. Di desktop,
  **Siapkan AI lokal** juga mendeteksi streaming dan format panggilan
  tool tanpa menjalankan tool. Panduan ini untuk server tanpa kunci API.
  Kapasitas konteks yang dilaporkan model bisa berbeda dari kapasitas
  efektif di komputer ini. Pilih **Agenda saja** untuk menghentikan
  panggilan model bahasa Companion.
- **Tombol Chat tidak merespons dan panggung kosong saat menjalankan dari source?**
  Jalankan `bun run build`, lalu muat ulang. Build menghasilkan
  `static/js/bundle.js` untuk Chat dan `static/js/live2d-view.mjs` untuk
  panggung. Keduanya diabaikan Git.
- **Karakter kurang atau terlalu lebay mengikuti mouse?** Panel konfigurasi, slider **Ekspresif kepala/mata/badan (gaze)**: per-model, live-apply, persist lewat Simpan.
- **Mata melirik tetapi kepala diam?** Bila physics menulis penuh ke sudut
  kepala/badan, `src/live2d/physics-drivers.ts` mencari input rotasi tunggal
  yang mengendalikan sudut itu. Renderer dan panggung memakai input tersebut
  juga untuk sheet lama. Override pengguna tetap didahulukan. Jalur dengan
  beberapa input, arah terbalik, atau sumber ambigu tidak dipilih otomatis.
- **Diam 30 menit?** Buka **Pengaturan → Percakapan → Inisiatif**, pilih **Hidup**, lalu **Simpan**. Perubahan `quietMs` berlaku tanpa memulai ulang.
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
- **Fetch gagal?** Browser dev memakai `location.origin`. Di aplikasi desktop,
  cek port aktual, handshake `/api/version`, dan hasil `initLoopback` dari
  [transport](../src/client/transport/index.ts). Port bisa bergeser saat
  `8310` terpakai.
- **Model CJK 404?** `safeJoin` men-decode `%E7%A5%9E` jadi `神宫白子`, ditangani `core/src/static_serve.rs`.
- **Impor karakter gagal?** Di aplikasi desktop tombol **Pilih folder** memakai
  dialog folder NATIVE lewat IPC (`import_model_dialog`): folder DISALIN
  langsung di disk ke `data/model/<nama>/` — tanpa upload base64 lewat
  WebView. Folder wajib memuat `*.model3.json`; nama model diambil dari stem
  file itu kecuali kamu mengisi kolom nama. Di dev browser (tanpa shell)
  upload jalan lewat JSON base64 ke `/api/model/upload` atau `/api/model/import-zip`
  dengan batas body 512 MB khusus dua rute itu. Untuk kegagalan upload
  folder besar, periksa respons HTTP dan ukuran payload base64. Di shell,
  gunakan dialog folder native. Jika dialog tidak muncul pada Linux, periksa
  layanan `xdg-desktop-portal` dan backend portal untuk sesi desktop.
- **Alamat bind server?** Default `127.0.0.1`. Variabel `HOST` mengubah
  alamat bind Axum. `HOST=0.0.0.0` membuka listener ke antarmuka jaringan,
  termasuk API lokal yang tidak memakai autentikasi pengguna.
- **Model blank di headless?** Untuk harness motion, cek status load dan
  hasil capture canvas sinkron. Jendela yang tidak terlihat bisa
  menghentikan rAF. Jalur capture ada di [Motion Studio](MOTION-SYSTEM-SPEC.md).
- **Latar belum tersimpan?** Pilih gambar PNG, JPG, WebP, atau GIF hingga
  3 MB di **Karakter → Latar Panggung**. Setelah pratinjau muncul, pilih
  **Simpan karakter**. **Simpan suara** hanya menyimpan pengaturan suara.
- **Suara tidak terdengar?** Buka **Pengaturan → Suara → Coba suara**.
  Tes bisa dijalankan sebelum mengimpor karakter. Jika contoh berhasil,
  pilih **Simpan suara** lalu gunakan **Bacakan teks saya** di Chat.
- **TTS 429 atau suara browser terus?** Periksa kuota penyedia jika muncul
  429. Mode **Otomatis** memakai suara sistem jika SuperTonic belum tersedia.
  Jika kamu mengganti layanan atau alamat, isi ulang kunci API bila diperlukan.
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
- **Lumimi masih menyebut hal yang sudah dihapus?** Buka **Chat → Memori**
  untuk memeriksa ingatan yang tersimpan. Jika teks lama masih ada di
  percakapan, **Bersihkan chat** menghapus konteks Chat dan Pet. Salinan
  yang pernah kamu simpan ke Agenda tetap ada.
- **Tidak ingin disapa saat bekerja?** Buka **Chat → Sapaan**, lalu pilih
  **Jeda sapaan 1 jam** atau tetapkan jam tenang. Jika jeda sudah selesai
  tetapi sapaan belum muncul, periksa izin sapaan, sesi fokus, pengaturan
  Inisiatif, dan koneksi AI.
- **Mikrofon tidak menangkap suara?** Pilih **Mic → Uji mic** di Chat atau
  **Bicara → Uji mic** di Pet. Periksa izin mikrofon di OS atau browser.
  Jika indikator tidak bergerak, coba perangkat lain. Akhiri
  rekaman di jendela lain sebelum merekam lagi.
- **Bahasa transkrip keliru?** Untuk Whisper di browser, ubah **Bahasa
  ucapan** ke bahasa yang akan digunakan atau pilih **Deteksi otomatis**.
  Di Chat biarkan kirim otomatis tidak dicentang agar bisa menyunting teks.
- **Pet sulit diklik?** Di jendela utama pilih **Pet → Matikan klik tembus**.
  **Kembali ke Chat** membiarkan Pet terbuka. Untuk menutupnya pilih **Tutup Pet**.
- **Tombol klik-tembus tidak ada di Linux?** Jendela Pet biasa, termasuk di
  Wayland, tidak mengaktifkan klik-tembus. Overlay preview hanya tersedia
  pada sesi X11 berkompositor dengan `LUMIMI_X11_OVERLAY=1` dan sensor aktif.
- **STT native tidak tersedia?** `GET /api/media/status` menunjukkan
  `stt.compiled` dan `stt.available`. Whisper native di shell perlu
  `cargo build --release -p lumimi --features engine-stt`, CMake,
  LLVM/libclang, dan file model. Chat dan Pet dengan provider `auto` atau `local`
  memakai STT browser ketika native belum tersedia. Unduhan pertama memerlukan
  akses ke jsDelivr dan Hugging Face. Jika unduhan gagal, periksa koneksi
  dan rekam ulang.
  SuperTonic sudah didukung build bawaan dan memakai model yang berbeda.
- **Model suara native belum tersedia?** Buka **Pengaturan → Suara →
  Unduhan suara dan mikrofon**. Paket hanya membawa engine. Unduhan
  SuperTonic dan Whisper berasal dari HuggingFace. Core mencari model
  di `engines/models/` dan bisa memakai cache SuperTonic bersama
  `~/.cache/supertonic3` bila lengkap. Status SuperTonic tersedia
  memerlukan 16 file manifest. Tombol Hapus memakai
  `POST /api/media/delete` dan turut membersihkan cache bersama untuk
  SuperTonic.
- **STT native kurang akurat?** Default model `base`. Ganti `stt.engineModel` ke `small` atau `medium` di `data/config.json` (lebih akurat, lebih berat, unduhan lebih besar). Model `tiny` paling ringan tapi paling sering salah kata.
- **STT error "stt.apiKey belum diisi" / "HTTP 401" saat provider `openai`?** Provider cloud ini hanya jalan bila `config.json` punya `"stt": { "provider": "openai", "apiKey": "sk-..." }`; 401/403 berarti kunci salah, 404 berarti `stt.endpoint` tidak memuat `/v1` (isi base URL, mis. `https://api.groq.com/openai/v1` — path `/audio/transcriptions` ditempel otomatis). Audio diunggah ke endpoint itu — provider ini pilihan sadar, tidak pernah default.
