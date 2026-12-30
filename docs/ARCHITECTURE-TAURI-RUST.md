# Arsitektur Tauri dan Rust Core

Lumimi dikemas sebagai satu executable per OS: `Lumimi.exe` dengan WebView2
di Windows, atau `Lumimi` dengan WebKitGTK di Linux preview. Shell Tauri
meng-host backend Rust di proses yang sama dan memuat frontend ter-embed.
Bun menjalankan bundling dan test saat pengembangan. Server mandiri
`live2d-core` memakai backend yang sama untuk pengembangan di browser.
Lihat [rencana Linux](PLAN-LINUX.md) dan [status verifikasi](STATUS-LINUX-PORT.md).

## 1. Tanggung jawab komponen

| Komponen | Tanggung jawab |
|---|---|
| [`agent-shell/`](../agent-shell) | Jendela utama dan Pet, dialog folder native, bootstrap Axum, perintah IPC dan input kursor desktop |
| [`core/`](../core) | Rute Axum, konfigurasi, routing model AI, Agent, VTuber, persistensi, operasi model, TTS dan STT |
| [`engine/`](../engine) | Library inferensi SuperTonic dan Whisper yang dipanggil oleh core |
| [`src/client/`](../src/client) dan [`static/js/`](../static/js) | UI, state interaksi, kebijakan speech, direktif dan playback motion |
| [`src/live2d/`](../src/live2d) | Pemuatan rig dan render lokal dengan PixiJS 8 dan Cubism Framework 5-r.5 |

## 2. Shell dan server dalam satu executable

[`agent-shell/src/main.rs`](../agent-shell/src/main.rs) memanggil
`ensure_server` untuk menjalankan Axum di thread Tokio ketika perlu membuka
listener sendiri. [`tauri.conf.json`](../agent-shell/tauri.conf.json) memakai
`frontendDist: "../static"`. Kedua jendela memuat aset dengan
`WebviewUrl::App` (`index.html` dan `pet.html`) agar command aplikasi
tersedia dari origin lokal Tauri.

Paket portable menyertakan `static/` di samping executable. Axum memakai
folder itu untuk klien HTTP seperti browser dev, halaman OBS, dan harness
motion. [`AppPaths`](../core/src/paths.rs) menentukan root dan lokasi data
yang dipakai core. Shell menyimpan satu `AppPaths` pada state Tauri untuk
IPC dan backend. Model, sheet, motion, dan konfigurasi berada di `data/`;
memori kerja Agent berada di `.agent-memory/`, relatif terhadap root aplikasi.

| Lingkungan | Root aplikasi | Aset HTTP |
|---|---|---|
| Windows | Folder executable jika ada `static/index.html`; selain itu cwd | `static/` di root |
| Linux portable | Folder executable bila ada `.lumimi-portable` atau `LUMIMI_LAYOUT=portable` | `static/` di samping executable |
| Linux dev | Root repo saat dijalankan dari checkout | `static/` di repo |
| Linux terpasang | `$XDG_DATA_HOME/lumimi` atau `~/.local/share/lumimi` | Aset paket di luar root data; paket sistem memakai `/usr/share/lumimi/static` |

Di Linux, `LUMIMI_APP_ROOT` dan `LUMIMI_STATIC_DIR` dapat mengatur masing-masing
lokasi secara eksplisit dengan path absolut. Lihat [build dan distribusi](BUILD-AND-DISTRIBUTION.md).

Fitur browser Assistant dan harness visual motion dapat memakai browser
Chromium terpisah sesuai kebutuhan.
Untuk peluncuran Pet dari shell, core memanggil callback yang didaftarkan oleh
`register_pet_host`. Jalur fallback Pet dari core standalone dijelaskan di
[MODES.md](MODES.md#desktop-pet).

## 3. Transport frontend

[Transport TypeScript](../src/client/transport/index.ts) memakai IPC untuk
operasi yang memiliki command shell dan HTTP untuk domain lain, termasuk
chat, Agent, VTuber, dan media. Dalam browser dev, HTTP memakai
`location.origin`. CLI dan OBS menggunakan adapter HTTP yang sama.

| Operasi | Command shell | Jalur pemanggil |
|---|---|---|
| Versi core | `core_version` | `coreVersion`, fallback `GET /api/version` |
| Lokasi backend | `server_port`, `server_token` | `initLoopback` dan verifikasi `GET /api/version` |
| Mode aktif | `get_mode`, `set_mode` | `modeGet` dan `modeSet`, dengan jembatan `GET/POST /api/mode` |
| Impor folder model | `import_model_dialog` | `modelImportDialog`, dialog native dan salin langsung oleh core. Browser memakai pemilih folder dan upload HTTP |
| Jendela Pet | `pet_model`, `pet_no_activate` | Bootstrap membaca `pet_model`, yang saat ini kosong di shell. Windows membuka overlay tanpa fokus; backend Linux tidak menyediakan pengaturan no-activate. Buka/tutup Pet melalui `/api/pet/*` |

### Pemilihan port loopback

- Server standalone membaca `PORT` (default `8310`). Shell memakai port dari
  argumen URL bila diberikan. Saat dibuka tanpa argumen, shell memeriksa
  `8310–8399` untuk port kosong atau server dengan token instalasi yang cocok.
  Jika semua kandidat habis, shell kembali ke `8310`.
- Token deterministik per root aplikasi. Shell dapat memakai server yang sudah
  melayani root yang sama. Peluncuran kedua tetap dapat membuat jendela baru.
  Token ini dipakai untuk identitas instalasi saat discovery.
- Transport embedded memeriksa `core_version` dan, bila tersedia dari
  `server_token`, kecocokan field `instance` di `/api/version`. Jika port
  yang dilaporkan IPC gagal, frontend memeriksa rentang yang sama. Fallback
  kompatibilitas tanpa token memeriksa bentuk versi saja.
- Hasil sukses di-cache. Jika `apiFetch` gagal di tingkat koneksi, transport
  mencoba discovery lagi dan mengulang permintaan sekali bila basis HTTP
  berubah. Pet memakai modul transport yang sama lewat bundel `pet.js`.

### Aturan migrasi IPC per-domain

1. Pakai fungsi core yang sama untuk adapter HTTP dan command shell. Command
   menjadi selubung tipis atas logika domain.
2. Letakkan panggilan IPC domain aplikasi dalam helper bernama di
   `src/client/transport/`. Alihkan call-site dan sesuaikan guard domainnya.
3. Cabut jembatan HTTP sementara per domain setelah jalur IPC terverifikasi
   pada build nyata. Pertahankan adapter eksternal yang didukung.
4. Jalankan render loop, parameter, blend, dan lip-sync di frontend. Backend
   mengirim keputusan semantik, teks, atau audio. Input kursor Pet memakai
   event native, tanpa IPC per frame render.

### Sesi dan agenda harian

`agent-shell/src/daily.rs` menerima IPC dari jendela lokal utama dan Pet.
Hanya jendela utama menulis sesi Companion melalui `companion_session`.
`begin` mengembalikan snapshot dan menaikkan generasi. `finish` atau
`cancel` harus cocok dengan permintaan aktif. `clear` menaikkan epoch.
Ringkasan dan hasil Worker memakai `summary` dan `report`. Tidak ada
endpoint HTTP untuk membaca transkrip sesi.

`agenda_command` menjalankan transaksi di luar thread render. Skema
SQLite v1 ada di [agenda.rs](../core/src/agenda.rs). Revisi mencegah
penimpaan perubahan dari jendela lain. Penyelesaian memakai ID operasi.
Impor menyimpan ID lama agar pengulangan tidak menghidupkan kembali
entri yang sudah dihapus. Ekspor JSON membawa entri, tanpa tabel
penyelesaian dan ID impor. Penjadwal core aktif selama aplikasi hidup.

`companion_settings` membaca konfigurasi tersamarkan, menyimpan preferensi
`companion`, mengelola memori, dan memeriksa kategori proses terdepan
di Windows bila diizinkan. Aktivitas tidak ditulis ke disk atau ke prompt.

Operasi `memory` meneruskan `request.op` (`list`, `add`, `edit`, `forget`)
ke `companion_memory::manage`. Browser dev memakai `GET /api/companion/memory?review=1`
atau `POST /api/companion/memory`. Editor mengirim `previous` untuk menolak
perubahan atas teks yang sudah diganti. `source: user` melindungi tulisan
pengguna dari ekstraksi otomatis, `origin` menandai tulisan manual atau
koreksi atas hasil percakapan. Perubahan memori memberi tahu jendela lain
melalui penanda revisi tanpa isi memori. Pembacaan untuk peninjauan
tidak menambah skor akses.

### Integrasi desktop

Di Windows, `agent-shell/src/desktop.rs` memasang handler pesan pada HWND
utama. Perubahan waktu dan peristiwa bangun menyegarkan agenda. IPC
`desktop_control` hanya menerima pemanggil utama. Preferensi baki, notifikasi
dan pintasan ada di `data/desktop.json`, terpisah dari konfigurasi HTTP.
Startup memakai nilai Lumimi pada Run milik pengguna Windows. Lokasi exe
diperiksa sebelum membatalkan startup agar instalasi lain tetap utuh.
Jendela `capture` memuat `capture.html` dan entry i18n. Jalur agenda
jendela ini hanya menerima penyimpanan entri baru dengan revisi nol.

Di Linux, `agent-shell/src/desktop_linux.rs` memakai command `desktop_control`
yang sama. Respons membawa kemampuan platform; autostart memakai XDG dan
notifikasi memerlukan `notify-send` serta D-Bus sesi. Baki, pintasan global,
dan deteksi proses terdepan tidak tersedia di Linux preview.

Operasi `models` dan `probe` di `companion_settings` tersedia bagi
jendela utama. Keduanya memakai `core/src/local_ai.rs` dengan kebijakan
loopback yang sama seperti Chat. Probe menguji respons streaming dan
permintaan tool fiktif tanpa menjalankan tool. Nama dan konteks model
berasal dari daftar yang dilaporkan server bila ada. Deteksi RAM tersedia
di desktop. Rekomendasi ukuran model merupakan perkiraan awal.

## 4. API Management dan model AI

Kebijakan `companion.ai` disaring di `llm::companion_order` sebelum fallback.
Default `configured` mempertahankan perilaku koneksi lama. `agenda`
menghasilkan nol kandidat. `local` hanya menerima `localId` aktif dengan
provider `openai-compatible` dan IP loopback literal. Klien ini menolak
redirect dan melewati proxy. Layanan lokal tetap dikelola pengguna.
Pembatasan berlaku pada percakapan, intent, ringkasan, ekstraksi,
director dan perilaku Companion. STT, TTS, Worker dan konfigurasi siaran
dikelola terpisah. Uji koneksi eksplisit mencatat waktu dan hasil uji.
Streaming tidak berpindah koneksi sesudah delta pertama.


[`core/src/llm.rs`](../core/src/llm.rs) menentukan urutan kandidat per role.
`order_for_role` mengambil koneksi `enabled: true` dengan role eksplisit
lebih dahulu, lalu koneksi enabled dengan daftar role kosong (wildcard).
Konfigurasi lama tanpa field `enabled` dimigrasikan saat dibaca. Tab **Percakapan**
menampilkan kandidat dan cooldown dari `GET /api/llm/routing`, dan
menyimpan perubahan lewat `POST /api/config`.

Jika daftar kandidat role kosong, `llm::request_order` memakai koneksi
enabled dan mendahulukan `activeId` bila masih aktif. Ini berlaku pada
routing biasa. Untuk Chat, tab Percakapan menyertakan fallback dan pembatasan
`companion.ai`. Role lain menampilkan kandidat role sebelum fallback.
Jalur biasa dan streaming melewati koneksi dalam masa cooldown.
Chat dengan beberapa kandidat mengistirahatkan koneksi 30 detik sesudah
gangguan transport, 408 atau 5xx yang bertahan setelah retry sebelum teks
pertama. Koneksi bisa dipilih kembali setelah jeda saat ada permintaan baru.
Jalur streaming berhenti beralih provider setelah delta pertama atau
pembatalan. EOF tanpa penanda akhir saat menerima SSE dianggap terputus.

Stream chat berakhir dengan event `done`. Saat gagal, `ok: false` disertai
`error`, `status` dari kegagalan terakhir (null bila tak ada percobaan), dan
`noConnection` jika tidak ada kandidat yang diizinkan. Chat memakai status itu
untuk menawarkan pengaturan atau pengiriman ulang. Percobaan ulang memakai
giliran pengguna yang sama. Pesan kesalahan tidak masuk memori.

Role yang dikenal adalah `chat`, `motion`, `sheet`, `assistant`,
`motion-vision`, `behavior`, `memory`, dan `moderation`. Vision motion
hanya memakai koneksi enabled yang ditandai `motion-vision` eksplisit.
Jalur `behavior` memerlukan role eksplisit untuk membuka gate keputusan
remote. SystemOne yang cocok didahulukan dalam mode koneksi biasa. Lihat
[alur moderasi VTuber](MODES.md#ai-vtuber) untuk gate role `moderation`.

## 5. Kontrak data, event dan privasi

- Pertahankan kompatibilitas format `data/config.json`,
  `data/assistant-sessions.json` (maksimal 20 sesi, 60 pesan per sesi),
  `.agent-memory/memory.json`, serta cache `data/sheets/` dengan stamp
  scanner. `GET /api/config` menyajikan proyeksi dengan API key tersamar.
- Mesin TTS bersifat global. Nada, kecepatan dan bahasa tersimpan di sheet
  karakter. Katalog, uji suara dan penyimpanan hanya memakai ulang kunci
  untuk pasangan penyedia dan alamat yang sama. UI mengirim kunci draf
  katalog di header `X-TTS-API-Key`. `POST /api/tts/test` menerima `sample`
  hingga 240 byte dan memakai kalimat bawaan jika kosong atau terlalu panjang.
  Cache audio di RAM dibatasi 16 MiB dan 200 entri. Audio yang lebih besar
  dari batas tetap dikirim tanpa disimpan dalam cache.
- Saat [Laya](LAYA.md) dimatikan, penyimpanan pengaturan menunggu pelepasan
  sesi di thread blocking. Permintaan yang antre memeriksa ulang izin sebelum
  memuat model. ONNX Runtime tetap tersedia bagi TTS. Selama Laya aktif,
  sesi dilepas setelah 60 detik tanpa inferensi. Sesudah 60 detik
  tanpa gerakan kursor panggung atau ucapan, pemilih gerak idle yang memakai
  Laya beralih ke siklus lokal agar sesi bisa dilepas. Fitur lain tetap dapat
  memakai Laya. Permintaan pertama sesudah pelepasan memuat ulang model
  dan dapat melewati batas waktu keputusan.
- Batas `POST /api/sheet` sebesar 6 MiB menampung gambar latar hingga 3 MiB
  (4 MiB dalam base64) beserta parameter, catatan, dan preset.
- Jaga kursor replay Assistant dan VTuber. Assistant memakai bus berurutan
  dengan ring buffer 120 event, di samping SSE untuk hasil ask dan approve.
  Rincian alur panel ada di [MODES.md](MODES.md#panel-assistant).
- Pertahankan [aturan model-agnostic](MODEL-AGNOSTIC-RULES.md), [prioritas data
  user pada sheet](SHEET-SYSTEM.md), dan [validasi motion](MOTION-SYSTEM-SPEC.md)
  di semua adapter. Perbarui guard yang mengekstrak kode asli ketika kontraknya
  berubah.
- Axum bind ke `127.0.0.1` secara default. Adapter HTTP memakai CORS permisif
  untuk WebView dan klien eksternal. `HOST` dapat mengubah alamat bind.
  Tetap jaga batas body per endpoint, pemeriksaan path dan larangan penyajian
  file konfigurasi mentah.
- Inferensi webcam berlangsung di perangkat. Audio mic boleh diproses oleh
  core lokal atau oleh STT di browser. Pengiriman audio ke provider cloud
  hanya berjalan bila user memilih provider tersebut. Detail per permukaan
  ada di [MODES.md](MODES.md) dan [Troubleshooting](TROUBLESHOOTING.md).
- Chat dan Pet memberi `POST /api/stt` header `X-STT-Route`: `local` atau
  `openai:` diikuti alamat konfigurasi dalam bentuk `encodeURIComponent`.
  Sebelum meneruskan WAV ke penyedia, core memeriksa kecocokan tujuan dan
  mengambil kunci dari pembacaan konfigurasi yang sama. Perubahan dari
  lokal ke cloud atau antaralamat menghasilkan HTTP 409. Klien eksternal
  lama tanpa header masih mengikuti konfigurasi server.

## Riwayat migrasi

Backend Bun dan sidecar inferensi sudah dipensiunkan. Saat spike, penggunaan
`WebviewUrl::External` untuk halaman HTTP menyebabkan command aplikasi IPC
ditolak karena origin remote. Itulah alasan shell memakai `frontendDist`
dan `WebviewUrl::App`. Roadmap migrasi lama tersedia di riwayat Git.
