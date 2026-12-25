# Status port Linux — gate fase 1

Tanggal 25 Desember 2026. Baseline master `4ac015a`, branch kerja `port/linux`.
**Status: fondasi berhasil di-build dan diuji headless; gate desktop native
belum lulus. Fase 2–5 belum dikerjakan.** Tidak ada tag/kenaikan versi rilis.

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

## Gate yang masih wajib sebelum fase 2

- Jalankan CI native Linux dan Windows dari branch ini (jangan merge master
  hanya untuk menjalankan test).
- Pastikan GUI main benar-benar terbuka, Pet fallback dapat diluncurkan,
  ditutup dan dibuka ulang, click-through ditolak, mode normal, dan backend
  tetap hidup. Smoke script memeriksa window X11 dan respons HTTP aktual.
- Windows harus lulus semua regresi dan build native. Uji manual overlay,
  DirectML, WebView2/mic serta tray pada mesin Windows sebelum rilis.
- Catat failure runner/GUI, selesaikan regresi, ulang gate. Jangan menebak hasil
  dari keberhasilan compile saja. Baru mulai root XDG, ORT Linux, discovery
  browser dan tahap selanjutnya setelah baseline tervalidasi.
