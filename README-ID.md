<p align="center">
  <img src="assets/lumimi-logo.svg" width="128" alt="Logo Lumimi">
</p>

# Lumimi

> **English version: [`README.md`](README.md).**

> Teman Live2D di desktop-mu: dia mengobrol, bergerak, bersuara, dan tetap hidup saat kamu sibuk.

Lumimi menghidupkan model Live2D jadi teman yang bisa diajak bicara. Kamu ketik atau bicara,
dia menjawab dengan suara sambil menggerakkan badan, dan saat kamu
pergi dia tetap melakukan sesuatu: bergumam sendiri, menyapa saat kamu kembali. Semua jalan di satu aplikasi kecil di mesinmu sendiri.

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
Mic di Chat bisa memakai pengenalan suara lokal di browser, atau Whisper
native pada build yang mengaktifkan fiturnya. Provider suara cloud bisa
dipilih melalui pengaturan. Deteksi mood lewat webcam memproses frame di
perangkatmu.

## Pilih mode

- **Chat.** Ngobrol lewat teks atau push-to-talk, dengan ekspresi dan gerak di
  panggung Live2D. Isyarat kehadiran dan mood bisa memicu reaksi saat idle.
- **AI VTuber.** Balas chat Twitch atau YouTube Live sambil berakting. Ada
  overlay OBS dan filter komentar penonton.
- **Assistant.** Kirim tugas, periksa rencana, dan setujui tindakan tool dari
  Workbench.
- **Desktop Pet.** Karakter melayang di jendela transparan yang selalu di atas,
  bereaksi terhadap kursor dan sentuhan, dan bisa diajak bicara dengan
  konfigurasi suara yang sesuai.

## Agenda tanpa API

Di **Chat**, ketik `Catat beli kopi`, `Ingetin gue minum 10 menit lagi`,
atau `Fokus 25 menit`. Ketik `Agenda` untuk melihat daftar. Catatan dan
pengingat ini disimpan di perangkat dan bisa dipakai sebelum model Live2D
dipasang. Pengingat tampil selama Lumimi terbuka. Yang terlewat muncul
saat aplikasi dibuka kembali. Buka agenda untuk menyunting tanggal,
mengulang setiap hari kerja, menunda atau menandai selesai. Timer fokus
menahan sapaan spontan.

Di **Pengaturan → AI → Chat dan Pet**, pilih **Agenda saja** untuk menghentikan
panggilan model bahasa Companion, **AI lokal** untuk satu server
OpenAI-compatible aktif di komputer ini, atau **Koneksi yang dipilih** untuk
memakai aturan koneksi biasa. Kamu juga bisa memeriksa, mengoreksi atau
melupakan memori, mengatur jam tenang dan mengekspor agenda. Pengenalan
suara, pembacaan teks, Assistant dan VTuber punya pengaturan masing-masing.

Chat dan Pet berbagi percakapan sampai aplikasi ditutup. Bersihkan Chat
mereset percakapan itu. Agenda dan memori tersimpan tetap ada.

Buka **Agenda → Rutinitas dan ringkasan mingguan** untuk menjadwalkan
kebiasaan pagi atau malam. Di pengaturan Chat dan Pet, kamu bisa mengatur
target harian dan mengaktifkan saran rutinitas. Saran memakai riwayat
penyelesaian tujuh hari terakhir di perangkat. Kamu yang memilih pengingat
yang akan disimpan.

Di Windows, **Siapkan AI lokal** memeriksa server Ollama atau llama.cpp
yang sudah berjalan. **Integrasi Windows** menyediakan pilihan startup,
pengingat di baki sistem dan pintasan global. Tekan **Ctrl + Alt + N**
untuk mencatat tanpa membuka Chat atau **Ctrl + Alt + L** untuk mengetik
di Chat. Saat mode baki aktif, menutup jendela membuat Lumimi tetap
berjalan. Klik kanan ikon baki lalu pilih **Keluar dari Lumimi** untuk
menghentikannya.

## Cara kerjanya

Aplikasi Windows menggabungkan shell Tauri, frontend Live2D ter-embed, dan
backend Rust di `Lumimi.exe`. Chat memakai koneksi AI yang kamu konfigurasi.
Di **Pengaturan → AI**, tetapkan role seperti chat dan Assistant ke setiap
koneksi, atau kosongkan daftar role untuk menjadikannya kandidat umum.

```mermaid
flowchart LR
    KAMU["Kamu\nteks · suara · webcam"]
    LUMI["Lumimi\nsatu exe di desktop:\npanggung Live2D + server lokal"]
    OTAK["Provider AI pilihanmu\nOpenAI-compatible · Gemini ·\nAnthropic · Groq"]
    MODEL["Model Live2D-mu\nCubism 4/5 apa pun"]
    LIVE["Twitch · YouTube Live"]

    KAMU <--> LUMI
    LUMI --> OTAK
    LUMI --> MODEL
    LUMI --> LIVE
```

Pengaturan, model, sheet, dan motion tersimpan di `data/`. Jika pindah mesin,
salin juga `.agent-memory/` bila kamu memakai memori Assistant dan pulihkan
model suara native yang sudah dipasang.

## Dapatkan Lumimi

Saat ini Lumimi tersedia untuk **Windows**. Cara termudah: bangun folder portable sendiri
sekali, lalu pakai atau bagikan hasilnya.

```bash
bun install
bun run setup:core
bun run dist
```

`bun run dist` menghasilkan `dist/Lumimi/` berisi `Lumimi.exe` dan aset
`static/`. Jika Inno Setup 6 terpasang, skrip juga menghasilkan installer
per-user `dist/Lumimi-Setup.exe`. Aplikasi memerlukan WebView2. Taruh folder
portable di lokasi yang bisa ditulis karena data disimpan di samping
executable. Build paket menyertakan dukungan SuperTonic. Whisper native
memerlukan fitur Cargo `engine-stt` dan unduhan model terpisah.

## Jalankan dari source

Butuh [Bun](https://bun.sh) dan Rust toolchain.

```bash
bun install
bun run build
bun run dev            # buka http://127.0.0.1:8310 di browser
```

Build pertama mengunduh Cubism Core resmi dari CDN Live2D (kode proprietary mereka, diatur
lisensinya sendiri, tidak ikut di-commit).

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

Panduan kerja untuk manusia maupun AI agent ada di [`AGENTS.md`](AGENTS.md), dan aturan-aturan
mengikat lainnya di folder [`docs/`](docs/). Baca di sana sebelum menyentuh kode.
