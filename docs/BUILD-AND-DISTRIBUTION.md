# Build dan distribusi Lumimi

Satu source tree, build sesuai OS host. Windows memakai WebView2 dan ONNX
Runtime DirectML; Linux preview memakai WebKitGTK dan ONNX Runtime CPU.
Developer Windows tidak perlu WSL atau library desktop Linux. Developer Linux
tidak perlu toolchain Windows atau Inno Setup.

## Jalankan dari source

Pasang Git, Bun, dan Rust stable. Di Windows x64, gunakan Rust MSVC, Visual
Studio C++ Build Tools dengan Windows SDK, dan WebView2. Di Ubuntu/Debian,
pasang library native untuk shell:

```bash
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev libdbus-1-dev
```

Dari root repo pada OS yang dipakai:

```bash
bun install --frozen-lockfile
bun run desktop
```

`desktop` membangun frontend, lalu menjalankan shell Tauri dan server dalam
satu proses. Untuk pengembangan lewat browser, gunakan `bun run build`
lalu `bun run dev` dan buka `http://127.0.0.1:8310`. Jalur browser dev dan
test core headless tidak membutuhkan WebKitGTK.

## Pengujian edit sumber terisolasi

Ini opsi pengembangan untuk `edit_lumimi`. Build desktop biasa tidak
memerlukannya. Hanya operator yang menyiapkan image Linux dari sumber
yang telah diperiksa. Perintah pertama mengunduh dependensi. Jangan
gunakan Docker daemon jarak jauh. Periksa Dockerfile, konteks build dan
lockfile sebelum menjalankannya. Di PowerShell dari akar sumber jalankan

```powershell
docker build --file scripts/self-edit.Dockerfile --tag lumimi-test:local .
$env:LUMIMI_TEST_IMAGE = docker image inspect --format '{{.Id}}' lumimi-test:local
bun run desktop
```

Gunakan ID lokal lengkap `sha256:` dengan 64 digit heksadesimal. Kosongkan
variabel dan mulai ulang untuk menonaktifkan. Lokasi CLI Windows standar
adalah `C:\Program Files\Docker\Docker\resources\bin\docker.exe` dan
Linux `/usr/bin/docker`. Jika lockfile berubah, siapkan ulang image.
[Docker run](https://docs.docker.com/reference/cli/docker/container/run/)
memakai endpoint lokal, ID image tetap, tanpa pull, jaringan, bind mount
atau log permanen. Hanya input sumber dan aset build terbatas yang
dikirim melalui stdin. Input berisi salinan perubahan lokal. Periksa
bahwa berkas sumber tidak berisi rahasia. Tidak ada checkout Git atau
penerapan perubahan dari dalam kontainer.

Kontainer memakai UID 10001, sistem berkas hanya baca dan tmpfs sementara
4 GiB untuk kerja serta 512 MiB untuk direktori sementara. Batas memori
6 GiB, 256 proses dan 20 menit. Cadangkan kapasitas mesin virtual Docker.
Jalankan `bun run setup:core` di host agar Core tersedia saat tes luring.
Empat pemeriksaan berjalan di Linux. Tetap uji build Windows di Windows.
Bila pengujian tidak bisa dimulai, jangan beralih ke shell tanpa isolasi.
Pengujian Docker ujung ke ujung **BELUM TERVERIFIKASI** di mesin audit.

## Verifikasi

```bash
bun run build
bun run tsc --noEmit
bun run test
cargo test --workspace --locked
git diff --check
```

Untuk menguji backend tanpa shell, gunakan
`cargo test -p live2d-core -p live2d-engine --locked`. Fixture sintetis
tidak memerlukan model pribadi, konfigurasi pengguna, atau koneksi LLM.
`bun run build` mengunduh Cubism Core resmi bila salinan lokal belum ada
atau tidak kompatibel; aset proprietary itu tidak masuk Git.

## Buat paket

```bash
bun install --frozen-lockfile
bun run setup:core
bun run setup:ort  # opsional; Linux memakai unzip, Windows memakai PowerShell
bun run dist
```

| Host dan perintah | Hasil |
|---|---|
| Windows x64: `bun run dist` | `dist/Lumimi/Lumimi.exe` dan aset. Jika Inno Setup 6 tersedia, juga membuat `dist/Lumimi-Setup.exe`. |
| Linux x86-64/ARM64: `bun run dist` | `dist/linux-<arch>/Lumimi/` dan arsip `.tar.gz` dengan checksum. |
| Linux: `bun run dist:linux:packages` | Portable dan `.deb`; perlu `dpkg-deb` dan `readelf`. |
| Linux: `bun run dist:linux:rpm` | Portable dan RPM untuk distro gaya Fedora; perlu `rpmbuild`. |
| Linux: `bun run dist:linux:appimage` | Portable dan AppImage; perlu `appimagetool` lokal. Set `APPIMAGETOOL` jika tool di luar `PATH`. AppImage tetap memakai library sistem yang kompatibel. |

`bun run dist --stt` menyertakan Whisper native. Build tersebut perlu CMake
dan LLVM/libclang; model Whisper tidak dibundel. Paket standar tetap bisa
mentranskripsi lewat Whisper di browser/webview. SuperTonic memerlukan model
suara; runtime ONNX diunduh saat dibutuhkan bila belum tersedia.

Pengguna paket tidak perlu Bun atau Rust. Windows memakai WebView2, sedangkan
paket Linux memakai library runtime distro. Untuk paket Linux, bangun di
distro tertua yang ditargetkan; paket dari distro baru bisa memerlukan
versi glibc yang lebih baru. Lihat [cara instalasi](../README-ID.md#dapatkan-lumimi).

### Uji installer Windows tanpa mengganti instalasi utama

Gunakan `/LUMIMIQA` hanya pada installer yang dibangun dari skrip yang sudah
mendukung opsi ini. Inno Setup dapat mengabaikan opsi asing pada paket lama.
Jalankan dengan `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS
/NOICONS /LUMIMIQA` dan `/DIR=` yang menunjuk ke folder baru
`%LOCALAPPDATA%\Temp\opencode\lumimi-qa-<id-unik>`. Mode ini melewati
registrasi uninstall dan pintasan. Cocokkan setiap berkas dengan
`RELEASE-MANIFEST.json`, lalu jalankan `Lumimi.exe` hasil instalasi memakai
`WEBVIEW2_USER_DATA_FOLDER` terpisah dan koneksi `mock`. Setelah aplikasi
ditutup, hapus hanya folder uji tersebut. Uji ini tidak mencakup upgrade,
pembuatan pintasan, atau uninstall standar.

Paket tidak membawa profil, model pengguna, atau kunci API. Portable menyimpan
data di samping executable. Installer Windows memasang per pengguna;
paket Linux terpasang memakai `$XDG_DATA_HOME/lumimi` (bawaan
`~/.local/share/lumimi`). Skrip dist menolak menimpa direktori output yang
berisi data pengguna dan mempertahankan cadangan output lama tanpa manifest.

## CI dan rilis

- [CI Windows](../.github/workflows/ci-windows.yml): build native, test Rust
  dan frontend, uji DLL resmi dan perakitan portable.
- [CI Linux](../.github/workflows/ci-linux.yml): pekerjaan core headless serta
  pekerjaan native dengan uji X11 virtual, ONNX CPU, dan perakitan paket.
- [Matriks Linux](../.github/workflows/ci-linux-matrix.yml): manual, untuk
  distro/arsitektur tambahan, Wayland bersarang, dan STT opsional.
- [Artefak Linux preview](../.github/workflows/release-linux-preview.yml):
  manual, dengan konfirmasi review lisensi redistribusi; hasil di GitHub
  Actions berupa arsip portable, `.deb`, dan checksum.

Workflow preview menghasilkan artefak CI, bukan rilis GitHub otomatis.
Cocokkan versi paket dengan [changelog](../CHANGELOG.md) dan tag rilis.
Untuk kemampuan yang sudah benar-benar diuji, lihat
[status verifikasi](STATUS-LINUX-PORT.md).
