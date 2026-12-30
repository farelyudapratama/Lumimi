# Lumimi: pengalaman pertama dan arah pengembangan

17 Desember 2026 · Baseline 0.1.3 (`6e81c60`) · Audit interaksi dan rencana produk

> Catatan audit pada baseline tersebut. Untuk alur pengguna dan status
> platform saat ini, lihat [README](../../README-ID.md) dan [Mode](../MODES.md).

**Keputusan: rombak alur awal, navigasi, dan pengaturan secara bertahap.**
Prioritas Lumimi adalah teman desktop yang bisa diajak ngobrol dan membantu
hal kecil sehari-hari. Pengguna baru perlu bisa mencatat sesuatu sekarang,
menghubungkan AI saat ingin mengobrol, lalu menampilkan karakter pilihannya.
Ketiganya bisa dimulai dalam urutan yang berbeda.

Untuk rilis berikutnya, ukuran suksesnya sederhana: orang yang baru memasang
Lumimi bisa menjelaskan apa yang sudah bisa dipakai dan menyelesaikan satu
tindakan tanpa membuka README. Ini mengubah urutan usulan di
[riset proyek sejenis](RESEARCH-PROYEK-SEJENIS-2026-12.md#8-usulan-urutan-rilis).
Kartu karakter bisa menunggu sampai pengguna paham bedanya karakter dan AI.

## Hasil perombakan pertama (pratinjau lokal)

![Layar awal baru dalam bahasa Indonesia](ux-2026-12/baru-awal.png)

Pada profil kosong, pengguna bisa mencoba catatan, menghubungkan AI, atau
mengimpor karakter. Jika belum ada rute Chat, pesan biasa membuka pengaturan
dan draf tetap di kolom ketik. Uji koneksi memakai pesan contoh. Pengguna
memilih sendiri kapan mengirim draf atau mencoba kembali pesan yang gagal.

Uji interaksi di Chrome dengan core Rust lokal mencakup draf, fokus keyboard,
Agenda, penolakan HTTP 401, perbaikan koneksi dan satu kali pengiriman ulang
ke provider simulasi. Pada 700 × 520, kolom ketik dan Kirim tetap bisa
diklik meski Agenda dan galat tampil bersamaan. Lebar panel Chat sekarang
372 piksel pada lebar jendela 1024 maupun 1025. Lihat
[Chat dalam bahasa Inggris pada 700 × 520](ux-2026-12/baru-chat-700.png).

Jendela [aplikasi Windows hasil build](ux-2026-12/baru-windows.png) juga
berhasil menampilkan layar awal di profil sementara.

## Hasil perombakan kedua (pratinjau lokal)

Pengguna bisa membuka [Karakter](ux-2026-12/baru-karakter.png) dan
[Suara](ux-2026-12/baru-suara.png) langsung dari panggung. Menyimpan nama
dan kepribadian tidak mengubah draf suara. Mesin suara bisa diuji dan disimpan
sebelum ada karakter. Di Chat, Shift + Enter membuat baris baru, tombol
Salin bisa diakses lewat keyboard dan balasan yang sedang ditulis tidak
memaksa pembaca kembali ke pesan terakhir.

Uji dengan data sementara pada 17 Desember 2026:

- **Windows, WebView2:** lewat Windows UI Automation, simpan catatan dari
  contoh tanpa AI dan buka Suara. Dengan karakter terpasang, ubah nama,
  simpan, lalu periksa nama baru di judul gaya suara.
- **Chrome, core Rust lokal:** impor folder bertingkat dan ZIP bernama
  Unicode dengan dua rig berbeda. Ganti karakter, muat ulang, hapus karakter
  aktif lalu karakter terakhir. Catatan Agenda tetap bisa dibuat. Uji terpisah
  memastikan pratinjau gambar latar 3.075.868 byte, pengaturan redup dan
  pemulihan dari disk setelah cache browser dibersihkan.
- **Suara:** SuperTonic lokal menghasilkan WAV sekitar 3,51 detik. Chrome
  melaporkan pemutaran mulai dan selesai. Audio rusak memunculkan galat dan
  melepaskan kontrol suara. Uji layanan simulasi di loopback memastikan
  kunci lama tidak dikirim ke alamat pengganti. Uji suara sistem memakai
  simulasi Web Speech untuk memeriksa pembatalan.

Uji peserta, pemeriksaan kualitas suara lewat speaker dan pengujian dengan
mikrofon fisik masih diperlukan.

## Hasil perombakan ketiga (pratinjau lokal, 18 Desember 2026)

![Panel mikrofon di Chat pada 700 × 520](ux-2026-12/baru-mikrofon.png)

Chat dan Pet menampilkan tujuan rekaman sebelum meminta akses mikrofon.
Pengguna bisa memilih input, menguji tingkat suara, menghentikan rekaman
atau membatalkan transkripsi. Chat mengutamakan peninjauan teks. Pet
menamai tindakan langsung **Rekam dan kirim**. Karakter pilihan di panggung
ikut tampil di Pet, termasuk setelah pengguna menggantinya.

Pengujian memakai profil sementara:

- Di Chrome, mikrofon simulasi menghasilkan sampel lewat AudioWorklet.
  Uji mencakup izin ditolak, izin baru diberikan setelah pembatalan,
  perpindahan mode, hasil terlambat, dua jendela yang mencoba merekam,
  draf yang sudah terisi, dan pengiriman otomatis ke Agenda. Untuk skenario
  tersebut, layanan transkripsi memberi jawaban simulasi. Pergantian antara
  dua rig saat merekam membatalkan masukan dan memuat ulang Pet.
- Whisper di browser memproses sampel sintetis dari Windows. Pilihan bahasa
  Indonesia salah mengenali ucapan bahasa Inggris. Setelah memilih Inggris,
  transkrip cocok dengan sampel: “Hello, this is a test of the microphone.
  How are you today?” Permintaan keluar yang teramati hanya GET untuk
  dependensi dan model. Satu sampel ini belum mengukur akurasi percakapan.
- Uji penyedia lewat server tiruan lokal memeriksa WAV dan membuktikan core
  menolak perubahan alamat saat merekam (HTTP 409). Simulasi Web Speech
  memeriksa interupsi dan penahanan ucapan berikutnya saat merekam.
- Di WebView2, Windows UI Automation membuka panel Mic dan jendela Pet,
  memilih Sapa dan Bicara, membatalkan uji saat menunggu izin, mengaktifkan
  klik tembus dari Pet dan mematikannya lewat panel utama. Status core
  mengonfirmasi Pet tetap terbuka saat kembali ke Chat dan tertutup setelah
  memilih Tutup Pet. Uji ini belum memeriksa klik ke aplikasi di belakang
  overlay, izin mikrofon yang disetujui, atau rekaman fisik.

## Yang terlihat saat mencoba 0.1.3 sebelum perombakan

![Lumimi 0.1.3 tanpa karakter dan koneksi. Panel tengah mengarahkan ke Chat, tetapi kedua tombolnya untuk impor.](ux-2026-12/awal.png)

Pada 1280 × 800, panggung dan percakapan punya batas yang jelas. Aksen
jingga memudahkan pencarian tombol Kirim. Warna cokelat hangat, panggung
besar saat ada karakter, pintasan agenda, dan kemampuan mengubah lebar panel
layak dipertahankan. Masalahnya muncul saat isi kedua panel memberi arahan
berbeda.

### 1. Pengguna diajak ngobrol sebelum AI siap (P0)

Judul di tengah berbunyi “Mulai dari Chat”. Tombol di bawahnya hanya
menawarkan folder atau ZIP. Di kanan, Lumimi menyapa, titik hijau menyala,
dan “Halo~” bisa ditekan. [Setelah ditekan](ux-2026-12/halo.png), barulah
muncul pemberitahuan bahwa belum ada koneksi AI. Label “Tanpa model” masih
ada [setelah AI simulasi membalas](ux-2026-12/balasan-simulasi.png).
Label ini merujuk ke karakter Live2D, tetapi orang yang baru mengisi kolom
“Model” di koneksi AI punya alasan untuk mengira pengaturannya gagal.

Keputusan: pisahkan **karakter** dan **AI percakapan** di seluruh produk.
Tampilkan status AI dekat tempat mengetik. Taruh status karakter di panggung.
Pakai logo Lumimi yang sudah ada sebagai pengganti avatar `?` saat kosong.
Hilangkan petunjuk zoom sampai ada objek yang bisa digerakkan.

### 2. Kolom pesan bisa keluar layar (P0)

[Ukuran minimum jendela Windows](../../agent-shell/src/main.rs#L390) adalah
700 × 520. Pada ukuran itu, sisi kanan panel Chat mencapai x=724. Di profil
kosong, tekan “Halo~”, kirim “Catat beli kopi”, lalu buka Agenda. Catatan
berhasil tersimpan, tetapi pemberitahuan gagal untuk pesan sebelumnya tetap
ada. Baris masukan berada di y=562 sampai 610, seluruhnya di bawah layar.

![Agenda dan kegagalan AI tampil bersamaan pada 700 × 520. Kolom pesan dan Kirim tidak terlihat.](ux-2026-12/agenda-700.png)

Ada masalah kedua: saat lebar berkurang satu piksel dari
[1025](ux-2026-12/lebar-1025.png) ke [1024](ux-2026-12/lebar-1024.png),
lebar panggung berubah dari 543 ke 232 piksel. Panel Chat justru melebar
dari 372 ke 700 piksel. Periksa [aturan lebar dan tinggi minimum](../../static/css/app.css#L3678).

Keputusan: pertahankan kolom ketik dan Kirim di area yang selalu terlihat.
Riwayat percakapan bergulir sendiri. Pada jendela pendek, Agenda membuka
tampilan tersendiri dengan tombol kembali yang mengembalikan draf dan fokus.
Saat dua kolom tidak muat, tampilkan Chat dengan akses ke Karakter. Sediakan
cara kembali ke Chat tanpa kehilangan percakapan. Hindari perubahan lebar
mendadak selama kedua kolom masih muat.

### 3. Terlalu banyak keputusan sebelum balasan pertama (P1)

Di profil kosong, jalur yang berhasil adalah **Halo~ → Koneksi AI → + Tambah
→ isi formulir → Simpan → tutup pengaturan → Coba lagi**. Percobaan ulang
dengan provider simulasi menghasilkan satu balasan tanpa menggandakan pesan.
Ini perilaku yang perlu dipertahankan.

Pada 1280 × 800, isi tab AI setinggi 1.929 piksel di area gulir 644 piksel.
Di sana ada pilihan Chat dan Pet, data agenda, memori, koneksi, moderasi
penonton, dan inisiatif. [Formulir koneksi](ux-2026-12/form-koneksi.png)
langsung menampilkan delapan pilihan peran. Pengguna yang hanya ingin mencoba
Chat perlu memahami beberapa istilah yang berkaitan dengan siaran dan animasi.

Keputusan: untuk koneksi pertama, buka pilihan **AI lokal** atau **Layanan
API** langsung dari Chat. Jelaskan bahwa pilihan lokal membutuhkan server
yang sudah berjalan. Untuk API kompatibel OpenAI, minta alamat layanan,
nama model AI dan kunci bila diperlukan. Isi nama tampilan otomatis dan
izinkan pengguna menyuntingnya. Tampilkan tujuan pengiriman pesan sebelum
uji koneksi. Gunakan pesan uji sintetis hanya setelah pengguna memilih uji.
Setelah berhasil, kembalikan pengguna ke draf atau tawarkan **Kirim ulang
“Halo~”**. Jangan mengirim ulang sendiri.

Peran, prioritas koneksi, dan parameter generasi tetap tersedia di Lanjutan.
Jangan menjanjikan “hanya untuk Chat” dengan mencentang satu peran:
[aturan fallback](../ARCHITECTURE-TAURI-RUST.md#4-api-management-dan-model-ai)
masih bisa memilih koneksi aktif untuk kebutuhan lain. Jelaskan cakupan yang
sebenarnya. Jev/Laya memerlukan koneksi khusus untuk keputusan perilaku,
sesuai [pemeriksaan role](../../core/src/behavior.rs#L320). Pengguna baru
tidak perlu memasangnya untuk mengobrol.

### 4. Fungsi tombol dan hasil tindakan sulit ditebak (P1)

- Empat mode di kiri punya nama saat diarahkan dengan mouse, tetapi hanya
  ikon yang terlihat. Tampilkan nama **Chat**, **Pet**, **Asisten** dan
  **Siaran** saat ruang cukup. Saat sempit, sediakan menu berlabel dan
  tampilkan nama mode aktif. Ikon folder untuk riwayat kerja paling relevan
  di Asisten.
- “Biar dia mikir sendiri” terdengar seperti izin untuk menyapa saat idle.
  [Saat dimatikan](../../static/js/app.js#L3733), teks biasa justru diteruskan
  ke pembacaan suara, sedangkan perintah agenda tetap diproses lokal.
  Tampilkan pilihan **Minta jawaban AI** atau **Bacakan teks saya** di dekat
  kolom pesan. Atur sapaan spontan secara terpisah.
- “Catat” dan “Ingatkan” menyiapkan draf. “Halo~” dan “Fokus 25 menit”
  langsung menjalankan tindakan. Gunakan **Mulai fokus 25 menit** untuk
  tindakan langsung. Tampilkan **Catat…** atau **Ingatkan…** saat pengguna
  masih harus melengkapi isi. Ganti “Clear” dengan **Bersihkan chat** dan
  jelaskan bahwa agenda serta memori tersimpan tetap ada.
- Lewat tombol **Koneksi AI** pada pesan gagal, fokus tetap di tombol
  pembuka. Tab berikutnya memilih **Coba lagi** di balik panel. Arahkan
  fokus ke tujuan di panel, kembalikan saat ditutup. Bila panel menutupi
  interaksi lain, pakai perilaku dialog modal seperti
  [editor koneksi](../../src/client/shell/llm-connection-editor.ts#L120).

### 5. Pet, Asisten dan Siaran mewarisi petunjuk Chat (P1)

Saat karakter belum dipasang, “Mulai dari Chat” tetap muncul setelah
berpindah mode. Di [Asisten](ux-2026-12/asisten.png) panel ini bahkan
terpotong. Panel Pet menjelaskan Tauri, WebView2 dan fallback browser
sebelum pengguna berhasil membuka karakter.

| Tujuan | Isi pertama yang diperlukan | Detail yang bisa menunggu |
|---|---|---|
| Pet | Pilih karakter, buka di desktop, cara mengembalikan kontrol saat klik tembus | Teknologi jendela, status teknis |
| Asisten | Folder aktif, contoh tugas baca file, di mana meninjau izin dan hasil | Log, daftar alat, panel animasi kosong |
| Siaran | Pilih sumber chat, periksa koneksi, panduan pratinjau OBS sebelum mulai | Daftar blokir, moderasi tambahan, konfigurasi overlay |
| Karakter | Pilih folder atau ZIP, cek hasil impor, lihat karakter | Inspeksi rig, Sheet, Motion Studio |
| Suara | Dengarkan contoh, pilih input, tunjukkan lokasi pemrosesan mikrofon | Nama engine, versi build, lokasi cache |

## Alur yang dipilih untuk rilis berikutnya

Chat tetap menjadi tempat pertama pengguna mendarat. Tidak perlu tur wajib
atau halaman beranda baru. Gunakan ruang kosong sesuai kemampuan yang
tersedia. Saat membuka kembali aplikasi yang sudah dikonfigurasi, langsung
masuk ke percakapan biasa.

| Kondisi | Isi utama | Tindakan pertama |
|---|---|---|
| Belum ada karakter atau AI | “Kamu bisa mencatat dan memasang pengingat sekarang. Untuk ngobrol, hubungkan AI.” | **Hubungkan AI**. Di sampingnya tersedia **Coba catat…** dan **Impor karakter**. |
| AI siap, tanpa karakter | Percakapan teks dengan identitas Lumimi. Panggung kosong bisa diringkas. | **Kirim pesan**. Impor karakter tetap opsional. |
| Karakter ada, tanpa AI | Karakter tampil. Jelaskan bahwa AI belum terhubung. | **Hubungkan AI**. Agenda tetap bisa digunakan. |
| Keduanya siap | Karakter, percakapan dan Agenda hari ini yang bisa dilipat | **Kirim pesan**. Tawarkan suara saat pengguna memilih mikrofon atau pemutaran. |
| Pengguna memilih Agenda saja | “Agenda lokal aktif.” Tampilkan contoh catatan dan pengingat. | **Catat…**. Hormati pilihan pengguna meski koneksi AI tersedia. |
| Koneksi belum diuji, ditolak, atau terputus | Bedakan “Belum diuji”, “Periksa kunci atau izin model”, dan gangguan sementara. Kaitkan kegagalan dengan pesan asal. | **Uji koneksi**, **Perbaiki koneksi** atau **Coba lagi**, sesuai penyebab. |

Jangan menandai AI siap hanya karena ada koneksi yang diaktifkan. Saat
menunggu status, pertahankan draf dan akses agenda. Jika pengguna mengetik
pesan biasa sebelum AI tersambung, tawarkan penyambungan tanpa menghapus
teks. Perintah lokal harus tetap didahulukan.

### Susunan pengaturan

1. **Percakapan**: koneksi, gaya balasan dan sapaan spontan.
2. **Karakter**: impor, pilih karakter, identitas dan tampilan. Tautkan ke
   Studio untuk pengaturan gerak dan Sheet.
3. **Suara dan mikrofon**: dengarkan contoh, uji input, pilihan lokal atau cloud.
4. **Memori dan privasi**: apa yang diingat, koreksi, jeda, izin kamera dan aktivitas.
5. **Aplikasi**: bahasa, pintasan, baki Windows dan diagnostik.

Data dan rutinitas dibuka dari Agenda. Moderasi penonton dibuka dari Siaran.
Untuk pengguna lama, pertahankan pintasan, konfigurasi, pilihan koneksi dan
akses langsung ke Studio. Satu tindakan boleh punya beberapa pintu masuk
yang menuju editor yang sama.

## Urutan pengerjaan

| Tahap | Hasil yang bisa dicoba | Syarat lanjut |
|---|---|---|
| 0.1.4: perbaikan mendesak | Input tetap terlihat, galat melekat ke pesan asal, fokus panel benar, status AI dan karakter terpisah | Ulangi kasus 700 × 520 dan 1024/1025. Draf utuh setelah Escape, agenda lokal tetap berhasil, retry mengirim satu kali. |
| 0.2: pengalaman pertama | Chat adaptif, koneksi pertama ringkas, navigasi berlabel, pengaturan sesuai tugas, panduan per mode | Uji pemula di bawah lulus. Periksa instalasi baru dan pemutakhiran di WebView2, bahasa ID dan EN. |
| 0.3: karakter dan suara | Diagnostik impor, pratinjau suara, jalur mikrofon yang jelas di Chat dan Pet, interupsi suara bertahap | Uji rig berbeda, perangkat audio nyata, pembatalan dan satu pemilik suara saat pindah mode. |
| 0.4: ingatan dan inisiatif | Asal memori yang bisa diperiksa, saran komitmen ke Agenda, penjelasan mengapa Lumimi menyapa dan kontrol untuk menguranginya | Koreksi dan penghapusan dihormati, fokus dan jam tenang menahan sapaan, pengingat eksplisit tetap tampil. |
| Sesudahnya | Uji minat impor persona V2 dan berbagi pengaturan karakter | Dahulukan bila pengguna bisa memasang karakter tetapi masih kesulitan membuat kepribadian. Tunda pasar plugin, sinkronisasi dan kontrol desktop penuh. |

Nomor versi di atas adalah usulan urutan, bukan tanggal rilis. Tahap awal
bisa dikerjakan di antarmuka dengan memakai ulang sesi, agenda, pengaturan
koneksi, dan alur izin saat ini. Pertahankan satu pemilik suara, privasi
kamera lokal dan pemisahan identitas karakter dari konfigurasi AI.

## Uji pemula sebelum menyatakan desain baru berhasil

Rekrut lima orang yang belum pernah memakai Lumimi, termasuk pengguna tanpa
pengalaman API atau Live2D. Gunakan profil kosong, koneksi uji terkendali
dan satu ZIP yang boleh dipakai. Uji satu orang tanpa mouse. Minta mereka
menjelaskan apa yang mereka pikir akan terjadi sebelum menekan tombol.
Jangan memberi tahu nama menu yang harus dipilih.

| Tugas | Bukti berhasil |
|---|---|
| “Apa yang bisa kamu lakukan sekarang? Apa yang perlu disiapkan agar bisa ngobrol?” | Membedakan Agenda, AI dan karakter, tanpa mengira ZIP adalah model bahasa. |
| “Simpan rencana beli kopi dan tunjukkan di mana kamu menemukannya lagi.” | Catatan muncul sekali dan ditemukan kembali dalam 60 detik tanpa API. |
| “Pakai detail layanan uji ini untuk mendapat jawaban pertama. Kamu belum punya karakter.” | Bisa mengobrol dalam tiga menit tanpa mengatur peran tambahan. |
| “Kunci uji ditolak. Perbaiki lalu lanjutkan pesan tadi.” | Tidak mengetik ulang, pesan terkirim sekali, catatan aman. |
| “Tampilkan karakter ini di desktop, lalu kembali ke percakapan.” | Bisa membuka Pet dan menemukan Chat kembali tanpa kehilangan konteks. |
| “Hentikan sapaan spontan saat kamu fokus, tapi tetap terima pengingat.” | Bisa membedakan sapaan, balasan AI dan pengingat. |

Target awal: minimal empat dari lima peserta menyelesaikan **setiap tugas**
tanpa petunjuk fasilitator. Catat klik pertama, waktu, salah tujuan, dan kata
yang tidak dimengerti per tugas. Kehilangan draf, pengiriman ganda, atau
kontrol utama yang tak terjangkau harus diperbaiki meski target tercapai.
Lima orang cukup untuk putaran pencarian masalah ini, bukan untuk
memperkirakan persentase keberhasilan seluruh pengguna.

## Metode, batas bukti, dan referensi

Audit memakai aset `static` paket portable 0.1.3 dan core Rust lokal yang
dibangun dari repo. Profil Chrome dan folder data sementara dimulai kosong.
Skenario utama memakai bahasa Indonesia, tanpa model Live2D. Koneksi sukses
memakai provider `mock`; layanan kompatibel OpenAI di loopback mensimulasikan
HTTP 401. Pesan penolakan sudah menyebut kunci dan izin model. Pengujian
tidak memakai API DeepSeek atau mesin keputusan Laya.

Tangkapan layar dan ukuran baseline berasal dari Chrome. Pengujian WebView2
di tahap kedua dan ketiga mencakup sebagian interaksi. Dialog folder native,
skala layar 125% dan 150%, pintasan, mikrofon fisik dan pergeseran Pet
masih perlu diuji di Windows. Audit ini belum melibatkan peserta. Temuan
tentang kebingungan adalah hipotesis berdasarkan perilaku antarmuka.

Rujukan yang memengaruhi keputusan:

- [NN/g, Designing Empty States](https://www.nngroup.com/articles/empty-state-interface-design/)
  dan [10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/):
  arahkan langsung dari kondisi kosong ke tindakan yang bisa berhasil dan
  perlihatkan status sebelum pengguna melakukan kesalahan.
- [NN/g, Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/):
  pindahkan opsi yang jarang digunakan ke tingkat berikutnya. Ini alasan
  delapan peran keluar dari formulir pertama.
- [Microsoft, NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
  dan [W3C, dialog modal](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/):
  sesuaikan navigasi dengan lebar tersedia dan jaga fokus ketika panel menutupi halaman.
- [Apple, Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding):
  orang bisa belajar lewat tindakan nyata dan melewati panduan.
- [AIRI, layar konfigurasi desktop](https://github.com/moeru-ai/airi/blob/132d1ef4eb0e5771c361433d396f26af1e8c4b4a/apps/stage-tamagotchi/src/renderer/pages/onboarding.vue)
  melacak langkah yang masih dibutuhkan. Untuk Lumimi, cukup gunakan status
  kemampuan saat ini agar pengguna lama tidak dipaksa mengulang pengaturan.
- [N.E.K.O, rancangan panduan interaktif opsional](https://github.com/Project-N-E-K-O/N.E.K.O/blob/df1f41ca2ddee78f0f0e10aa4b9992bb98f6ed0f/docs/design/guided-onboarding-sequence.md)
  memakai kolom pesan nyata dan mempertahankan draf yang sudah ada. Terapkan
  prinsip itu pada percobaan mencatat tanpa mengirim pesan otomatis.
- [LM Studio Bionic, tugas pertama](https://github.com/lmstudio-ai/docs/blob/8c7159be3ffe364af10aa8ae6f5a7570e9402089/0_bionic/0_root/quick-start.md)
  menghubungkan folder kerja dengan contoh tugas konkret. Ini lebih relevan
  untuk pengguna Asisten daripada petunjuk mengimpor karakter.
