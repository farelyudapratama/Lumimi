# Audit Tahap 0 Lumimi • 29 Desember 2026

**Keputusan rilis ditahan.** Ada risiko kehilangan berkas saat Undo, aksi yang dianggap berhasil tanpa efek teramati, dan celah izin untuk arsip screenshot. Pengukuran disk wajib belum terpenuhi. Audit mengikuti [flow yang disetujui](RISET-FLOW-LUMIMI-2026-12-29.md). Implementasi menunggu persetujuan berikutnya.

## Lingkup dan cara membaca hasil

Windows, Lumimi 0.2.1, Bun 1.5.0, Cargo 1.100.1, HEAD `87889c1` dengan 91 entri lokal di `git status --short` sebelum laporan ini. Nomor baris berlaku untuk workspace saat diuji, termasuk berkas yang belum dilacak Git. Pengujian UI memakai frontend yang baru dibangun, core Rust dev baru dan profil terpisah pada loopback. Tidak memakai akun eksternal, kunci AI atau model pribadi. Pengujian di browser tidak mencakup IPC native Tauri.

- **SUDAH JALAN** berarti operasi spesifik pada baris tersebut menghasilkan efek teramati dalam lingkup uji yang disebut. Status ini tidak meluluskan fitur induk untuk rilis.
- **SETENGAH** berarti ada jalur implementasi, tetapi ada kesenjangan atau bukti end-to-end masih kurang. Semua klaim yang hanya ditopang kode, termasuk perilaku desktop setelah restart, berstatus **BELUM TERVERIFIKASI** saat dijalankan.
- **BELUM ADA** berarti mekanisme yang diminta tidak ditemukan dalam jalur yang ditelusuri. Nomor baris menunjuk lokasi terdekat yang menjelaskan batasnya. Hasil pencarian negatif terbatas pada workspace ini.

## Bukti eksekusi

| Perintah atau pemeriksaan | Keluar | Hasil |
|---|---|---|
| `bun run build` | 0 | Core 6.x kompatibel sudah ada. Lima keluaran frontend berhasil dibangun. |
| `bun run tsc --noEmit` | 0 | Tanpa diagnostik. |
| `bun run test` | 0 | `Ran 838 tests across 64 files`, lalu `GUARDS TOTAL: 371 passed, 0 failed`, tujuh suite guard, nol dilewati. |
| `cargo test --workspace --locked` | 0 | 318 + 11 + 2 = 331 lulus, 0 gagal, 4 diabaikan. Dua tes browser nyata bertanda ignore di `core/src/browser/mod.rs:1544–1566`. Uji lokal di bawah terpisah dari tes tersebut. |
| `git diff --check` | 0 | Peringatan konversi LF ke CRLF pada berkas lokal. Pemeriksaan ini tidak mencakup berkas untracked. |
| `cargo build --locked -p live2d-core --bin live2d-core` | 0 | `Finished dev profile`. |
| `target/debug/live2d-core.exe` dengan HOST loopback, PORT 49371 dan cwd sementara | Dihentikan manual, 1 sesudah Ctrl+C | Server siap. GET `/api/version` mengembalikan `core_version=0.2.1`. Setelah pengujian, kedua browser dan server audit ditutup. |
| `wpr.exe -status`, `wpr.exe -profiles`, `whoami /priv`, `whoami /groups` | Pemeriksaan lingkungan | Profil DiskIO dan FileIO ada. WPR tidak merekam. Akun proses tidak memiliki SeSystemProfilePrivilege, bukan administrator atau anggota Performance Log Users. WPA dan xperf tidak ditemukan di PATH. |
| PowerShell `Get-CimInstance Win32_Process` dua kali dengan `Start-Sleep -Seconds 60` | 0 | 11 PID yang cocok, 272.078 byte I/O tulis total. Rincian dan batas interpretasi di bagian SSD. |

Tes Rust yang teramati lulus mencakup `migrasi_konflik_selesai_dan_hapus`, `izin_sesi_allowlist_dan_stop_mengosongkan`, `cancel_saat_pause_membuang_kartu_dan_melepas_slot`, `plugin_terbatas`, `kelola_skill_dan_cabut_izin_tertunda`, `berkas_sensitif_tak_dibaca_atau_dicari`, `undo_snapshot_revert_mutation_paths` dan `budget_llm_per_tugas_habis`. Tes tersebut tidak mencakup seluruh skenario negatif di bawah.

### Reproduksi yang dijalankan

1. Playwright membuka Lumimi dalam profil pengujian, memilih **Continue without a character** dan mengirim **Ingetin gw tiap Senin jam 9** di Chat. UI menampilkan contoh cara menulis pengingat. Tidak ada kartu persetujuan. Pemeriksaan judul kosong di `src/client/shell/agenda.ts:97–109` menjelaskan hasil itu.
2. Kirim **Ingetin gw rapat tiap Senin jam 9**. UI menampilkan **Agenda · 1 · 09:00 rapat** dan **Weekly** tanpa persetujuan. Di zona Asia/Jakarta, entri browser berisi Senin 4 Januari 2027 pukul 09.00 +07. Setelah muat ulang jumlah tetap satu. Di **Assistant → Schedule → Fill draft**, nilai kolom menjadi `rapat`. **Integrations** memberi tahu bahwa pengelolaan skill dan MCP memerlukan aplikasi desktop.
3. Secara terpisah, PowerShell `Invoke-RestMethod -Method Post` memanggil `/api/browser/open` pada origin audit lokal yang diberi izin, lalu `inspect`. Chrome terhubung. Dua permintaan `click` memakai referensi terbaru untuk **Continue without a character** dan **Assistant**, masing-masing mengembalikan `ok:true`. Snapshot tetap 86 node dan layar tetap menampilkan onboarding. `focus` mengembalikan `ok:false`. Penyebab klik awal belum dipastikan.
4. `point` pada tautan lanjut membuka Chat, diverifikasi lewat textbox di snapshot baru. `type` mengembalikan `chars:33`, dengan isi yang cocok pada pembacaan ulang. `click` tombol Send menghasilkan satu pengingat mingguan, diverifikasi lewat `inspect`. `navigate` ke halaman lokal dengan query berbeda mempertahankan entri. Setelah `close → open → inspect`, entri masih terlihat. Ini menguji pembukaan ulang profil Chrome, bukan restart aplikasi native.
5. GET `/api/assistant/status` di core dev menunjukkan `desktop_action`, `write_file` dan `run_command` bertipe mutating, tetapi `browser_screenshot` bertipe safe. Pengujian tidak meminta pembuatan arsip screenshot. Pratinjau untuk mengecek hasil klik dibaca dalam RAM.

## Matriks kebutuhan

### A • Browser dan desktop

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Buka, navigasi dan baca halaman | SUDAH JALAN | Chrome lokal pada langkah 3–4. `core/src/lib.rs:130–142,981–1009`, `core/src/browser/mod.rs:928–977`. Belum menguji situs login. |
| Klik target | SETENGAH | Tombol Send berhasil, dua klik awal tidak mengubah layar. `core/src/browser/mod.rs:616–621,1017–1033,1207–1217`. |
| Ketik ke textbox | SUDAH JALAN | Langkah 4, hasil dibaca ulang secara independen. `core/src/browser/mod.rs:1056–1074,1218–1230`. |
| Kontrol aplikasi desktop | SETENGAH | Daftar jendela, buka Notepad/Kalkulator, fokus, pulihkan dan minimalkan. `agent-shell/src/assistant_windows.rs:12–85`. Kontrol isi aplikasi umum belum ditemukan. |
| Verifikasi otomatis tiap aksi | SETENGAH | Halaman diperiksa sebelum input. Respons klik dan ketik mengikuti dispatch, tanpa pemeriksaan efek yang dituju. `core/src/browser/mod.rs:1017–1033,1056–1074`, `core/src/lib.rs:1012–1046`. |
| Batas retry per aksi | SETENGAH | Anggaran loop 25 langkah dan 60 panggilan model per tugas di `core/src/agent/assistant.rs:18,179–197,863–888`. Belum ada pemisahan universal antara mengulang pemeriksaan dan mengulangi efek. |
| STOP darurat | SETENGAH | Batal tugas dan pelepasan kartu teruji. `src/client/agent/panel/workbench.ts:624–635`, `core/src/agent/assistant.rs:540–554,1248–1250,2358–2380`. STOP global untuk browser, MCP dan turunannya belum terbukti. |

### B • Jadwal

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Sekali, tanggal dan hari tertentu | SETENGAH | Parser dan tes tanggal valid, ambigu serta hari lokal di `src/client/shell/agenda.ts:69–146`, `test/agenda.test.ts:26–66`. Belum menguji notifikasi native sampai jatuh tempo. |
| Harian dan hari kerja | SETENGAH | Editor `src/client/shell/agenda-view.ts:141–184`, perhitungan berikutnya `src/client/shell/agenda.ts:279–285`. Tidak ada pilihan kombinasi hari bebas di editor tersebut. |
| Membuat mingguan dengan judul dan mengisi draf Asisten | SUDAH JALAN | Langkah 2 dan 4. `src/client/shell/agenda.ts:497–509`, `src/client/agent/panel/schedule.ts:42–52`. Draf perlu dikirim pengguna. |
| Kalimat contoh → kartu → Pet | SETENGAH | Judul kosong ditolak, judul lengkap langsung disimpan. Pet hanya memunculkan bubble ketika jendela utama tidak terlihat. `src/client/shell/agenda.ts:97–109,487–511`, `src/client/pet/pet-entry.ts:963–966`. |
| Zona waktu dan DST | SETENGAH | Jam lokal dan tenggat absolut tersimpan. Skema `core/src/agenda.rs:7–23` tidak memuat zona IANA. `src/client/shell/agenda.ts:127–146,279–285` memakai waktu perangkat. |
| Bertahan setelah restart | SETENGAH | Profil Chrome berhasil dibuka ulang. SQLite desktop dan pengujian transaksi di `core/src/agenda.rs:76–95,232–270`. Restart native dua jendela BELUM TERVERIFIKASI. |
| PC mati dan jadwal terlewat | SETENGAH | Ada tampilan terlambat dan query tenggat saat terbuka. `src/client/shell/agenda-view.ts:312–318,343–344`, `core/src/agenda.rs:203–225`. Belum ada ringkasan jumlah kejadian lewat per jadwal. |
| Tidak ganda | SETENGAH | Ada revisi dan ID operasi selesai di `core/src/agenda.rs:144–172`. Penanda notifikasi masih memakai RAM di `core/src/agenda.rs:203–215` dan `src/client/pet/pet-entry.ts:963–966`. Belum ada klaim pengiriman persisten per kejadian. |

### C • Google

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Calendar OAuth resmi dan scope minimum | BELUM ADA | `src/client/shell/agenda.ts:154–158`, `src/client/shell/agenda-view.ts:222–231` membuka draf Calendar. Draf tidak menyinkronkan kalender. |
| Gmail OAuth resmi dan scope minimum | BELUM ADA | `core/src/agent/extensions.rs:268–301` meneruskan operasi MCP lokal. Tidak ditemukan koneksi Gmail native atau pemisahan izin kirim dan baca. |
| Drive OAuth resmi dan scope minimum | BELUM ADA | Jalur MCP sama di `core/src/agent/extensions.rs:284–321`. Tidak ditemukan pemilihan berkas Drive melalui OAuth Lumimi. |
| Penyimpanan token di OS dan pencabutan Google | BELUM ADA | `src/client/agent/panel/workbench.ts:153` dan `core/src/agent/assistant.rs:369–370` mencabut izin sesi agen. Tidak ditemukan pengelola token Google atau pencabutan grant jarak jauh. |

### D • Skill, MCP dan plugin

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Tambah atau edit skill dan MCP lokal | SETENGAH | Editor, tes dan penyimpanan ada di `src/client/agent/panel/integrations.ts:84–138`, `core/src/agent/extensions.rs:140–224,424–464`. Tes core lulus. UI native belum diuji. |
| Aktif dan nonaktif per plugin | SETENGAH | Penanda persisten dan pengecekan saat akses di `core/src/agent/extensions.rs:59–67,166–184,279–295`. Uji izin tertunda lulus. Belum menguji operasi yang sudah dimulai. |
| Hapus dari UI | BELUM ADA | Daftar operasi pengelolaan di `core/src/agent/extensions.rs:140–197` dan tombol `src/client/agent/panel/integrations.ts:84–138` belum memuat pelepasan plugin. |
| Izin per plugin | SETENGAH | Alamat dan daftar tool diperiksa kembali, akses sekali di `core/src/agent/extensions.rs:8–13,84–103,268–295`. Belum ada pengikatan izin ke versi definisi dan batas data keluar. |
| Isolasi kegagalan | SETENGAH | Server eksternal, timeout tes 12 detik dan panggilan 30 detik di `core/src/agent/extensions.rs:146–155,294–295,353–400`. Perlu uji crash, kegagalan berulang dan jeda plugin tunggal. |

### E • Konteks terpadu

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Satu sumber state, riwayat dan memori empat mode | SETENGAH | Sesi Companion di `core/src/companion_session.rs:16–80`, riwayat Asisten di `core/src/agent/sessions.rs:129–212`. Asisten bisa membaca memori Companion lewat `core/src/agent/loop_.rs:626–630,763–778`. Riwayat tunggal berfilter audiens belum terbukti. |
| Chat atau Pet memicu tugas Asisten dan melihat progres | SETENGAH | Handoff dan penolakan saat sibuk di `src/client/agent/brain.ts:777–856`. Status ringkas teruji di `src/client/agent/worker-status.ts:26–58`, `test/worker-status.test.ts:8–55`. Tidak menjalankan tugas LLM aktual. |
| Asisten meneruskan ke Chat, progres dua arah | BELUM ADA | `src/client/agent/brain.ts:830–856` menangani respons handoff asal. `src/client/agent/worker-status.ts:38–44` hanya merangkum layanan. Belum ditemukan aksi eksplisit Lanjutkan di Chat yang mempertahankan ID, hasil dan klarifikasi lintas panel. |
| Stream berbagi konteks privat dengan aman | SETENGAH | Ringkasan layanan menghindari teks tugas di `src/client/agent/worker-status.ts:38–44`. Peralihan mode di `core/src/mode.rs:32–52`. Filter publikasi privat per tugas saat siaran belum terbukti. |

### F • Kesadaran lingkungan

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Versi aktual dari core | SUDAH JALAN | GET `/api/version` menghasilkan 0.2.1. `core/src/lib.rs:65–68,103`, `agent-shell/src/main.rs:70–72`. |
| OS, mode dan versi tersedia bersamaan bagi AI | SETENGAH | Mode di `core/src/mode.rs:19–24`, IPC di `agent-shell/src/main.rs:70–72,106–113`, panel dan status di `src/client/agent/brain.ts:602`. Tidak ditemukan ringkasan tunggal OS dan versi yang konsisten di semua mode. |
| Alat, izin aktual dan klaim yang akurat | SETENGAH | Status mengembalikan registry statis dan daftar izin di `core/src/agent/assistant.rs:388–404`. Katalog memeriksa ketersediaan desktop di `core/src/agent/extensions.rs:104–131,268–275`. Dalam host dev alat desktop terdaftar, pemasangan sebenarnya ada di shell Windows `agent-shell/src/main.rs:376`. Belum ada jaminan klaim model mengikuti keadaan itu. |

### G • Akses file dan edit diri

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Cari dan edit berkas | SETENGAH | Jalur daftar, baca, cari, tulis, edit dan hapus di `core/src/agent/loop_.rs:598–607`, verifikasi hasil dan tes di `core/src/agent/tools.rs:146–210,450–467,534–539`. Bergantung pada folder kerja. |
| Temukan file dan sumber Lumimi tanpa memilih folder | BELUM ADA | `core/src/agent/tools.rs:64–68` menolak folder kosong. `lumimi_setting` di `core/src/agent/loop_.rs:32` hanya mengubah preferensi tertentu. |
| Tampilkan diff atau aksi dan tunggu izin sebelum menulis, menghapus atau menjalankan | SETENGAH | Tool file dan perintah diklasifikasi mutating di `core/src/agent/loop_.rs:34–37`. Kartu dan gate di `src/client/agent/panel/workbench-view.ts:883–934`, `core/src/agent/assistant.rs:1159–1174`. Arsip screenshot melewati gate ini karena ditandai safe di `core/src/agent/loop_.rs:50` tetapi menulis di `core/src/browser/mod.rs:823–831,1239`. |
| Sekali, sesi ini, tolak dan cabut | SETENGAH | Pilihan UI di `src/client/agent/panel/workbench-view.ts:883–905`. Kunci folder dan perintah, pencabutan dan tes sesi di `core/src/agent/assistant.rs:230–249,369–370,1680–1687,2100–2133`. Plugin dan desktop memang sekali sesuai flow. Pembatasan proses turunan belum terbukti. |
| Backup dan pemulihan | SETENGAH | Snapshot teks di RAM dan Undo manual di `core/src/agent/assistant.rs:34–39,76,592–616,1397–1413`. Gagal membaca teks dan file yang belum ada sama-sama menjadi None. Revert pada None mencoba menghapus dan mengabaikan error. Risiko kehilangan isi non-UTF-8 atau pelaporan pulih palsu. Tidak diuji secara destruktif. |
| Edit diri terisolasi → tes → rollback otomatis | BELUM ADA | `core/src/agent/assistant.rs:1238–1254,1397–1413` mengambil snapshot per operasi. Tidak ditemukan transaksi patch, uji wajib, perlindungan edit bersamaan dan pemulihan setelah crash. |
| Blokir password, SSH, area sistem | SETENGAH | Batas path, filter baca dan pencarian di `core/src/agent/tools.rs:64–97,137–142,246,488–502`. Tulis, edit dan hapus di baris 146–210 memakai safe_path tanpa filter sensitif yang sama. Pemeriksaan shell di baris 290–313 bersifat heuristik. |
| AI tidak dapat mengubah approval dan blokirnya sendiri | BELUM ADA | `core/src/agent/tools.rs:64–87,146–210,290–313` membatasi lokasi kerja. Tidak ditemukan batas otoritas independen yang melindungi aturan jika sumber Lumimi sendiri menjadi folder kerja. |
| Isi eksternal diperlakukan sebagai data | SETENGAH | Arahan prompt di `core/src/agent/loop_.rs:273–275` dan label skill di `core/src/agent/extensions.rs:279–285`. Belum ada bukti pemisahan tujuan dan izin secara menyeluruh untuk web, email, file dan lintas alat. |

### SSD • Syarat rilis

| Kebutuhan | Status | Bukti dan batas |
|---|---|---|
| Tanpa tulis per token | SETENGAH | Buffer di `core/src/agent/answer_stream.rs:7–18,32–104`, pratinjau di `src/client/agent/panel/workbench-view.ts:1405–1412`. Sesi diserialisasi di `core/src/agent/sessions.rs:129–133,185–212`. Belum ada jejak semua proses saat streaming. |
| Tanpa tulis per frame Pet atau polling | SETENGAH | Loop frame `src/client/pet/pet-entry.ts:383–403`, simpan anggaran saat record di baris 864–895. Polling pratinjau di `src/client/browser/panel.ts:275–276`, query agenda baca saja di `core/src/agenda.rs:203–225`, simpan status koneksi hanya jika berubah di `core/src/config.rs:394–414`. Belum diuji per frame atau polling native. |
| Log WARN, maksimal 5 × 10 MB termasuk aktif, tanpa debug permanen | BELUM ADA | Retensi riwayat tugas di `core/src/agent/store.rs:56–63,162–174` terpisah dari log diagnostik. Tidak ditemukan konfigurasi terpadu level, rotasi, dan masa simpan log. Tidak ada bukti bahwa debug permanen pasti aktif. |
| Transaksi batch, WAL, cache, VACUUM | SETENGAH | Transaksi Agenda di `core/src/agenda.rs:76–95` dan rencana di `core/src/agent/store.rs:174–194`. Tidak ditemukan VACUUM berulang atau konfigurasi eksplisit batas WAL/cache SQLite. Mode jurnal nyata perlu diperiksa sebelum menentukan kebijakan WAL. |
| Screenshot dan data sementara | SETENGAH | Pratinjau dalam memori di `core/src/lib.rs:961–979`. Cache browser diberi argumen 32 dan 16 MiB di `core/src/browser/mod.rs:287–288`, arsip dibatasi 64 MiB di baris 815–831. Belum ada pembersihan otomatis menyeluruh. |
| Tanpa retry atau restart tak terbatas | SETENGAH | Batas tugas ada, tetapi Twitch menyambung ulang setelah 5 detik selama sesi aktif di `core/src/vtuber.rs:339–351,400–404`. Error jaringan YouTube menunggu 10 detik lalu mengulang di baris 490–528. Polling sehat harus tetap dibedakan dari retry gagal. |
| Tulis idle <50 MB/hari dan ukur seluruh proses minimal satu jam | BELUM ADA | Belum ditemukan pengukuran rilis yang memenuhi syarat. Batas cache di `core/src/browser/mod.rs:287–288` mengatur ruang, bukan volume tulis harian. |
| Peringatan dan auto-pause | BELUM ADA | `core/src/agent/assistant.rs:397–404` mengekspos anggaran panggilan AI. Tidak ditemukan telemetri tulis disk, ambang per mode, atau UI pemulihan jeda SSD. |

Pencarian negatif menggunakan `rg -n -i` pada `core/src`, `agent-shell/src`, dan `src/client` mencakup OAuth2, scope Gmail/Drive/Calendar, pengelola kredensial, journal_mode, wal_autocheckpoint, journal_size_limit, cache_size, VACUUM, tracing_subscriber, rotasi log, GetProcessIoCounters, WriteTransferCount dan auto-pause. Pemeriksaan manual mengikuti pemanggil dan jalur penyimpanan yang disebut di tabel.

## Pengukuran awal dan batas bukti

| Skenario | Hasil |
|---|---|
| Core dev idle dengan browser otomasi lokal terbuka, 60,1176 detik | PID 10744 core 0 byte. Sepuluh proses Chrome 272.078 byte. Total 11 PID yang sama di awal dan akhir. Dua penyumbang tertinggi 190.317 dan 61.512 byte. |
| Idle Lumimi native ≥60 menit, termasuk WebView2 dan turunan sementara | **BELUM TERVERIFIKASI**. Profil diperlukan untuk atribusi disk tingkat OS. Sampel CIM tidak memenuhi kebutuhan itu. |
| Idle dengan Pet ≥60 menit | **BELUM TERVERIFIKASI**. Belum menjalankan shell dan model Pet native dalam lingkungan pengukuran terisolasi. |
| Chat, Stream, tugas Asisten | **BELUM TERVERIFIKASI**. Pengujian UI lokal belum mengukur beban native per skenario dengan seluruh proses. |
| Ambang dan jeda otomatis | **BELUM TERVERIFIKASI**. Mekanisme belum ditemukan. |

Sampel memakai selisih WriteTransferCount berdasarkan PID dan waktu pembuatan. Counter mencakup I/O non-disk, tidak menangkap turunan yang hidup hanya di antara kedua sampel dan tidak mencakup Playwright eksternal, WebView2 atau proses bersama. Jangan mengekstrapolasinya ke MB/hari. Batas target setara kurang dari 2.083.333,33 byte/jam jika dirata-ratakan. Acuan pengukuran ada di [protokol riset](RISET-FLOW-LUMIMI-2026-12-29.md) dan [profil WPR Microsoft](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/recording-for-resource-based-analysis).

## Rencana berurutan setelah persetujuan

| Prioritas | Satu hasil kerja per langkah | Uji penerimaan manual utama |
|---|---|---|
| P0.1 | Tutup risiko kehilangan file dan celah izin. Bedakan file baru, snapshot gagal dan berkas biner. Lindungi kebijakan secara independen dan periksa semua jalur keluaran agen. | Di proyek uji, tolak tulis, hapus, perintah dan ekspor screenshot. Pastikan tidak ada perubahan. Uji izin terbatas, pencabutan, konflik edit, file biner dan konten eksternal yang meminta perluasan izin. |
| P0.2 | Selesaikan STOP lintas panel, pembatalan anak proses dan batas retry termasuk Stream. | Tekan STOP saat menunggu izin dan saat alat berjalan. Putuskan jaringan, periksa batas percobaan dan pemulihan manual tanpa pengiriman ganda. |
| P0.3 | Ukur baseline native sebelum optimasi SSD, lalu pasang batas log, database, sementara dan jeda berdasarkan atribusi yang terukur. | Rekam pembanding sistem, idle biasa dan Pet masing-masing ≥60 menit, Chat, Stream, Asisten dan shutdown. Periksa event hilang, proses singkat, peringatan dan jeda. Ulangi setelah perubahan. |
| P1.1 | Satukan informasi kemampuan aktual. | Tanya kemampuan di empat mode, cabut izin dan matikan plugin. UI dan model harus berubah tanpa restart. |
| P1.2 | Tuntaskan Agenda Chat → persetujuan → Pet. | Ulangi kalimat asli, setujui, restart, lewati tenggat, uji dua jendela, tunda, DST dan zona pindah. Pastikan satu notifikasi privat. |
| P1.3 | Satukan riwayat dan progres dengan batas audiens. | Mulai dari Chat, lanjutkan di Asisten lalu kembali ke Chat. Uji saat Stream dan pastikan tidak ada data privat di keluaran penonton. |
| P1.4 | Verifikasi browser dan kontrol desktop Windows. | Ulangi onboarding dan pengisian teks, ubah fokus di tengah aksi, paksa timeout. Hasil meragukan wajib ditahan. |
| P2.1 | Lengkapi penghapusan, izin dan karantina plugin. | Tambah, uji, nonaktifkan, aktifkan dan hapus. Matikan server saat dipakai dan pastikan panel lain tetap responsif setelah restart. |
| P2.2 | OAuth Google resmi. Kerjakan Calendar, Gmail lalu Drive satu per satu. | Uji izin minimum, penolakan sebagian, token kedaluwarsa, restart, pencabutan offline dan online, serta bukti aksi tanpa mengirim ulang. |
| P2.3 | Pencarian tanpa pemilih folder lalu edit diri terisolasi. | Pastikan proyek kotor tetap utuh, paksa tes gagal dan hentikan aplikasi di tengah penerapan. Verifikasi rollback setelah restart dan penolakan perubahan kebijakan. |

Setiap langkah wajib menyertakan UI Indonesia dan Inggris, penanganan error, penyimpanan yang sesuai, restart, tes regresi, pengukuran tulis sebelum dan sesudah, serta laporan langkah manual. Menetapkan alat pengukuran dilakukan sebelum perubahan pertama. Jangan menunggu P0.3 untuk mulai merekam baseline. Tahap berikutnya menunggu persetujuan pengguna atas audit dan prioritas ini.
