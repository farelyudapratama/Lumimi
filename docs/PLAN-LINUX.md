# Rencana dukungan Linux Lumimi (tanpa membebani build Windows)

Status: **rencana baseline; fase 1–5 implementasi preview lokal, verifikasi native masih parsial** · 25 Desember 2026

Lihat [STATUS-LINUX-PORT.md](STATUS-LINUX-PORT.md) untuk bukti build/test dan blocker, bukan tabel target di bawah.
Baseline audit: `master` @ `4ac015a43c752ff22aac955d0348d125516d96a6` (v0.1.3).

## 1. Sasaran dan keputusan arsitektur

Lumimi tetap **satu codebase, satu workspace Cargo, satu renderer Live2D,
dan satu proses aplikasi desktop per instance**: Tauri meng-host Rust core
in-process. HTTP loopback tetap adapter eksternal (CLI/OBS/dev dan jembatan
transisi), IPC tetap tipis per domain, render loop tetap lokal. Jangan fork
frontend/backend atau mengganti Tauri menjadi Electron demi Linux.

- Build Windows di Windows seperti sekarang. Tidak perlu WSL, Docker, GTK,
  toolchain Linux, cross-compile, maupun membuat artefak Linux sebelum menjalankan dev/test/dist.
- Build Linux di Linux (mesin pengembang Linux atau runner CI sendiri).
- Gunakan `#[cfg(target_os = "linux")]`, `#[cfg(windows)]` dan dependencies
  target-specific untuk kode serta library OS. Gunakan feature Cargo untuk
  kemampuan **opsional** (seperti `engine-stt`), bukan untuk memilih OS host.
  `Cargo.lock` tetap bersama; resolusi metadata dependency target lain bukan
  berarti library native target lain harus dikompilasi.
- Linux yang berbeda DE, compositor, GPU, audio, izin atau paketnya memilih
  kemampuan yang benar-benar tersedia saat runtime; fitur yang tak tersedia
  punya alasan/fallback, bukan crash atau klaim sukses palsu.
- Pertahankan format config, sheet, motion, sesi, agenda, memori; jaga izin
  Assistant, privasi kamera/mic, bind loopback, lifecycle mode, i18n id/en.
- Tidak ada peningkatan versi produk, perubahan rilis Windows, atau migrasi
  data pengguna Windows sebagai prasyarat port Linux.

## 2. Audit baseline

Temuan berikut berdasarkan source code, bukan hasil uji aplikasi.

| Prioritas | Lokasi | Temuan / dampak | Usulan |
|---|---|---|---|
| P0 | `agent-shell/src/main.rs`, `pet_native.rs` | Modul pet_native dimuat tanpa guard OS; FFI `#[link(name = "user32")]` langsung. Linux akan bermasalah saat link. | Pisahkan implementasi Windows dan Linux; fallback no-global-input yang aman. |
| P0 | `core/src/paths.rs`, `core/src/lib.rs`, `agent-shell/src/{main,daily,desktop}.rs` | Root = lokasi exe jika ada static, else cwd. IPC mendeteksi ulang root; banyak write langsung ke root/data, engines, .agent-memory. Paket read-only atau launch lewat desktop shortcut bisa salah lokasi. | Resolusi path sekali, pisah root resource dan root writable, inject AppPaths yang sama. |
| P0 | `src/dist.ts`, `agent-shell/tauri.conf.json`, `installer.iss` | Dist selalu mencari Lumimi.exe dan dua DLL; cek OS baru pada langkah installer. Bundle Tauri nonaktif. | Dispatch OS sejak awal; pertahankan dist Windows, buat Linux portable + konfigurasi bundle Linux. |
| P0 | `core/src/media.rs`, `scripts/setup-ort.mjs`, `engine/src/tts.rs` | Unduhan, status dan nama runtime ONNX hardcoded paket DirectML win-x64. Engine sudah punya jalur CPU dan guard Windows, tetapi tidak memperoleh runtime Linux. | Manifest runtime OS/arch; ORT Linux CPU dahulu; DirectML Windows tetap. |
| P1 | `core/src/browser/mod.rs` (`find_chromium`, launch, focus), `core/src/config.rs`, `src/shared/browser-types.ts`, `src/client/browser/panel.ts` | Discovery path Windows dan registry, focus via PowerShell; enum belum mengenal Chromium. Browser agent dan harness visual motion ikut terdampak. | Resolver Linux dari pref, override dan PATH; Chromium; fokus best-effort, CDP policy tidak berubah. |
| P1 | `core/src/pet.rs` | Kandidat Lumimi.exe, taskkill, PowerShell; fallback exe argumen pet sebenarnya membuka main (tercatat di MODES.md). | Jalur Linux in-process dulu, jika standalone fallback browser-app yang jujur atau instruksi menjalankan shell. |
| P1 | `src/client/pet/pet-entry.ts`, `static/js/mode-runtime.js` | UI mengasumsikan shell Tauri = click-through; global cursor, posisi layar, dan punch-through dibutuhkan agar bisa mengembalikan input. | Capability eksplisit; bila tidak bisa mendeteksi kursor global, jangan aktifkan click-through. |
| P1 | `agent-shell/src/desktop.rs`, `daily.rs`, `src/client/shell/desktop-settings.ts`, `transport/daily.ts` | Desktop Win32/registry sudah sebagian cfg(windows), tapi IPC desktop_control tidak tersedia di Linux; activity non-Windows selalu unknown; label UI Windows. | Kontrak IPC konsisten, deteksi per kemampuan; notifikasi, tray, autostart, shortcut terpisah. |
| P1 | `core/src/agent/tools.rs` | Sudah membedakan ComSpec dan SHELL; perlu uji shell non-POSIX, proses turunan, cancel, path/symlink, izin eksekusi. | Jangan rewrite; tambah test dan adapter yang diperlukan bila gagal. |
| P1 | `src/live2d/view/Live2DView.ts`, `src/client/speech/microphone.ts`, `static/js/whisper-worker.js` | Renderer memilih WebGL; mic perlu mediaDevices + AudioWorklet; STT browser bisa jatuh ke WASM. WebKitGTK dan driver perlu uji nyata. | Uji render/audio/origin lokal, permission, GStreamer, mic gagal, GPU rendah. |
| P1 | `agent-shell/Cargo.toml`, `engine/Cargo.toml`, root `Cargo.lock` | winreg/windows-sys/DXGI sudah target-specific. Tauri/rfd perlu dependency Linux sesuai target SDK. | Pertahankan guard yang sudah benar; dependency Linux native jangan masuk common target. |
| P1 | `.github/workflows/` | Tidak ada workflow yang dilacak pada baseline. | Tambah CI Windows dan Linux terpisah, baseline shared tests, release artefak per OS. |

## 3. Target dukungan bertahap

| Lingkungan | Dukungan yang ditargetkan (bukan klaim sudah jalan) |
|---|---|
| Windows 10/11 x86_64, WebView2 | Paritas penuh perilaku, format portable/installer, command dev/test/dist yang ada. |
| Ubuntu 22.04/24.04 dan Debian 12+ x86_64 | Target desktop Linux pertama jika lockfile + WebKitGTK 4.1 dan native libs lulus baseline; paket portable dan .deb. |
| Fedora dan Arch x86_64 | Uji distro rolling/RPM, dependency sistem dan desktop GNOME/KDE/XFCE; RPM setelah portable/.deb stabil. |
| X11, termasuk XFCE/KDE/Xorg | Target overlay transparan, global cursor, punch-through, drag, always-on-top; tetap bergantung WM/compositor dan hasil probe. |
| Wayland native (GNOME/KDE/wlroots) | Chat/stage/Assistant/agenda normal; Pet sebagai jendela interaktif, drag via compositor saat tersedia, fitur global cursor/posisi/stacking hanya jika terbukti didukung. |
| XWayland | Fallback opsional saat pengguna memilihnya, bukan syarat seluruh Linux. Deteksi backend window aktual; adanya DISPLAY tidak berarti overlay Wayland punya kemampuan X11. |
| Intel/AMD/NVIDIA, iGPU, tanpa GPU kuat, VM | ORT CPU sebagai baseline; WebGL melalui driver yang tersedia. Berikan diagnosis bila WebGL gagal; mode teks/agenda tetap bisa digunakan. |
| Headless/server/WSL tanpa GUI | Core standalone + klien browser/CLI/OBS (loopback). Tidak menjanjikan Desktop Pet, native dialog, webcam/mic server. Jangan expose API ke jaringan otomatis. |
| ARM64, AppImage, Flatpak/Snap, NixOS/immutable, distro musl lama | Kandidat tahap lanjut sesuai toolchain/runtime ORT/GTK, packaging, portal dan uji aktual. Jangan klaim satu binary universal. |

Baseline resmi Tauri v2: WebKitGTK 4.1, build pada distro tertua yang ditargetkan
(yang menyediakan API tersebut); glibc dari mesin build membatasi distro lama.
Versi Debian/Ubuntu di atas proposal, notasi minimum baru ditetapkan setelah
tes. AppImage juga perlu uji FUSE, multimedia dan akses resource read-only.

## 4. Desain platform dan fallback

### 4.1 Platform shell, kontrak capability

Usulan struktur (nama dapat disesuaikan tanpa perpindahan domain core):

    agent-shell/src/
      main.rs
      platform/
        mod.rs        # API shell & capability; dispatch cfg target OS
        windows.rs    # perilaku native sekarang (desktop.rs + pet_native.rs)
        linux/
          mod.rs      # backend GTK/display dan capability runtime
          x11.rs      # opsional, event posisi/kursor; hanya sesi X11 yang valid
          wayland.rs  # DOM/fallback compositor, tidak mengakses input global
        fallback.rs   # capability unsupported/unknown dengan alasan

Tidak perlu memindahkan semua file sekaligus; P0 cukup memagari FFI dan menyediakan
implementasi fallback. Jangan menetapkan semua flag menjadi true untuk Linux
atau dari `isEmbedded()` saja. Rancang IPC `platform_capabilities` (lokal) dan
tambahan status pet dari host untuk frontend browser/HTTP bila perlu, tanpa
mengekspos informasi pribadi. Contoh field:

    os, arch, displayBackend, webview,
    globalPointer, pointerPunchThrough, windowDrag, windowPosition,
    alwaysOnTop, avoidFocus, nativeFolderDialog,
    tray, autostart, notifications, globalShortcut, foregroundActivity

Gunakan nilai supported/unsupported/unknown beserta alasan (atau bool + alasan);
frontend harus memperlakukan unknown sebagai tidak didukung untuk operasi yang
berisiko kehilangan input. Handshake capability sebelum aktivasi fitur. Update
status bila display berubah/gagal. Pertahankan bentuk API yang dipakai lama
sebisa mungkin, perubahan additive dengan default aman. Backend menolak request
click-through yang tidak disokong; jangan hanya menyembunyikan tombol.

**Pet X11:** gunakan backend native yang sesuai (mis. X11/XCB melalui crate
target-specific), 25 Hz event push seperti skema Windows, tanpa polling IPC
per-frame. Uji monitor negatif, multi-monitor, skala 100/125/150/200%, perubahan
monitor serta tear-down thread. Validasi transform koordinat aktual GTK → CSS.

**Pet Wayland:** tidak ada akses universal ke posisi global surface/kursor;
jangan coba membaca /dev/input, memasang keylogger, menuntut root, atau
mengakali compositor. Gunakan pointer DOM lokal, drag dari gestur user
(`start_dragging` bila bisa), jendela normal bila transparansi/topmost gagal.
Nonaktifkan punch-through bila tidak ada cara mengembalikan input; jika
backend berhenti di tengah sesi, pulihkan input dan status, sediakan close
dari main. Selalu bisa kembali ke Chat. Jangan paksa GDK_BACKEND=x11 global.
Fitur layer-shell/KWin/GNOME khusus baru dievaluasi sebagai integrasi opt-in
setelah baseline.

**Desktop:** pakai capability yang nyata untuk tray/status notifier dan
notifikasi desktop/portal; bila tray tidak ada, jangan sembunyikan main ke
tray. Autostart via XDG Autostart/portal yang tersedia, user opt-in, hanya
menghapus entri milik instalasi sendiri. Global shortcuts portal opsional
berdasarkan compositor; foreground activity default unknown, tidak mengumpulkan
judul/jalur proses. Agenda tetap jalan saat aplikasi hidup; wake/resume Linux
refresh via mekanisme yang tersedia (uji suspend/resume/DST), bukan polling
semua proses. IPC dan validasi label main/pet/capture tetap dipertahankan.

### 4.2 Path dan persistensi (wajib sebelum paket sistem)

Pertahankan tata letak Windows sekarang dan dev repo tanpa migrasi paksa;
Linux portable boleh memakai layout yang sama secara eksplisit. Untuk instalasi
Linux, bedakan **read-only resource** (static untuk adapter eksternal/OBS/harness,
aset paket) dengan **writable app root**. Pada fase pertama, tempatkan layout
lama `data/`, `.agent-memory/`, `engines/` di bawah
`${XDG_DATA_HOME:-$HOME/.local/share}/lumimi/` agar data lama tetap kompatibel
dan tidak perlu langsung memecah seluruh schema. Cache yang dapat dihapus dapat
masuk XDG_CACHE_HOME setelah path-contract tersedia; pemisahan config/state ke
XDG_CONFIG_HOME/XDG_STATE_HOME adalah tahap lanjutan yang butuh migrasi atomik.
Abaikan variabel XDG relatif atau kosong; validasi direktori bisa dibuat/ditulis.

Usul precedence: override data-root eksplisit (env/arg yang terdokumentasi),
dev/portable yang memang dipilih, default writable Linux. Resource root dari
Tauri resource dir untuk paket atau sibling static untuk portable/dev.
Tetapkan mode launch secara eksplisit, jangan memilih instalasi berdasarkan
cwd acak atau mencoba menulis ke mount AppImage /usr/opt. Simpan satu
`AppPaths` dalam state shell, teruskan ke server dan semua IPC (agenda,
session, model import, desktop, browser, media, Agent). Audit semua `root.join`
sebelum merilis paket. Token instalasi tetap berdasarkan identitas root
writable yang stabil; uji dua instalasi, dua user, port bentrok, attach ke
server standalone yang benar. Jangan jadikan token identitas sebagai autentikasi.

Data user tidak dibundel atau di-commit. Tetapkan permission user-only untuk
config/keys dan data sensitif Linux. Uji case-sensitive file names, spasi,
Unicode, symlink/path traversal, read-only resource, rename atomic. Migrasi
portable → installed hanya dengan persetujuan, backup dan verifikasi.

### 4.3 Audio, renderer, browser

- Satukan pemilihan artefak runtime ORT berdasarkan OS/arch/versi antara setup
  script, unduhan lazy core, packaging dan media status. Windows x64 tetap
  DirectML 1.22.0 + DLL pendukung; Linux x64 gunakan paket CPU ONNX Runtime resmi
  dengan API cocok ort 2.0.0-rc.10 dan libonnxruntime.so beserta library yang benar.
  Versi, nama artefak dan checksum Linux dikonfirmasi sebelum implementasi.
  Gunakan lock, file temporer, validasi hash/arsitektur, ekstraksi terbatas
  tanpa path traversal, rename aman, status retry. Hindari perubahan
  LD_LIBRARY_PATH global dan loading library dari cwd tidak tepercaya.
- TTS tidak wajib ada untuk boot; unduhan on-demand setelah tindakan user,
  kegagalan runtime/model hanya mematikan TTS lokal dan menyediakan info
  retry/text-only atau provider lain yang dipilih user. STT native tetap
  opsional engine-stt. Untuk Linux uji native whisper CPU, fallback browser
  WASM dan audio lokal; tidak otomatis beralih cloud.
- Deteksi WebGL2/WebGL, perangkat lemah/software rendering, AudioContext,
  AudioWorklet, getUserMedia, permission dan codec; uji WebKitGTK embedded
  dengan API loopback CORS/IPC sebenarnya, termasuk origin platform yang
  berbeda. Jangan merender lewat backend atau membuat pipeline renderer baru.
  Driver workaround opt-in, bukan GPU disable untuk semua.
- Discovery browser Linux: override executable eksplisit tervalidasi,
  default Chromium-compatible dari desktop bila bisa, PATH dan lokasi distro
  dikenal (`chromium`, `chromium-browser`, `google-chrome`,
  `google-chrome-stable`, `microsoft-edge`, `microsoft-edge-stable`).
  Perhatikan PATH aplikasi GUI berbeda dari login shell. Firefox bukan CDP
  Chromium; jangan menganggapnya kompatibel. Tambah pref chromium additive,
  status jenis engine dan label id/en. Jangan jalankan string shell hasil
  parsing asosiasi desktop. CDP loopback, profil terisolasi, approval/browser
  policy login/captcha tetap; jangan pakai --no-sandbox untuk mengatasi error.
  Missing browser tidak memblokir chat; Assistant file/git/terminal tetap jalan.
  Close/cancel hanya proses milik Lumimi; tangani subprocess dengan aman,
  fokus jendela best-effort, jangan bunuh browser pribadi.
- Pertahankan setup Cubism Core resmi dan lisensi redistribusi; verifikasi
  semua bundle wajib ada sebelum paket dibuat. Jangan commit Core proprietary,
  rig milik user, token, config atau model inferensi. Offline setelah aset
  lokal disiapkan harus bisa memakai agenda/fitur lokal.

## 5. Build/release: per-OS, tidak ada cross-build wajib

Target CLI berikut adalah **kontrak usulan**; command lama Windows tetap:

| Perintah | Windows | Linux |
|---|---|---|
| `bun run build` | Bundel frontend seperti sekarang | Sama |
| `bun run dev` | Core browser dev | Core browser dev/headless |
| `cargo run -p lumimi` | Shell Windows | Shell Linux dengan paket sistem yang sesuai |
| `bun run test` + `bunx tsc --noEmit` | TS/guard/typecheck | Sama |
| `cargo test --workspace --locked` | Workspace host Windows | Workspace host Linux desktop |
| `cargo test -p live2d-core -p live2d-engine --locked` | Core + engine saja | Headless tanpa GTK/WebKit |
| `bun run setup:ort` | DLL DirectML Windows | Runtime .so CPU Linux |
| `bun run dist` | dist/Lumimi/Lumimi.exe dan Inno Setup opsional | dist/linux-<arch>/Lumimi/Lumimi + static dan runtime opsional, arsip tar.gz executable mode terjaga |
| `bun run dist:linux:packages` | Tidak diperlukan/dijalankan | Paket .deb |
| `bun run dist:linux:rpm` / `bun run dist:linux:appimage` | Tidak diperlukan/dijalankan | Format preview opsional, native host |

Implementasi dispatch `print target -> validasi OS -> build frontend -> cargo
build -p lumimi --release --locked -> packaging host`. Ekstrak helper common
seperlunya. `src/dist.ts` dispatch ke Windows dan Linux sejak awal; jangan
hapus output OS lain; konfigurasi Linux Tauri override terpisah dari base
dan Inno Setup tidak disentuh. Perhatikan target dir kustom, executable bit,
resource bundle/static untuk core, notice dependency dan checksum artefak.
Tidak ada Bun/Rust/GTK dev headers yang harus dipasang pengguna Windows
untuk menjalankan paket. Untuk pengguna Linux portable/.deb, deklarasikan
runtime dependency yang tepat; bukan development tools. AppImage boleh
menyusul untuk distro glibc yang kompatibel setelah uji FUSE/media dan ukuran.

### CI independen

Desain baseline tiga workflow (implementasi: common/headless di ci-linux.yml,
ci-windows.yml terpisah; ci-linux-matrix.yml dan release-linux-preview.yml manual):

1. `ci-common.yml`: Bun lockfile, typecheck, frontend tests/guards; core/engine
   headless di Linux tanpa GTK; test offline fixture/mock setelah setup.
2. `ci-windows.yml`: runner Windows native; build/test shell, smoke Windows,
   package/installer terpisah hanya bila diminta/tag. Windows job tidak bergantung
   pada artefak hasil build Linux.
3. `ci-linux.yml`: runner Linux native; install dependency Tauri sesuai distro,
   compile/test shell, Xvfb smoke jika relevan (bukan bukti Wayland). Package
   pada runner/container baseline glibc tertua yang tervalidasi.

Push/PR shared code memicu kedua OS lewat CI (pengembang Windows cukup push);
perubahan khusus platform dapat melewati job berat OS lain bila tidak
memengaruhi shared code. Jangan gunakan path filter yang membuat required
status menggantung; pakai check ringan konsisten dan keputusan skip di job
jika diperlukan. Linux mula-mula advisory selama port berjalan; aktifkan
required check bersama setelah baseline hijau. Tidak mengabaikan regresi
permanen. Pisahkan cache berdasarkan OS/arch/toolchain/lock hash, pin versi
Bun/Rust dari toolchain yang terbukti kompatibel lockfile. Release tiap OS
menghasilkan artefak terpisah, checksum dan hasil validasi; Windows tidak
harus menunggu paket Linux ketika Linux masih experimental. Bila Linux gagal,
laporkan status nyata; jangan unggah artefak salah OS. Setelah support stabil,
rilis resmi lintas OS mengikuti tag/changelog/manifest version yang sama.

## 6. Urutan pekerjaan (PR kecil, dapat dibalik)

| Tahap | Perubahan | Kriteria lulus sebelum lanjut |
|---|---|---|
| 0. Baseline | Catat toolchain/lock, uji Windows terlebih dahulu dan core Linux, matriks CI serta fixture model yang berizin. | Baseline test/build Windows diketahui; failure Linux tercatat (log), bukan dugaan. |
| 1. P0 compile + boot | Guard pet_native, fallback capability, deps Linux, path state konsisten. | Core headless Linux compile/test, shell Linux compile dan membuka Chat tanpa GPU/TTS/browser; Windows workflow tetap lulus. |
| 2. Data + media | Root terpisah, import dialog, ORT CPU, mode perizinan mic, media status, browser discovery. | Paket/resource read-only bisa jalan; data persisten dari shortcut/cwd acak; TTS WAV CPU + fallback; CDP Chrome/Chromium dan path smoke. |
| 3. Pet lintas display | X11 sense + punch; Wayland fallback; capability gating UI dan recovery; lifecycle. | X11 fungsional pada matriks; Wayland Pet tetap interaktif dan bisa ditutup, tidak mengunci input; Windows Pet tidak regresi. |
| 4. Desktop + paket | Notifikasi, tray, autostart/portal sesuai capability; portable Linux dan .deb, CI release. | Fresh install offline setelah model/runtime tersedia, upgrade/uninstall tidak menghapus data; app launch tanpa developer tools. |
| 5. Ekspansi | Fedora/Arch, RPM, AppImage, ARM64, GPU backend (CUDA bila benar-benar diperlukan), sandbox distro. | Hanya promosikan target yang lulus smoke dan matriks; setiap format/arch mempunyai CI/tes sendiri. |

Tahap 1 dan 2 bisa menyediakan preview/headless sebelum mencapai paritas Pet.
Estimasi waktu sebaiknya dibuat sesudah baseline build aktual: risiko terbesar
ada di WebKitGTK/driver/audio, compositor Wayland, dan path packaging, bukan
logika Live2D atau AI yang sama.

## 7. Matriks verifikasi dan Definition of Done

Minimum smoke manual: Windows 10/11 (WebView2, GPU DirectML + CPU), Ubuntu/Debian
X11, GNOME Wayland, KDE Wayland, satu distro rolling, satu VM CPU-only, satu
server tanpa display. Tambah arsitektur ARM64 bila artefak runtime tersedia.
Uji tiap kombinasi fitur yang diklaim; Xvfb hanya tes X11 dasar.

- Unit/regresi offline: semua perintah gate repo, platform capability,
  path/instance token, resolver browser dari PATH fixture, manifest ORT
  per OS/arch, corrupt/missing file, process cancel, i18n parity, guard UI.
  Tidak menyentuh config nyata, model berlisensi, jaringan LLM.
- Demo Chat dengan mock dan agenda offline; import model berizin (case-sensitive
  dan Unicode), kedip/motion/lip-sync pada WebKitGTK; render GPU tersedia/tiada.
- Mic denied, device hilang, permission revoke, audio playback via PipeWire
  atau PulseAudio, TTS/STT lokal CPU, runtime/model hilang/korup, offline.
  Jangan menyalakan cloud otomatis; kamera lokal 100%.
- Assistant terminal sh/bash/zsh/fish (atau pilih interpreter POSIX yang
  teruji), git/file approval, safe_path/symlink, timeout/cancel, child cleanup,
  browser CDP profil sendiri, browser tidak terinstal, motion harness.
- Mode switch + teardown VTuber, Assistant subscription, Pet close/relaunch,
  monitor/DPI, focus dan safe click-through; jika capability unsupported,
  UI menjelaskan dan tidak mengaktifkannya. Tray tak ada → close benar,
  notifikasi ditolak → agenda masih terbaca.
- Instal/launch dari folder sendiri, shortcut GUI, home nonstandar/readonly
  package, XDG override, dua instalasi/port bentrok, upgrade/uninstall/reinstall.
  Uji paket pada mesin bersih tanpa Cargo/Bun, dengan library runtime yang
  dideklarasikan, serta periksa binary/dependency sesuai host.
- Windows: command/script/output dist lama, installer, config/data lama,
  TTS DirectML fallback CPU, dialog folder, agenda, shortcut, tray dan Pet
  lulus tanpa WSL/GTK atau instalasi toolchain Linux.

## 8. Rujukan dan batas audit

Rujukan repo: AGENTS.md, ARCHITECTURE-TAURI-RUST.md, MODES.md, README-ID.md,
serta file pada tabel audit. Ikuti kontrak model-agnostic, motion, keamanan dan
lifecycle yang sudah terkunci, baca dokumen wajib tambahan sebelum mengubah
domain terkait.

Rujukan eksternal:
- Tauri v2 prerequisites: https://v2.tauri.app/start/prerequisites/
- Tauri AppImage (glibc, media, PATH GUI): https://v2.tauri.app/distribute/appimage/
- Wayland protocol: https://wayland.freedesktop.org/docs/book/Protocol.html
- XDG Base Directory: https://specifications.freedesktop.org/basedir/latest/
- GlobalShortcuts portal: https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html

Audit awal dilakukan atas clone bersih. Pada audit lanjutan, toolchain dan
paket development Linux disiapkan di lingkungan pengujian; hasil aktual dan
batas verifikasi dicatat terpisah pada [STATUS-LINUX-PORT.md](STATUS-LINUX-PORT.md).
Tabel target roadmap bukan klaim paritas atau kompatibilitas yang sudah diuji.
