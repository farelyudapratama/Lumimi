# Laya lokal

Lumimi bisa memilih perilaku saat idle dan memoderasi komentar tanpa kunci
Jev. Laya memilih jawaban dari daftar yang disediakan Lumimi. Balasan
percakapan tetap membutuhkan koneksi chat.

## Mesin keputusan lintas fitur (desktop)

Di Pengaturan → Percakapan, buka **System One · mesin keputusan**. Pilih
mesin lalu simpan. Pilihan bawaan **Ikuti peran koneksi** mempertahankan
konfigurasi lama. Pilihan global menggantikan peran keputusan, termasuk bila
ada beberapa koneksi aktif.

- **Laya**: memakai model lokal yang diunduh di panel Laya. Tidak perlu
  membuat koneksi tambahan. Saat disimpan, Lumimi memeriksa berkas, memuat
  model dan menjalankan satu uji lokal di latar belakang. Panel menampilkan
  **Laya siap** setelah uji berhasil. Setelah aplikasi dimulai ulang, model
  dimuat saat pertama dibutuhkan. Selama pemuatan, keputusan lokal yang
  melewati tenggat kembali ke aturan.
- **Jev**: pilih koneksi SystemOne aktif dengan URL `https://api.typesafe.ai`
  dan kunci API. Konfirmasi pengiriman teks sebelum menyimpan. Panggilan
  otomatis dapat dikenai biaya. Mode AI lokal dan agenda memblokir Jev.
- **Laya → Jev**: bila Laya tidak tersedia atau melewati tenggat, Jev
  boleh menerima data teks setelah persetujuan disimpan. Untuk memastikan
  keputusan selalu lokal, pilih **Laya**.
- **Aturan saja**: matikan model keputusan lintas fitur. Pengaturan model
  pembuat balasan, suara dan Assistant tetap terpisah.

Chat dan Pet memakai keputusan untuk nada jawaban, menawarkan draf tugas
Assistant dan menentukan apakah perlu menyapa. Pengguna tetap memutuskan
pengiriman tugas dan persetujuan alat. Laya juga dapat mengurutkan memori
yang sudah ditemukan dan memeriksa pengulangan sapaan ketika variasi aktif.
Kedua pemeriksaan itu tidak dialihkan ke Jev. Memori yang disertakan dalam
prompt chat tetap mengikuti pengaturan chat. Jam tenang, fokus dan batas
frekuensi tetap berlaku. Di VTuber, aktifkan pemilihan komentar atau filter
sesuai kebutuhan. Pemilihan menilai hingga empat kandidat setelah blocklist.

### Gambar Jev (eksperimental)

Hanya tersedia saat **Jev** dipilih langsung. Pilih PNG, WebP atau JPEG
hingga 12 MB, periksa pratinjau, lalu ajukan pertanyaan ya/tidak. Konfirmasi
setiap pengiriman. Lumimi mengirim JPEG yang dibuat ulang (sisi terpanjang
maksimal 1280 piksel) dan pertanyaan ke API resmi. Hasil berupa probabilitas
“ya”. Tidak ada tangkapan layar atau akses webcam dalam alur ini.
[Dokumentasi gambar Jev](https://docs.typesafe.ai/images) menyebut format dan
akurasi masih dapat berubah.

## Pengaturan berdasarkan peran (bawaan)

1. Di **Pengaturan → Percakapan → Laya multilingual**, pilih **Unduh**.
   Unduhan model sekitar 682 MB. Bila diperlukan, Lumimi juga mengambil
   ONNX Runtime yang sama dengan SuperTonic.
2. Tambahkan koneksi AI dengan penyedia **Laya multilingual**. Pilih peran
   perilaku (`behavior`), moderasi (`moderation`), atau keduanya. Simpan dan
   gunakan tombol uji koneksi untuk memuat model dan menguji inferensi.
3. Untuk moderasi, aktifkan filter komentar dan opsi mesin keputusan.
   Blocklist tetap diperiksa lebih dulu. Jika ada beberapa koneksi SystemOne
   aktif dengan peran yang sama, koneksi eksplisit pertama yang cocok menang.
   Nonaktifkan koneksi Jev untuk peran itu bila ingin memastikan Laya yang dipakai.

Mengunduh model saja tidak mengubah peran koneksi. Untuk berhenti, matikan
koneksi Laya. Tombol **Hapus** menghapus berkas model Laya, tanpa menghapus
ONNX Runtime bersama. Memuat graf untuk pertama kali memerlukan waktu dan
RAM tambahan. Bila mesin gagal atau melewati batas waktu, perilaku idle
kembali ke siklus lokal dan filter tetap menjalankan blocklist. Keputusan
model dapat keliru; pertahankan blocklist untuk larangan yang pasti.

## Sumber dan batasan

- Checkpoint [convaiinnovations/laya-multilingual](https://huggingface.co/convaiinnovations/laya-multilingual),
  lisensi Apache-2.0. Model ini mendukung bahasa Indonesia.
- [Ekspor ONNX Community FP16](https://huggingface.co/onnx-community/laya-multilingual-ONNX/tree/46b77bbf5642fec5f14e540570228a8cbe8ab81f),
  revisi dan SHA-256 dikunci di `core/src/media/laya.rs`. Berkas berada di
  `engines/models/laya-multilingual/` di akar data aplikasi.
- `local://laya` merupakan penanda konfigurasi internal. Inferensi teks
  terjadi dalam proses Rust di CPU. Tidak memerlukan Python atau server
  tambahan. Pilihan SystemOne dengan URL HTTP tetap tersedia untuk server
  milik pengguna atau Jev.
- Data yang dikirim ke koneksi chat untuk menyusun balasan mengikuti
  pengaturan koneksi chat. Memilih moderasi lokal tidak mengubah tujuan
  pengiriman balasan.
