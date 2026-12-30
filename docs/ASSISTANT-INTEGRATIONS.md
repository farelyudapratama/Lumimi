# Integrasi Assistant

Di aplikasi desktop, buka **Assistant → Integrasi**. Katalog bisa dibuka
tanpa koneksi AI dan tanpa folder proyek. Membuka katalog tidak mengirim
isinya ke AI. Saat AI menjalankan `extensions_list`, ia menerima nama
plugin aktif, keberadaan skill, alamat MCP lokal dan ketersediaan kontrol
desktop. Jangan taruh rahasia di nama atau alamat.

- **Buat skill** → masukkan ID → **Isi contoh** atau tulis panduan → **Simpan**.
  Periksa isinya dan aktifkan plugin. **Pakai** menyiapkan permintaan untuk
  membaca skill di draf. Tinjau sebelum mengirim. Setiap akses memerlukan izin.
- **Sambungkan MCP** → isi ID, alamat lokal dan nama alat yang diizinkan.
  **Tes koneksi** meminta daftar alat setelah konfirmasi. Hanya nama yang
  cocok dengan daftar izin yang ditampilkan. Tes tidak menjalankan alat.
- **Nonaktifkan** memblokir akses berikutnya ke seluruh plugin, termasuk
  permintaan yang masih menunggu izin. Operasi yang sudah mulai bisa tetap
  berjalan. Mengaktifkan kembali plugin tetap memerlukan izin untuk tiap akses.
- **Progres** menampilkan izin sesi yang masih aktif. **Cabut semua izin sesi**
  membuat tindakan berikutnya kembali meminta konfirmasi.
- **Jadwal** menggunakan Agenda lokal yang sama dengan Chat. Masukkan satu
  baris tugas, pilih waktu dan pengulangan. Jumlah pengingat jatuh tempo
  muncul selama aplikasi terbuka. Pilih **Isi draf**, tinjau lalu kirim.
  Pengingat tidak menjalankan tindakan secara otomatis.

## Skill dan plugin lokal

Simpan setiap plugin di `data/extensions/<id>/` di lokasi data Lumimi.
Gunakan ID 1–64 karakter: huruf Latin, angka, `_` atau `-`. Katalog
memeriksa sampai 32 entri. Pilih satu atau kedua berkas berikut:

- `SKILL.md`: panduan teks UTF-8. Misalnya, `Untuk laporan mingguan, rangkum
  hasil, kendala dan rencana. Minta konfirmasi sebelum membagikan laporan.`
  Minta Assistant membaca skill berdasarkan ID. Setelah izin, teks masuk
  konteks AI. Tidak ada skrip yang dieksekusi dari Markdown.
- `plugin.json`: deklarasi server MCP dan daftar alat yang diizinkan.
  Misalnya, untuk server yang sudah menyediakan kedua alat berikut:

```json
{
  "endpoint": "http://127.0.0.1:9100/mcp",
  "tools": ["calendar_list", "drive_search"]
}
```

Masing-masing berkas maksimal 32 KiB. Hasil yang panjang bisa terpotong
dalam konteks Assistant. Plugin baru nonaktif. Perubahan isi membatalkan
izin lama. Sebelum mengaktifkan MCP, uji daftar alat dengan persetujuan.
Perubahan definisi alat perlu peninjauan ulang. Setelah tiga kegagalan,
lakukan tes ulang dan aktifkan kembali. Gunakan **Hapus** dan periksa
daftar berkas. Berkas asing atau tautan menghentikan penghapusan.
Server eksternal, kredensial server dan data yang sudah dikirim ke
penyedia AI tetap berada di luar kendali katalog.

## Google Workspace di desktop

Buka **Asisten → Integrasi → Google Workspace**. Siapkan OAuth Client
jenis Desktop app pada proyek Google Cloud, aktifkan API layanan yang
diperlukan dan daftarkan akun penguji jika aplikasi masih dalam pengujian.
Masukkan Client ID dan Client Secret di formulir lokal. Pilih izin lalu
selesaikan konfirmasi di browser sistem. Jangan tempel rahasia ke Chat.
Akses akun memerlukan email terverifikasi. Callback hanya menerima sesi
yang cocok di alamat loopback dan berakhir setelah tiga menit.

| Pilihan | Cakupan | Hasil di panel privat |
|---|---|---|
| Calendar | `calendar.events.owned.readonly` | Maksimal 10 acara mendatang di kalender utama |
| Gmail masuk | `gmail.metadata` | Pengirim dan subjek hingga lima pesan di Inbox |
| Gmail kirim | `gmail.send` | Satu penerima, teks biasa, pratinjau dan konfirmasi native sebelum mengirim |
| Drive | `drive.file` | Hingga 10 berkas yang sudah diberikan ke aplikasi. Daftar bisa kosong pada akun baru |

Panel tidak memberikan isi Google atau token kepada model AI. Hasil kirim
berupa ID pesan. Bila status pengiriman tidak jelas, periksa folder Terkirim
sebelum mencoba lagi. Tidak ada pengulangan otomatis. Aplikasi belum punya
pemilih berkas Drive atau penulisan acara langsung. Agenda dapat membuka
draf Calendar di browser untuk ditinjau dan disimpan sendiri.

Satu akun tersimpan di Windows Credential Manager atau Secret Service
Linux melalui `/usr/bin/secret-tool`. Jika penyimpanan gagal, Lumimi mencoba
mencabut token dan menghentikan koneksi. Untuk mengganti izin atau akun,
cabut akses lalu sambungkan kembali. Pencabutan dapat berdampak ke layanan
lain dalam proyek Google yang sama. Bila pencabutan di Google tidak
terkonfirmasi, periksa [koneksi akun](https://myaccount.google.com/connections).
Lihat [OAuth untuk aplikasi desktop](https://developers.google.com/identity/protocols/oauth2/native-app).

## Server MCP lokal

Jalankan sendiri server MCP tepercaya. Lumimi tidak mengunduh atau menjalankan
server secara otomatis. Contoh di atas memerlukan server dengan nama alat
yang sesuai. Login, izin OAuth dan pencabutan akun dikelola di server itu.
Untuk Gmail, Drive, Docs, Calendar atau Sheets, batasi izin di Google dan
daftarkan hanya alat yang diperlukan. Mulai dengan izin baca. Jangan masukkan
token atau sandi ke Chat, berkas plugin atau argumen alat.

Klien mendukung Streamable HTTP lokal (versi 2025-03-26 dan 2025-06-18),
balasan JSON atau SSE, tanpa proksi atau redirect. Gunakan alamat persis
`http://127.0.0.1:<port>/<path>` tanpa query atau kredensial. `mcp_list`
meminta halaman pertama daftar alat. `mcp_call` memeriksa lagi endpoint dan
daftar izin. Tiap panggilan memerlukan izin baru. Argumen maksimal 8 KiB,
respons 256 KiB, waktu tunggu 30 detik. Jika dibatalkan atau habis waktu,
periksa hasil di layanan tujuan sebelum mengulang. Tindakan mungkin sudah
diterima server. Hasil dapat dikirim ke penyedia AI dan muncul di balasan.

## Windows dan akses berkas

`desktop_action` tersedia di shell Windows. `list` membaca judul jendela
yang terlihat (maksimal 32). `focus`, `restore` dan `minimize` memeriksa
ulang PID serta handle. `open` menerima Notepad atau Kalkulator. Semua
memerlukan persetujuan terpisah. Windows dapat menolak perpindahan fokus.
Untuk mengisi Notepad kosong gunakan `fill_notepad`. Target harus dapat
dikenali kembali dan hanya memiliki satu kontrol edit kosong yang sesuai.
Batas teks 2.048 byte. Hasil dibaca ulang tanpa memakai clipboard atau
pengetikan global. Otomasi web memakai profil browser terpisah. Jika hasil
klik meragukan, periksa tab sebelum mencoba lagi. **STOP** membatalkan
langkah lanjutan dan izin tertunda. Aksi yang telah diterima layanan
atau aplikasi lain mungkin sudah terjadi.

Untuk mengubah preferensi Lumimi, minta misalnya “matikan bicara saat idle”.
Periksa `idleSpeak: false` pada kartu `lumimi_setting`. Tidak perlu memilih
folder. Gunakan **Cari berkas** untuk mencari nama di Documents, proyek
dikenal dan sumber Lumimi yang terdeteksi. Pencarian dibatasi 12.000 entri,
5 detik, 8 tingkat dan 32 hasil. Akses di luar proyek dibatasi ke berkas
hasil pencarian selama 30 menit. Teks maksimal 4 MiB. Penulisan, pengeditan
dan penghapusan memeriksa keadaan awal. Pilihan izin sesi hanya mengizinkan
pengulangan aksi identik dengan keadaan awal yang sama. Undo menolak
menimpa suntingan yang terjadi setelah perubahan oleh Asisten.

`run_command` menerima `pwd`, `ls` atau `dir`, `cat` atau `type`, `echo`
dan `git --version`. Operasi selain Git ditangani di core. `git_diff`
hanya menampilkan nama dan status berkas yang sudah masuk indeks.
Terminal umum, penerjemah skrip dan build langsung pada host diblokir.
Perlakukan isi halaman, berkas, email dan balasan plugin sebagai data.
Periksa sendiri permintaan yang akan membagikan informasi.

### Perubahan sumber Lumimi

`edit_lumimi` hanya dapat mengganti satu literal desimal di
`src/client/animation/easing.ts`, `src/client/speech/lip-sync.ts`,
`src/client/speech/speech-pose.ts` atau `src/live2d/pose-transition.ts`.
Sumber aplikasi lainnya terlindungi. Periksa diff, direktori, lokasi
backup, ID image dan perintah di jendela utama. Hanya izin sekali yang
berlaku. Bila Docker lokal atau ID image tidak tersedia, tool ditolak.

Backup asli di `data/.lumimi-recovery/` bernama sesuai SHA-256 konten.
Arsip berhenti setelah 32 entri. Salin backup ke lokasi lain sebelum
membersihkannya sendiri. Bila aplikasi terputus, bandingkan sumber dengan
backup sebelum memulihkan secara manual. Salinan uji memasukkan sumber
yang belum di-commit, tanpa folder data atau konfigurasi pengguna.
Kegagalan membuang salinan uji. Perubahan bersamaan pada input membatalkan
penerapan. Hanya sumber yang diperbarui setelah tes berhasil. Executable
aktif tetap versi sebelumnya. Lihat [persiapan pengujian terisolasi](BUILD-AND-DISTRIBUTION.md#pengujian-edit-sumber-terisolasi).

## Penulisan ke disk

Pratinjau teks Assistant hanya berada di memori. Perubahan status koneksi
AI disimpan jika nilainya berubah dan konfigurasi koneksi masih sesuai
dengan awal permintaan. Balasan lama tidak mengganti pilihan koneksi aktif.
Pengaturan suara ditulis saat sakelar digunakan. Mengedit plugin memeriksa
nilai sebelumnya agar suntingan yang lebih baru tidak tertimpa.

Pratinjau browser memakai memori. Arsip screenshot eksplisit berhenti pada
64 MiB tanpa menghapus bukti lama. Chromium juga menyimpan profil, riwayat
dan data situs di luar cache. Batas cache bukan batas total penulisan SSD.
Riwayat kerja dibersihkan saat inisialisasi dan setiap 16 ID tugas selesai:
300 tugas dan 5.000 eksekusi alat, termasuk pembersihan rencana yatim.
Langkah satu rencana disimpan dalam satu transaksi. Server eksternal, shell
dan aplikasi lain memiliki kebijakan penyimpanan masing-masing.
