# Lumimi untuk pemakaian sehari-hari

**Status 13 Desember 2026.** Implementasi PR 01–12 ada di working tree.
Nomor PR di sini menyatakan tahapan kerja. Perilaku aktual dijelaskan di
[MODES.md](MODES.md) dan [arsitektur aktif](ARCHITECTURE-TAURI-RUST.md).
Daftar di bawah mencatat cakupan implementasi dan pengujian yang masih
memerlukan perangkat atau konfigurasi nyata.

## Hasil yang ingin dicapai

Pengguna membuka Lumimi, melihat satu hal yang perlu diperhatikan, lalu langsung mengetik atau bicara. Ia bisa pindah antara Chat dan Pet tanpa mengulang konteks. Ketika pekerjaan memerlukan Assistant, pengguna dapat memantau, memberi izin, dan kembali ke percakapan semula. Saat API gagal, agenda dan timer tetap bekerja.

## Penyimpanan yang dipakai

| Data | Lokasi | Masa hidup dan pemulihan |
|---|---|---|
| Chat dan Pet desktop | RAM di `core/src/companion_session.rs` | Maksimal 400 giliran per proses. Bersihkan Chat mereset percakapan |
| Memori | `data/companion-memory.json` | Maksimal 120 entri, bisa dikoreksi atau dihapus di pengaturan |
| Agenda desktop | `data/daily.sqlite3` | SQLite v1 dengan transaksi, riwayat selesai dan ID impor |
| Agenda browser dev | `lumimi.daily.v2` | Hanya profil dan origin tersebut. Ekspor untuk pindah profil |
| Pekerjaan Assistant | `assistant-sessions.json` dan `.agent-memory/` | Tetap terpisah dari sesi Companion |
| Koneksi dan preferensi | `data/config.json` | Bagian `companion` opsional. Default memakai koneksi aplikasi |

Isi agenda, judul aplikasi dan aktivitas desktop tidak disisipkan ke prompt.
STT mengikuti pilihan provider sebelum parser menerima transkrip.

## Urutan implementasi

| PR | Hasil yang bisa dicoba | Bergantung pada | Perubahan skema |
|---|---|---|---|
| 01 | Melihat pekerjaan dan izin dari Chat | Baseline | Tidak ada |
| 02 | Percakapan Chat dan Pet tersambung | 01 | RAM saja |
| 03 | Agenda tahan perubahan profil server dan bisa dipulihkan | Baseline | SQLite v1 |
| 04 | Hari ini, pengulangan dan ringkasan | 03 | Memakai v1 |
| 05 | AI lokal opsional dan kendali biaya | 01, 02 | Preferensi opsional |
| 06 | Memori yang bisa diperiksa dan diperbaiki | 02, 05 | JSON aditif |
| 07 | Kesadaran aktivitas dan inisiatif yang tenang | 01, 04, 06 | Preferensi opsional |
| 08 | Status aplikasi, pemulihan koneksi dan penghematan saat idle | 01, 05 | Tidak ada |
| 09 | Baki Windows, pintasan dan catatan cepat | 03, 04 | desktop.json |
| 10 | Panduan koneksi dan uji AI lokal | 05, 08 | Memakai format koneksi lama |
| 11 | Rutinitas, target dan laporan tujuh hari | 03, 04 | Memakai v1 dan preferensi opsional |
| 12 | Gaya percakapan dan variasi reaksi | 02, 06, 07 | Preferensi opsional |

## PR 01 — Status Assistant yang dapat ditindaklanjuti

**Hasil.** Chat dan Workbench menggunakan status Worker yang sama. Membuka panel di tengah tugas mempertahankan slot, sesi dan izin. Simulasi browser memverifikasi klik ganda, fokus kartu, keputusan izin, pembatalan, pemulihan draf, dan scroll. Di WebView2 Windows, kembali dari Assistant ke Chat memulihkan fokus ke kolom pesan dan mempertahankan draf.

- [x] Buat `src/client/agent/worker-status.ts`. Normalisasi respons `core/src/agent/assistant.rs::status()` menjadi `approval | busy | idle | off | unknown`. Prioritaskan `pendingApprovals.length > 0`, lalu `busy`, lalu `running`. Status gagal dibaca menjadi `unknown`.
- [x] Gunakan satu pembaca di rail dan Chat. Gabungkan request bersamaan, gunakan interval rail yang sudah ada, segarkan segera setelah ask, approve, deny, cancel dan kembali fokus. Abaikan respons lama yang datang belakangan. Hindari menambah interval per komponen.
- [x] Di `brain.ts`, pertahankan pemeriksaan mode VTuber, toggle otak, periode tenang dan generation guard. Gunakan status Worker nyata untuk menahan komentar spontan selama busy atau approval. Bila status gagal, ikuti perilaku fail-open yang sudah diuji. Input eksplisit dan pengingat pengguna tetap berjalan.
- [x] Ubah chip menjadi tombol keyboard-accessible di `static/index.html`. Klik membuka Assistant lewat jalur ganti mode yang sama dengan rail, fokuskan izin tertunda atau laporan terkait. Pertahankan draf dan posisi scroll Chat. Jangan menyetujui atau mengulang tugas saat membuka panel.
- [x] Jika Worker sibuk, tampilkan **Lihat pekerjaan** dan biarkan teks permintaan baru bisa diedit. Jangan menampilkan seolah-olah tugas masuk antrean. Core tetap memutuskan konflik jika status berubah setelah pengecekan.
- [x] Tes di `test/worker-status.test.ts` dan `test/companion-concurrency.test.ts`. Simulasikan idle → busy → approval → selesai, respons terbalik, request gagal, pindah mode berulang, dan pengguna mengetik ketika pengecekan berlangsung.

**Lulus bila** satu klik mencapai permintaan izin yang benar, tugas tidak terkirim dua kali, komentar idle tertahan saat bekerja, dan draf masih ada saat kembali. Tidak ada perubahan database, izin tool, atau protokol streaming.

## PR 02 — Satu percakapan dari Chat sampai Pet

Alur yang digunakan untuk dua jendela dalam satu aplikasi desktop.

```text
Teks atau transkrip mic
  → parser agenda lokal → tampilkan hasil lokal dan berhenti jika cocok
  → sesi Companion → cek maksud pengguna bila diperlukan
    → percakapan → streaming → jawaban final → satu pemilik suara
    → pekerjaan → Assistant → status / izin → ringkasan kembali ke sesi
```

- [x] Parser bersama di `shell/agenda.ts` berjalan sebelum chat. Toggle otak dipertahankan. Perintah lokal tidak membatalkan chat.
- [x] Jendela utama mengoordinasikan kedua input. Pet mengirim hasil transkripsi melalui BroadcastChannel yang dibedakan dengan port shell. Preview mandiri browser masih bisa berjalan sendiri.
- [x] Core menjamin urutan, epoch dan kepemilikan permintaan lewat IPC. Snapshot, retry, Stop, clear, hasil lama, dan pemisahan suara diuji. Model yang merespons terlihat di pengaturan.
- [x] Hasil Worker masuk sebagai laporan ringkas. Kegagalan klasifikasi menawarkan draf di Assistant. Izin tetap diputuskan di Workbench.

## PR 03 — Agenda lokal

Skema aktual ada di [core/src/agenda.rs](../core/src/agenda.rs).
`agenda_item` menyimpan judul, jenis, waktu jatuh tempo, jadwal asal,
aturan pengulangan, jam lokal, status dan revisi. `agenda_completion`
menghubungkan ID operasi dengan entri, waktu selesai dan pembatalan.
`agenda_import` menyimpan ID asal serta waktu impor. Versi yang lebih
baru ditolak untuk mencegah penulisan format yang tidak dikenal.

- [x] Operasi desktop melalui IPC dan transaksi SQLite. Browser dev memakai adapter localStorage.
- [x] Impor per profil dari `lumimi.agenda.v1.*` mencocokkan ID, judul dan waktu. Data lama tetap ada sampai dibersihkan. ID impor mencegah penggandaan.
- [x] Konflik revisi, dua fokus bersamaan, impor gagal, disk tidak dapat ditulis, undo dan versi baru diuji di folder sementara.
- [x] JSON untuk memindahkan entri. Untuk pemulihan lengkap termasuk riwayat, salin database saat aplikasi ditutup. Lihat [pemulihan agenda](TROUBLESHOOTING.md).

## PR 04 — Tampilan harian

- [x] Daftar terlipat, fokus dengan sisa waktu, kelompok jatuh tempo, hari ini, mendatang, catatan dan selesai.
- [x] Sunting judul, tanggal, jam dan pengulangan. Konfirmasi waktu ambigu dan jam yang sudah lewat sebelum menyimpan.
- [x] Penjadwal desktop, tunda sepuluh menit, pindah ke besok, selesai dan urungkan. Pengulangan mengikuti kalender lokal. Ringkasan otomatis bisa dimatikan.
- [x] Uji bahasa ID dan EN, pergantian hari dan tahun, akhir pekan, pemuatan ulang dan dua halaman browser.
- [x] Simulasi browser memajukan jam melewati tenggat dan mengubah zona saat halaman aktif. Satu pengingat tampil. Tenggat absolut tetap sama.
- [ ] Uji siklus sleep fisik dan perubahan zona waktu pada tingkat OS. Saat aplikasi ditutup sepenuhnya, pengingat muncul setelah peluncuran berikutnya.

## PR 05 — AI lokal opsional dan kendali biaya

- [x] Agenda saja, satu server AI lokal atau koneksi yang dipilih. Core membatasi kandidat sebelum fallback. Server lokal harus memakai IP loopback. Proxy dan redirect diblokir untuk koneksi ini.
- [x] Uji koneksi eksplisit, waktu uji dan provider terakhir. Penjelasan untuk 401, 403, 402 dan 429. Tidak berganti provider setelah delta pertama.
- [x] Uji mock dan kebijakan routing untuk mode tanpa AI, pembatasan loopback, Stop dan retry.
- [ ] Ukur kapasitas konteks, streaming dan tool pada server serta model pilihan pengguna. Tidak ada bobot yang diunduh atau servis yang dipasang otomatis.

## PR 06 — Kendali memori

- [x] Cari, koreksi, hapus satu atau semua, dan jeda ekstraksi di **Yang Lumimi ingat** serta preferensi Chat dan Pet.
- [x] Pertahankan format dan ID lama. Tambahkan sumber dan waktu sunting, periksa konflik teks dan tolak hasil ekstraksi lama. Pisahkan memori Worker.

## PR 07 — Inisiatif yang tidak mengganggu

- [x] Gerbang bersama memeriksa mode, jam tenang, fokus, sapaan, suara dan Worker. Pengingat yang diminta tetap berjalan. Kategori aplikasi aktif di Windows hanya diperiksa dengan izin.
- [x] Diam satu jam dan pilihan sapaan tersedia. Gerakan tetap melalui pemetaan karakter yang sudah ada.
- [x] Dua rig di WebView2 dengan profil sementara, fokus Chat, pencabutan izin aktivitas dan perekaman WAV dari sumber sintetis. Transkrip simulasi di Pet mendapat jawaban yang memerlukan konteks dari Chat di server loopback tiruan.
- [ ] Uji perangkat mic dan akurasi pengenalan suara nyata, serta pergantian aplikasi selama pencabutan izin.

## PR 08 — Stabilitas dan performa

- [x] Pemeriksaan manual menampilkan versi core, status Worker, rute Chat di luar masa jeda serta RAM di desktop. Pemeriksaan ini tidak mengirim prompt.
- [x] Retry dan fallback sebelum delta pertama. Jeda sementara saat ada rute lain. Penyimpanan agenda bisa dicoba kembali setelah gagal dibuka.
- [x] Penghitung hanya berjalan jika ada fokus aktif dan jendela terlihat. Pet menghindari keputusan bertumpuk serta membatasi laju gambar ketika tidak ada interaksi.
- [x] Pet melepas mikrofon saat izin terlambat, perekam gagal atau input dibatalkan.

## PR 09 — Integrasi Windows

- [x] Startup per pengguna, baki, notifikasi jumlah pengingat dan pintasan bersifat opsional. Jendela utama tetap berjalan saat disembunyikan di baki.
- [x] Ctrl + Alt + L untuk Chat dan Ctrl + Alt + N untuk menulis catatan lokal tanpa menampilkan jendela utama. Penutupan penuh melalui menu atau bagian Integrasi Windows.
- [x] Registrasi dan pelepasan pintasan, ikon baki serta penyimpanan dari jendela catatan cepat lewat IPC pada profil uji.
- [ ] Verifikasi startup saat login dan tampilan notifikasi Windows dengan pengaturan akun pengguna.

## PR 10 — Menyiapkan AI lokal

- [x] Pilih Ollama atau llama.cpp, ubah alamat loopback, baca daftar model atau ketik nama sendiri. Saran ukuran memakai perkiraan dari RAM tersedia.
- [x] Probe menggunakan dua pesan sintetis. Tampilkan waktu respons, hasil deteksi streaming dan format tool. Jangan jalankan tool atau menyalin kunci provider lain. Simpan hasil yang berhasil dan pilih untuk Companion.

## PR 11 — Rutinitas personal

- [x] Preset pagi, malam dan kebiasaan memakai editor pengingat berulang. Hitung kemajuan dan hari yang memenuhi target dari penyelesaian tujuh tanggal lokal terakhir.
- [x] Saran pola penyelesaian harus diaktifkan. Pengguna meninjau dan menyimpan pengulangan. Data agenda tetap lokal.

## PR 12 — Kepribadian dan konteks

- [x] Pakai gaya yang sama di Chat dan Pet. Gunakan memori terkurasi lintas hari dan konteks sesi selama proses aktif.
- [x] Variasikan topik sapaan sesuai periode hari dan pilihan ekspresi serta klip yang tersedia. Tahan interupsi saat mengetik, saat aktivitas mengharuskan diam, dan saat izin atau status berubah selama menunggu respons.

## Pemeriksaan untuk setiap PR

1. Perbarui tes unit dan guard kontrak yang berubah. Gunakan jam palsu untuk timer, root sementara untuk Rust, serta provider mock untuk AI. Jangan menulis `data/config.json` pengguna.
2. Jalankan `bun run build`, `bunx tsc --noEmit`, `bun run test`, `cargo test --workspace`, lalu `git diff --check`. Jika `bunx` terhalang izin, gunakan TypeScript lokal yang versinya sesuai proyek.
3. Periksa alur terdampak di browser dengan API simulasi. Untuk IPC, fokus, mic, sinkronisasi Pet dan sleep, lakukan verifikasi tambahan di Tauri Windows. Catat apa saja yang belum teruji.
4. Perbarui dokumen aktif hanya untuk perilaku yang sudah dikirim. Catat langkah pemulihan dan hasil tes di handoff lokal. Jangan memasukkan data pengguna, model, atau hasil build ke Git.

## Batas verifikasi

Gunakan profil sementara dan koneksi mock. Jangan memakai saldo atau
mengubah konfigurasi pengguna untuk pengujian. Jangan menerbitkan klaim
kinerja model sampai ada hasil pengukuran di perangkat tujuan.
