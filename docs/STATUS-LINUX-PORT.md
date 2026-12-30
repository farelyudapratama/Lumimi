# Status port Linux dan verifikasi lintas platform

**Terkini (26 Desember 2026):** port telah digabung ke `master`. Windows
lulus build native debug, tes Rust, uji ONNX, dan smoke jendela/Pet.
Linux tetap preview: hasil build serta uji headless dan paket dari sesi
port tercatat di bawah; desktop native pada matriks distro belum
diverifikasi penuh. Lihat [ringkasan integrasi](#integrasi-ke-master-2026-12-26)
atau [panduan build dan distribusi](BUILD-AND-DISTRIBUTION.md).

## Riwayat fase 1–5

Tanggal 25 Desember 2026. Baseline master `4ac015a`, branch kerja `port/linux`.
**Status awal fase 1: fondasi berhasil di-build dan diuji headless; gate
desktop native tertahan. User mengizinkan melanjutkan gate lokal dengan
batas native dicatat, tanpa push.** Tidak ada tag/kenaikan versi rilis.

## Perubahan fase 1

- Shell: FFI Win32/pet native hanya dikompilasi Windows. Linux memperoleh
  jendela Pet biasa yang dapat ditutup/dipindah lewat dekorasi; tidak mengklaim
  click-through atau sensor global. API status capability tambahan, backend
  menolak ON tanpa host yang mampu; UI memulihkan input ketika status gagal.
- State AppPaths dipakai bersama IPC dan core. Tidak mengubah lokasi data
  Windows; pemisahan resource/XDG menyeluruh masih fase 2.
- Desktop fallback memberi status hardware Linux, tidak mengaktifkan tray,
  shortcut, startup, notifikasi atau foreground activity. Tidak menulis prefs
  Windows dari Linux.
- Workflow CI Windows dan Linux independen; Linux memiliki pekerjaan headless
  dan desktop. Tidak memerlukan WSL/toolchain Linux bagi developer Windows.
- Smoke scripts memakai direktori sementara dan data sintetis saja.
- Core static: validasi symlink/path kanonik dan alias config, guard case-insensitive
  serta fallback/rescue yang tidak melewati validasi.

## Insiden aktual yang ditemukan dan tindakan

1. **Clone bersih gagal unit test.** Role-mapping memerlukan sheet dalam
   `data/sheets` yang sengaja diabaikan Git. Fixture sintetis yang tidak
   merepresentasikan model tertentu menguji struktur paramRange/params,
   rentang asimetris/persen/konstan/opaque dan assertion yang sama. Uji sheet
   lokal tetap tersedia melalui `LUMIMI_TEST_REAL_SHEETS=1`.
2. **URL Core lama salah versi.** CDN `/sdk-web/cubismcore/` mengirim
   Cubism Core lama tanpa MocVersion_53. Beralih ke URL resmi Cubism 5.3
   `https://cubism.live2d.com/sdk-web/core/06/live2dcubismcore.min.js`.
   Validasi API renderer + moc v6 sebelum memperbarui; kegagalan tidak
   menghapus Core lokal. Core proprietary tetap di-ignore, tidak di-commit.
3. **Guard runtime ternyata salah scope.** Binding var dari eval bukan
   property globalThis di Bun, sehingga probe selalu skip. Probe sekarang
   mengambil nilai binding dan menjalankan fungsi WASM, mengukur versi
   0x06000001 (6.0.1) dan latest moc=6. Uji moc nyata v5/v6 opsional dengan
   `LUMIMI_TEST_REAL_MODELS=1`; tidak ada rig proprietary dalam fixture.
4. **Runner guard salah menghitung suite.** Format "23 pass, 0 fail" dulu
   tidak dikenali; sekarang semua tujuh suite dihitung, exit non-zero tetap
   menghentikan gate. TypeScript dikunci 7.1.2 agar `bunx tsc` tidak mengambil
   paket CLI lain atau tergantung instalasi global.
5. **Validasi file lexical saja.** Symlink di Linux dapat menunjuk file di
   luar akar atau alias config. Regression test symlink dan smoke proses
   sekarang memastikan 403, selain file normal yang masih disajikan.
6. **Batas environment.** Debian 13 awalnya tidak memiliki toolchain/dev
   headers. Rust 1.101.0, Bun 1.5.0 dan paket development GTK/WebKitGTK
   dipasang dalam ruang user (tidak memerlukan root/ubah host). Build
   linker Linux berhasil. Akan tetapi AF_UNIX socket ditolak sandbox
   (EPERM); Xvfb dan D-Bus tidak dapat menyediakan display. TCP loopback
   diizinkan, sehingga smoke backend nyata berhasil.

## Hasil yang diverifikasi

| Gate | Hasil |
|---|---|
| bun install --frozen-lockfile | Lulus |
| bun run build | Lulus; Core 6.x resmi + bundle |
| bunx tsc --noEmit | Lulus |
| bun test test/ | 799 lulus, 0 gagal |
| bun run test:guards | 364 assertion lulus, 0 gagal; 7 suite, 0 skip |
| cargo test --workspace --locked | 302 lulus (292 core, 9 engine, 1 shell), 0 gagal, 2 ignored bawaan repo (browser nyata) |
| cargo build -p live2d-core --locked | Lulus Linux x86-64 |
| cargo build -p lumimi --locked | Lulus Linux x86-64, ELF native dinamis |
| scripts/smoke-core.py (proses aktual) | Lulus: dua root berbeda (spasi/Unicode), dua port, konflik port, config rusak, mask key sintetis, traversal/symlink/hiding config, mode terisolasi, Pet gagal aman tanpa host |
| scripts/smoke-linux.py (GUI) | **Tertahan**: Xvfb gagal bind Unix socket; D-Bus EPERM. Tidak mengklaim window/IPC WebKitGTK/Pet lulus |
| Windows native | **Menunggu runner**; workflow terpisah sudah disiapkan, belum dijalankan dalam environment ini |
| Model Live2D nyata, webcam/mic, TTS Linux, Wayland/X11 overlay, paket distro | Belum diverifikasi; bagian fase berikutnya |

Perintah pada runner Linux normal:

```bash
bun install --frozen-lockfile
bun run build
bunx tsc --noEmit
bun run test
cargo test --workspace --locked
cargo build -p live2d-core --locked
python3 scripts/smoke-core.py --binary target/debug/live2d-core
cargo build -p lumimi --locked
dbus-run-session -- xvfb-run -a python3 scripts/smoke-linux.py --binary target/debug/Lumimi
```

CI Linux memakai Ubuntu 24.04 dengan development library GTK/WebKitGTK,
Xvfb, xauth, x11-utils dan DBus. Xvfb bukan bukti Wayland atau GPU nyata.

## Gate native yang dicatat pada fase 1 (historis)

- Jalankan CI native Linux dan Windows dari branch ini (jangan merge master
  hanya untuk menjalankan test).
- Pastikan GUI main benar-benar terbuka, Pet fallback dapat diluncurkan,
  ditutup dan dibuka ulang, click-through ditolak, mode normal, dan backend
  tetap hidup. Smoke script memeriksa window X11 dan respons HTTP aktual.
- Windows harus lulus semua regresi dan build native. Uji manual overlay,
  DirectML, WebView2/mic serta tray pada mesin Windows sebelum rilis.
- Catat failure runner/GUI, selesaikan regresi, ulang gate. Jangan menebak hasil
  dari keberhasilan compile saja. User mengizinkan lanjut implementasi lokal
  dengan batas native ini tetap tercatat; jangan promosi sebagai rilis stabil.

## Fase 2 — data, browser, audio native

- AppPaths memilih Linux installed default XDG (data root pribadi), root dan
  static override absolut, dev repo, serta portable eksplisit/marker.
  Windows mempertahankan jalur lama. Root/data dibuat dan diuji writable;
  config JSON baru atomik dan mode 0600 pada Unix.
- Manifest runtime NuGet 1.22.0 resmi: Windows x64 DirectML, Linux x64 dan
  ARM64 CPU. Hash SHA-256 ukuran paket dan file diverifikasi sebelum load;
  ekstraksi whitelist, staging unik, library utama dipublikasikan terakhir.
  Script menerima LUMIMI_ORT_PACKAGE untuk paket offline yang terverifikasi.
  Status platform tidak mengklaim GPU Linux. Panic loader menjadi error.
- Browser: Chromium/Chrome/Edge Linux melalui PATH absolut dan lokasi
  sistem, override executable absolut; tidak ada --no-sandbox. Pref baru
  Chromium additive; launcher gagal direap dan core tetap sehat.
- Insiden: environment berganti dan toolchain user sebelumnya hilang,
  dipulihkan Rust/Bun/dev headers tanpa perubahan OS host. Chromium wrapper
  yang tersedia ternyata tidak memiliki binary /usr/lib/chromium/chromium.
  Smoke nyata gagal membuka browser dengan status error, running=false,
  health tetap OK; CDP nyata belum terverifikasi.
- Uji frontend build/typecheck/799 unit/364 guard lulus. Core/engine:
  295+9 unit lulus, 2 browser ignored; uji tambahan ORT opsional Linux
  nyata lulus: graph Identity, ekstraksi paket resmi, korup same-size dan
  re-ekstraksi memulihkan checksum. Setup script juga diuji fresh,
  repair dan skip dengan paket lokal.
- Smoke standalone XDG lulus (read-only static, Unicode/spasi, cwd berubah,
  konfigurasi persisten mode 0600, browser hilang, dua instance dan port
  conflict). TTS SuperTonic 3 model resmi dari Hugging Face (file ONNX
  diverifikasi terhadap SHA-256 LFS), endpoint /api/tts menghasilkan PCM WAV
  mono 44.100 Hz, 104448 frame, backend CPU. Tidak memakai LLM/cloud TTS.
  Model/runtime tetap di luar commit.
- Mic/playback perangkat, STT native feature, browser CDP nyata, Windows,
  ARM64 native dan GUI compositor masih perlu runner/perangkat yang sesuai.
- Gate workspace Linux: 305 unit lulus (295 core + 9 engine + 1 shell),
  0 gagal; 4 ignored (2 CDP browser, 2 ORT manual yang sudah diuji terpisah).
  Frontend gate final lulus. Gate GUI masih dibatasi AF_UNIX sandbox.

## Fase 3 — Pet X11 dan fallback Wayland

- Linux memakai koneksi X11 protocol (x11rb, dependency cfg Linux saja).
  Raw display/window handle memastikan bukan Wayland; pointer global dan
  tombol kiri disampel hanya ketika Pet X11 aktif. Koordinat client XID
  langsung dipakai (fisik ke CSS), root untuk drag; tes scale 1/1.25/1.5/2
  dan monitor negatif. Wayland/XWayland dan headless memakai fallback aman.
- Overlay transparan/topmost X11 hanya opt-in LUMIMI_X11_OVERLAY=1 dan
  compositor selection aktif. Capability click-through dinamis setelah
  query pointer berhasil. Heartbeat + watchdog native dan frontend
  memulihkan input saat sensor/IPC gagal. Default jendela biasa, main
  tetap dapat menutup Pet. Windows tetap backend native Win32.
- Insiden regresi saat compile paralel: timer test actor yang mengasumsikan
  grasi + fallback selesai dalam 30ms gagal satu kali. Test positif kini
  menunggu kondisi dengan deadline, bukan sleep tetap; runtime tidak diubah.
- D-Bus/Xvfb masih EPERM AF_UNIX, oleh karena itu tidak mengklaim compositor
  actual, click-through fisik, Wayland GUI, multi-monitor/DPI nyata atau
  Windows native lulus. Smoke runner mempunyai mode --expect-overlay untuk
  compositor X11; default gate menguji fallback.
- Regresi lokal final: build/typecheck frontend, 801 unit TS dan 364 guard
  lulus; workspace Rust 307 unit (295 core + 9 engine + 3 shell) lulus,
  0 gagal, 4 ignored yang sudah dijelaskan.

## Fase 4 — desktop opt-in dan paket

- Linux desktop IPC punya capability terpisah: XDG Autostart per instance
  (entri user-only, tidak mengubah/menghapus entri asing dan symlink), capture
  catatan, exit, RAM/CPU; notify-send opt-in dengan session D-Bus, batas
  waktu dan return false jika gagal. Tidak menyembunyikan main ke tray
  yang belum teruji; shortcut global/foreground activity tetap unsupported.
  Agenda tetap menjadwalkan resync periodik setelah sleep/clock changes.
- Dist dispatch OS host, Cargo artifact JSON aktual, validasi PE x64/ELF
  x64/ARM64, static wajib dan manifest SHA256 semua file; Windows output
  dist/Lumimi/Lumimi.exe dan Inno Setup tetap. Portable Linux memiliki
  marker; tar.gz dan .deb per arch, launcher sistem, minimum glibc dari ELF,
  checksum dan notice. Tidak memasang Bun/Cargo di komputer pengguna.
  .deb tidak memiliki maintainer script yang menyentuh home. Runtime
  paket read-only dapat dipakai tanpa download atau menulis ke /usr.
- Insiden audit: dist lama menghapus seluruh dist/Lumimi walau user pernah
  memakai portable dan membuat data. Sekarang menolak overwrite jika
  ada data/model/file tambahan, staging atomik dengan rollback, daftar
  eksplisit release manifest sebelum arsip/installer.
- Gate: 806 unit TS dan 364 guard lulus; workspace Rust 310 unit
  (295 core + 9 engine + 6 shell), 0 gagal. Core/headless smoke lulus;
  package smoke binary debug native aktual lulus (tar dan deb dibuat,
  diekstrak, file/mode/metadata/desktop entry diperiksa, file user sintetis
  tidak terhapus atau ikut arsip). TTS nyata berhasil dengan runtime
  di resource read-only terpisah (44.1 kHz mono; tanpa copy ke root data).
- Uji notifikasi menggunakan fixture proses gagal, timeout, executable
  hilang; uji autostart termasuk konflik dan symlink. D-Bus real, actual
  GUI, install/uninstall sistem pada distro bersih belum diuji. Artefak
  release build terpisah masih berjalan saat pencatatan gate ini;
  selesai pada fase 5, lihat hasil di bawah.

## Fase 5 — matriks distro/arch dan packaging preview

- `dist:linux:rpm` membuat RPM native Fedora-style dengan dependency GTK3,
  WebKitGTK 4.1 dan libsoup3; auto dependency scanner aktif, tidak ada
  scriptlet install/uninstall. ORT tidak di-strip supaya hash tetap valid.
  `dist:linux:appimage` memakai appimagetool lokal (opsional runtime file
  yang sudah diverifikasi), XDG untuk data dan AppRun relocatable. Ini
  AppImage tipis, bukan bundle semua library sistem. Deb menghitung minimum
  glibc dari shell dan runtime ORT yang ikut paket. Autostart menyimpan
  path AppImage luar, bukan mount temporer; nonaktifkan autostart sebelum
  memindahkan AppImage karena entri asing/berubah tidak ditimpa.
- Insiden audit tambahan: file nested di static/runtime yang ditambah atau
  diedit di portable lama bisa lolos pemeriksaan top-level. Sekarang
  manifest memeriksa daftar, hash dan file reguler sebelum overwrite;
  output tanpa manifest dibackup satu kali (Windows juga), dan output
  lama yang berubah selama publikasi dipertahankan.
- Insiden dari inspeksi release: root staging deb dari mkdtemp awalnya
  0700. Normalisasi metadata direktori 0755, file data 0644, launcher/ELF
  0755 untuk seluruh installed tree; mode control .deb juga dibuat eksplisit.
  Smoke dengan build umask 077 dan extraction umask 022 membedakan mode
  paket dari policy extractor. Gate CI Linux sekarang menguji umask 077.
- Matriks manual terpisah: Ubuntu 22.04 x64 dan 24.04 ARM64 native (X11
  non-composited, composited dan nested Weston), Fedora 44/Arch/Debian 13
  container native library build, RPM Fedora, deb Debian; job STT opsional.
  Workflow rilis preview manual membangun tar/deb x64 dan ARM64 dengan
  konfirmasi lisensi sebelum artefak diunggah. Tidak mengubah CI Windows,
  tidak ada cross-build wajib, tidak ada push atau publikasi.
- Gate default lokal: build frontend, typecheck, 808 unit TS dan 364 guard
  lulus; workspace Rust 311 unit (295 core + 9 engine + 7 shell), 0 failed,
  4 ignored (dua browser, dua ORT manual yang diuji di fase 2). YAML
  workflow dan shell snippets Linux serta syntax smoke Python tervalidasi.
  Workflow remote belum dijalankan. Build debug workspace dan smoke
  standalone core final lulus (dua instance, konflik port, path XDG,
  persistence, symlink/traversal, config rusak).
- Build release native x86-64 berhasil (ELF PIE stripped sekitar 20 MiB,
  semua dynamic library ditemukan melalui ldd pada Debian 13 ini).
  GLIBC floor shell 2.39; ORT .so 2.27 dan 2.2.5. Artefak lokal ini
  tidak menjanjikan kompatibilitas Ubuntu 22.04; build baseline distro
  terpisah untuk target lama. `dist/linux-x86_64/` berisi portable,
  tar.gz, deb, RPM, AppImage dan checksum SHA-256 masing-masing (di-ignore
  Git, tidak dipublikasikan). Semua checksum diverifikasi, .deb dibuat
  ulang setelah fix permission root.
- Paket x86-64: smoke RPM dibuat dan diekstrak dengan rpmbuild/rpm2cpio
  aktual; AppImage dibuat dengan tool dan runtime resmi (SHA-256 release
  assets diverifikasi), diekstrak tanpa FUSE; tar/deb juga dibuat dan
  diekstrak. Validasi checksum, executable bit, payload ELF, dependency
  metadata, AppRun pada path spasi/Unicode, runtime ORT tetap identik,
  scriptlet tidak ada dan data tidak masuk arsip. Smoke tar/deb dengan
  build umask 077 juga lulus. Smoke RPM/AppImage dengan
  path output spasi/Unicode dan build umask 077 juga lulus. RPM dibuat di lingkungan
  Debian, bukan bukti instalasi/launch Fedora. AppImage FUSE mount nyata
  belum diuji.
- Native STT opsional: cmake/libclang dipasang dalam sysroot user,
  engine feature `stt` berhasil compile dan 9 unit lulus. Core
  `--features engine-stt` build berhasil dan 295 unit lulus (0 failed,
  3 ignored seperti gate default). Tes ORT CPU Identity juga diulang
  dan lulus. Model tiny resmi Whisper
  (77.691.713 byte, SHA-256 LFS diverifikasi) dipakai untuk round-trip
  `/api/tts` -> WAV mono 44.100 Hz -> `/api/stt` menghasilkan
  "Halo ini uji suara lokal." (input: "Halo, ini uji suara lokal.").
  Body audio invalid ditolak dan health core tetap OK. Tidak memakai
  cloud, mic nyata belum diuji; model tidak ikut Git/distribusi. Flag
  `bun run dist --stt` opsional di kedua OS, default tetap tanpa whisper.
- Batas environment tetap berlaku: socket AF_UNIX EPERM, sehingga X11,
  Weston, Wayland/GNOME/KDE, GPU/WebGL/model Live2D nyata, audio device
  mic/playback, tray/shortcut/portal, CDP nyata dan Windows native belum
  disertifikasi. ARM64 native, Fedora/Arch, install/upgrade/uninstall di
  distro bersih memerlukan runner/perangkat nyata. musl/Alpine, 32-bit,
  CUDA Linux dan integrasi compositor khusus belum didukung. Jangan
  promosi preview ini menjadi rilis stabil sebelum gate native terkait.

## Validasi lanjutan setelah fase 5 (2026-12-25)

- Stress offline core pada 4 instance / 12 worker (1.260 HTTP request
  campuran), kemudian 8 instance / 32 worker (7.072 request): lulus.
  Tulisan config konkuren tetap JSON valid, secret termasking, root
  terpisah, restart mempertahankan ID/config, body oversized ditolak,
  input malformed/traversal serta path/layout salah gagal aman.
- Insiden tidak terprediksi: putus WebSocket CDP sementara proses
  Chromium masih hidup meninggalkan Child lama. Reproduksi dengan server
  CDP sintetis TCP/WebSocket dan executable fixture sebelum patch gagal;
  setelah patch lulus. Manager mendeteksi socket tertutup dan menghentikan
  serta reap Child miliknya sebelum launch ulang, mempertahankan grant
  dan engine preference, tidak membuka ulang setelah close disengaja.
  Regression unit Linux mereap proses hidup walau launch ulang gagal.
  Smoke sintetis juga menguji launch, private-origin gate, AX password
  redaction, kill/crash, reconnect eksplisit/otomatis, close dan retry.
  Kedua smoke baru masuk gate core-headless CI Linux terpisah; Windows
  tetap tidak harus build Linux.
- Frontend: bundle, typecheck, 808 unit dan 364 guard lulus. Gate Rust
  seluruh workspace: 296 core + 9 engine + 7 shell (312 lulus,
  0 gagal, 4 ignored manual).
- Lifecycle dpkg asli dalam namespace disposable: install versi fixture
  lebih lama (payload sama), upgrade ke deb, reinstall, remove/purge,
  reinstall/purge; data model/config user sintetis dan mode file tetap
  utuh. Database kosong memakai --force-depends HANYA dalam tes transaksi
  terisolasi, bukan cara instalasi produk.
- Rootfs official x86-64 (manifest/layer SHA-256 terverifikasi):
  Debian 13-slim dan Ubuntu 24.04, dependency apt ter-resolve dan arsip
  terunduh melalui metadata repositori bertanda tangan; dpkg unpack/
  configure penuh terhambat pada pre-dependency systemd, D-Bus dan
  perubahan UID/GID dalam sandbox. Paket Lumimi dan runtime diekstrak;
  ldd shell tanpa missing library dan core headless sebagai UID 1000
  dengan assets paket, XDG serta restart lulus di keduanya.
- Fedora 44: DNF resolve/download dependency dan memasang RPM Lumimi,
  tetapi transaksi keseluruhan gagal pada cap_set_file GStreamer dan
  chown cups-filesystem; bukan instalasi lengkap. Ekstraksi hanya library
  GStreamer dari RPM yang sudah diunduh memungkinkan ldd shell dan core
  UID 1000 dengan XDG/restart lulus (bukan bypass instalasi). RPM lokal
  belum ditandatangani; DNF memeriksa paket dependency repositori.
- Arch: pacman resolve full upgrade+dependency (138 paket); arsip dan
  digest diperiksa terhadap database mirror. Native transaction dengan
  LocalFileSigLevel Required gagal sebelum instalasi pada chown
  direktori download. Signature verification belum selesai; tidak
  menonaktifkan signature check. Tidak mengklaim ldd/core Arch lulus.
- Chromium native Debian: dependency diekstrak, ldd tidak missing;
  launch headless dengan sandbox browser normal gagal pada socket Unix
  EPERM (juga crashpad ptrace). Tidak memakai --no-sandbox. Smoke CDP
  di atas sintetis, bukan Chromium nyata. Tidak tersedia dev GPU, audio,
  webcam, FUSE atau virtual machine KVM. Rootfs adalah tes userland,
  bukan boot OS penuh; Windows native, ARM64, X11/Wayland nyata, GUI
  Live2D, tray, hotkey, mic dan hardware tetap perlu runner asli.

Reproduksi lokal (setelah build sesuai AGENTS.md; smoke seluruhnya
menggunakan data fixture, tidak mengubah data user):

```bash
python3 scripts/smoke-core-stress.py --binary target/debug/live2d-core --instances 8 --threads 32 --rounds 50
python3 scripts/smoke-browser-cdp.py --binary target/debug/live2d-core
python3 scripts/smoke-package-lifecycle.py --deb dist/linux-x86_64/lumimi_0.1.3_amd64.deb
python3 scripts/smoke-distro-core.py --rootfs /path/to/prepared-rootfs --binary target/debug/live2d-core
```

Dua smoke terakhir memerlukan bubblewrap, namespace user, dan (untuk
rootfs) library runtime + paket Lumimi yang sudah disiapkan; gunakan
`--portable /path/to/Lumimi` bila menguji artefak portable. Seluruh gate
remote/matriks manual masih belum dijalankan; perubahan lokal tanpa push.

## Integrasi ke master (2026-12-26)

- Histori enam commit `port/linux` dipertahankan. `bun run desktop` dan
  `bun run dist` memakai OS host; pipeline CI masing-masing OS berjalan
  independen. Panduan instalasi pengguna ada di kedua README.
- Grafik dependensi runtime Cargo mengonfirmasi WebView2/Win32 di Windows
  dan WebKitGTK/X11 di Linux. Core headless Linux tidak menarik stack desktop.
  Runner Windows juga menguji DLL DirectML resmi dan assembly portable.
- Verifikasi Windows dilakukan di salinan bersih dengan data sintetis.
  Build frontend, typecheck, 808 unit test, 364 guard dan 301 test Rust
  lulus (4 diabaikan oleh suite default). Tes ONNX Identity lulus terpisah
  memakai DLL DirectML resmi. Build native debug dibungkus portable dan
  dijalankan: jendela utama, loopback, aset HTTP dan lokasi konfigurasi
  legacy lulus, begitu juga buka/tutup Pet dua kali dan status klik-tembus.
  Uji proteksi data portable dan kompilasi installer Inno dengan PE uji
  juga lulus.
- Tidak ada pengujian ulang Linux native pada mesin integrasi Windows.
  Hasil Linux sebelumnya tercatat di atas; paket Linux tetap preview.
