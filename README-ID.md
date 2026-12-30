<p align="center">
  <img src="assets/lumimi-logo.svg" width="128" alt="Logo Lumimi">
</p>

# Lumimi

> **English version: [`README.md`](README.md).**

> Teman Live2D di desktop-mu: dia mengobrol, bergerak, bersuara, dan tetap hidup saat kamu sibuk.

Lumimi menghidupkan model Live2D jadi teman yang bisa diajak bicara. Kamu ketik atau bicara,
dia menjawab dengan suara sambil menggerakkan badan, dan saat kamu
pergi dia tetap melakukan sesuatu: bergumam sendiri, menyapa saat kamu kembali. Semua jalan di satu aplikasi kecil di mesinmu sendiri.

[Instalasi Windows](#windows) · [Linux preview](#linux-preview) · [Jalankan dari source](#jalankan-dari-source)

## Apa yang bikin Lumimi berbeda

**Impor model Live2D sendiri.** Pilih folder model Cubism 4 atau 5 yang
berisi `.model3.json`, atau impor ZIP. Lumimi mendeteksi ekspresi dan gerak
yang tersedia. Kemampuan karakter mengikuti aset dan parameter pada rig.

**Aktingnya ikut isi obrolan.** Jawabannya bukan teks datar. Kalau dia bilang senang, badannya
ikut senang; kalau malu, tatapannya kabur. Kamu bisa atur seberapa ekspresif dia per sendi.

**Kerja bersama Assistant.** Ia bisa membaca file, mencari kode, dan
menjalankan perintah di folder kerja. Panel meminta persetujuan untuk tool
mutasi kecuali tindakan itu sudah diizinkan untuk sesi tersebut. Tab Review
bisa memulihkan snapshot perubahan dari tool file yang didukung selama
runtime masih hidup.

**Ngobrol pakai suara.** SuperTonic berjalan lokal setelah modelnya dipasang.
Pilih **Mic** di Chat atau **Bicara** di Pet. **Uji mic** memperlihatkan
tingkat suara tanpa mengirim rekaman. Chat menaruh hasilnya di kolom pesan
agar bisa kamu sunting. Pet langsung mengirim teks setelah kamu berhenti
bicara. Pada setelan bawaan, keduanya memakai Whisper di browser atau
webview aplikasi, dengan inferensi di perangkat. Build Whisper native
opsional bisa memakai backend Rust. Unduhan model pertama memerlukan
internet. Kamera memproses gambar di perangkatmu.

## Pilih mode

- **Chat.** Ngobrol lewat teks atau suara, dengan ekspresi dan gerak di
  panggung Live2D. Isyarat kehadiran dan mood bisa memicu reaksi saat idle.
- **AI VTuber.** Balas chat Twitch atau YouTube Live sambil berakting. Ada
  overlay OBS dan filter komentar penonton.
- **Assistant.** Kirim tugas, periksa rencana, dan setujui tindakan tool dari
  Workbench.
- **Desktop Pet.** Karakter di jendela terpisah, dengan interaksi kursor dan
  suara. Windows punya overlay transparan yang selalu di atas. Linux preview
  memakai jendela biasa secara bawaan dan menyediakan overlay X11 opsional.

## Agenda tanpa API

Di **Chat**, ketik `Catat beli kopi`, `Ingetin gue minum 10 menit lagi`,
atau `Fokus 25 menit`. Ketik `Agenda` untuk melihat daftar. Catatan dan
pengingat ini disimpan di perangkat dan bisa dipakai sebelum model Live2D
dipasang. Pengingat tampil selama Lumimi terbuka. Yang terlewat muncul
saat aplikasi dibuka kembali. Buka agenda untuk menyunting tanggal,
mengulang setiap hari kerja, menunda atau menandai selesai. Timer fokus
menahan sapaan spontan.

Di **Pengaturan → Percakapan → Chat dan Pet**, pilih **Agenda saja** untuk menghentikan
panggilan model bahasa Companion, **AI lokal** untuk satu server
OpenAI-compatible aktif di komputer ini, atau **Koneksi yang dipilih** untuk
memakai aturan koneksi biasa. Ekspor ada di **Agenda → Data agenda**. Pengenalan
suara, pembacaan teks, Assistant dan VTuber punya pengaturan masing-masing.

Di Chat, buka **Memori** untuk menambah, mengoreksi atau menghapus ingatan.
Jeda penyimpanan otomatis jika kamu ingin memilih sendiri apa yang disimpan.
AI masih bisa memakai memori lama yang relevan. **Salin ke Agenda** membuka
draf yang bisa kamu sunting sebelum menyimpannya.

Pilih **Sapaan** untuk menjeda sapaan selama satu jam, mematikannya, atau
menetapkan jam tenang harian. Pengingat tetap muncul selama jeda.

Chat dan Pet berbagi percakapan sampai aplikasi ditutup. Bersihkan Chat
mereset percakapan itu. Agenda dan memori tersimpan tetap ada.

Buka **Agenda → Rutinitas dan ringkasan mingguan** untuk menjadwalkan
kebiasaan pagi atau malam. Di pengaturan Chat dan Pet, kamu bisa mengatur
target harian dan mengaktifkan saran rutinitas. Saran memakai riwayat
penyelesaian tujuh hari terakhir di perangkat. Kamu yang memilih pengingat
yang akan disimpan.

Di aplikasi desktop, **Siapkan AI lokal** memeriksa server Ollama atau
llama.cpp yang sudah berjalan. **Integrasi Windows** menyediakan pilihan startup,
pengingat di baki sistem dan pintasan global. Tekan **Ctrl + Alt + N**
untuk mencatat tanpa membuka Chat atau **Ctrl + Alt + L** untuk mengetik
di Chat. Saat mode baki aktif, menutup jendela membuat Lumimi tetap
berjalan. Klik kanan ikon baki lalu pilih **Keluar dari Lumimi** untuk
menghentikannya.

## Cara kerjanya

Di kedua platform, Tauri menjalankan frontend Live2D ter-embed dan backend
Rust dalam satu proses. Chat memakai koneksi AI yang kamu konfigurasi.
Pilih **Hubungkan AI → Tambah API**, isi detail layanan lalu **Simpan** dan
**Uji koneksi**. Untuk mengubahnya, buka **Pengaturan → Percakapan**.
Di pengaturan lanjutan koneksi kamu bisa memilih peran seperti Chat dan Asisten
atau membiarkan daftarnya kosong untuk penggunaan umum.

Di Chat, tekan **Shift + Enter** untuk membuat baris baru atau **Enter**
untuk mengirim. Pilih **Bacakan teks saya** untuk mendengar tulisanmu
tanpa meminta balasan AI. Perintah Agenda tetap berfungsi.

Pilih **Karakter** di panggung untuk mengubah nama, kepribadian, atau latar,
lalu klik **Simpan karakter**. Di **Pengaturan → Suara**, pilih **Coba suara**
sebelum menyimpan. Semua karakter memakai mesin suara yang sama, tetapi
masing-masing punya pengaturan nada, kecepatan, dan bahasa sendiri.

```mermaid
flowchart LR
    KAMU["Kamu\nteks · suara · webcam"]
    LUMI["Lumimi\nsatu proses desktop:\npanggung Live2D + server lokal"]
    OTAK["Provider AI pilihanmu\nOpenAI-compatible · Gemini ·\nAnthropic · Groq"]
    MODEL["Model Live2D-mu\nCubism 4/5 apa pun"]
    LIVE["Twitch · YouTube Live"]

    KAMU <--> LUMI
    LUMI --> OTAK
    LUMI --> MODEL
    LUMI --> LIVE
```

Pengaturan, model, sheet, dan motion tersimpan di `data/` relatif ke root
aplikasi. Pada Windows dan paket portable, root ada di samping executable;
paket Linux terpasang memakai `$XDG_DATA_HOME/lumimi` (bawaan
`~/.local/share/lumimi`). Untuk migrasi penuh, salin pula `.agent-memory/`
dan model suara di `engines/models/` jika dipakai.

## Dapatkan Lumimi

### Windows

Jalankan `Lumimi-Setup.exe` untuk instalasi per pengguna, atau ekstrak
paket portable Windows lalu buka `Lumimi.exe`. Untuk membangun paket
sendiri, gunakan Windows dengan Rust (MSVC), Visual Studio C++ Build Tools
dan Bun.

```bash
bun install --frozen-lockfile
bun run setup:core
bun run setup:ort     # opsional: bawa DLL ONNX Runtime DirectML di folder rilis
bun run dist
```

`bun run dist` menghasilkan `dist/Lumimi/` berisi `Lumimi.exe` dan aset
`static/`. Jika Inno Setup 6 terpasang, skrip juga menghasilkan installer
per-user `dist/Lumimi-Setup.exe`. Aplikasi memerlukan WebView2. Taruh folder
portable di lokasi yang bisa ditulis karena data disimpan di samping
executable. Build paket menyertakan dukungan SuperTonic: TTS memakai akselerasi
GPU (DirectML) otomatis di Windows bila ada GPU diskrit yang kompatibel, dan kembali ke CPU bila
tidak; runtime GPU diunduh otomatis saat TTS pertama bila tidak dibundel.
Whisper native memerlukan fitur Cargo `engine-stt` dan unduhan model terpisah.
Jika `dist/Lumimi/` sudah berisi profilmu, gunakan checkout terpisah untuk
merakit paket baru. Packaging menolak menimpa output yang berisi data pengguna.

### Linux preview

Paket Linux preview bisa dirakit dari source atau lewat workflow preview
manual. Jika sudah punya paket, pilih sesuai distro dan CPU (`x86_64`
atau `aarch64`). Di Debian/Ubuntu, jalankan `sudo apt install ./NAMA.deb`
(ganti `NAMA.deb` dengan nama berkas asli), lalu buka **Lumimi** dari menu
aplikasi. Untuk `.tar.gz`, ekstrak ke lokasi
yang bisa ditulis lalu jalankan `./Lumimi` dari dalam folder `Lumimi/`.
Paket portable memerlukan GTK3 dan WebKitGTK 4.1 dari distro yang dipakai.
Aplikasi yang sudah dipaketkan tidak memerlukan Rust atau Bun di kedua OS.

## Jalankan dari source

Butuh [Bun](https://bun.sh) dan Rust toolchain.
Untuk aplikasi native di Windows, jalankan `bun install --frozen-lockfile`
lalu `bun run desktop`. Di Linux, pasang dependensi sistem di bawah sebelum
menjalankan perintah yang sama.

```bash
bun install --frozen-lockfile
bun run build
bun run dev            # buka http://127.0.0.1:8310 di browser
```

Build pertama mengunduh Cubism Core resmi dari CDN Live2D (kode proprietary mereka, diatur
lisensinya sendiri, tidak ikut di-commit).

### Build dari source Linux (eksperimental)

Dukungan Linux dikembangkan di workspace Rust yang sama. Shell native memakai
WebKitGTK 4.1; developer Windows tidak perlu memasang toolchain/library Linux.
Paket Linux masih preview, bukan rilis stabil.

Pada Ubuntu/Debian yang menyediakan WebKitGTK 4.1:

```bash
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev libdbus-1-dev
bun install --frozen-lockfile
bun run desktop
```

Backend headless dapat memakai `bun run dev` atau
`cargo test -p live2d-core -p live2d-engine --locked` tanpa WebKitGTK.
Pet memakai sensor pointer native pada sesi asli X11 dan jendela biasa
pada Wayland. Overlay X11 berkompositor masih eksperimental, opt-in via
`LUMIMI_X11_OVERLAY=1`; klik-tembus membutuhkan sensor aktif. Launch instalasi Linux menyimpan
data di `$XDG_DATA_HOME/lumimi` (default `~/.local/share/lumimi`) dengan
aset static terpisah. Override absolut `LUMIMI_APP_ROOT` /
`LUMIMI_STATIC_DIR`, atau `LUMIMI_LAYOUT=portable` untuk data di samping
binary; dev dari repo tetap memakai layout lama. `bun run setup:ort`
(memerlukan unzip) menyiapkan ONNX Runtime CPU Linux x64/ARM64; inference
ARM64 dan perangkat audio tetap perlu uji native. Browser: Chromium,
Chrome, Edge dari executable; override absolut `LUMIMI_BROWSER_EXECUTABLE`. Lihat
[rencana Linux](docs/PLAN-LINUX.md) serta
[status verifikasi](docs/STATUS-LINUX-PORT.md).

**Paket Linux (native host, format dipilih secara opsional):**

```bash
bun run setup:core
bun run setup:ort           # opsional, ikutkan runtime + notice
bun run dist                # dist/linux-<arch>/Lumimi dan tar.gz + checksum
bun run dist:linux:packages # sekaligus .deb (butuh dpkg-deb + readelf)
bun run dist --stt          # optional native Whisper (cmake + LLVM/libclang)
bun run dist:linux:rpm      # sekaligus .rpm gaya Fedora (rpmbuild)
bun run dist:linux:appimage # sekaligus AppImage (appimagetool lokal)
```

Folder portable harus writable; instalasi paket menyimpan data di root XDG.
Paket .deb memasang launcher dan resource sistem, bukan data pengguna.
Minimum glibc diambil dari binary aktual; build dari distro tertua yang
ingin didukung. Build distro baru tidak dijamin berjalan pada distro lama.
Sebelum membagikan paket, cek persyaratan lisensi SDK Live2D. Autostart
opt-in, notifikasi best-effort lewat notify-send (libnotify-bin) dengan
D-Bus sesi desktop. Tray dan global shortcuts belum diaktifkan di Linux.
RPM menargetkan distro gaya Fedora. AppImage adalah paket relocatable yang
tetap memakai GTK3, WebKitGTK 4.1 dan library runtime sistem yang kompatibel,
bukan binary universal. Gunakan APPIMAGETOOL (dan APPIMAGE_RUNTIME_FILE
opsional) dari tool/runtime resmi lokal yang sudah diverifikasi. Tidak ada
format yang otomatis dipasang atau dipublikasikan. Nonaktifkan autostart
sebelum memindahkan AppImage. Build menolak output yang isinya berubah dan
membackup output lama yang belum memiliki manifest.
Debian 13 x86-64 diuji lokal; Ubuntu, ARM64, Fedora dan Arch memiliki job
matriks CI preview khusus, belum disertifikasi. Workflow artefak manual
memerlukan review lisensi redistribusi; terpisah dari Windows.
musl/Alpine, 32-bit dan CUDA Linux belum didukung.


## Privasi, garis besarnya

- Server HTTP Lumimi bind ke loopback secara default.
- Deteksi mood berjalan lokal dan menyimpan frame webcam di perangkat.
- Audio mic dikirim ke endpoint cloud hanya jika kamu memilih provider STT
  cloud. Teks chat dan konteks untuk menghasilkan balasan dikirim ke koneksi
  AI yang dikonfigurasi.
- API key disimpan di konfigurasi lokal. API pengaturan mengembalikan key
  dalam bentuk tersamar.

## Lisensi

| Komponen | Lisensi |
|---|---|
| Kode Lumimi | mengikuti ketentuan pemilik repo |
| PixiJS 8 | MIT |
| Cubism Core | Live2D Proprietary, diunduh terpisah saat build |
| Cubism Framework | Live2D Open Software License |
| Model Live2D | milik pembuat masing-masing model |

## Buat kontributor

Panduan kerja manusia dan AI agent ada di [`AGENTS.md`](AGENTS.md).
Lihat [indeks dokumentasi](docs/README.md) dan
[panduan build dan distribusi](docs/BUILD-AND-DISTRIBUTION.md) untuk
persyaratan platform, format paket, dan CI.
