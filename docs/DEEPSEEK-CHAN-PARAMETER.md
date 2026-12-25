# Atlas parameter DeepSeek-chan

**509 parameter · 22 bagian · 254 parameter mengubah mesh langsung.** Gunakan pencarian ID persis, misalnya `Param11`. Mulai dari resep, lalu cek status dan rentang parameter sebelum menyusun klip.

Khusus rig dengan SHA-256 `.moc3` `b708e7953db9deeb5bf783643255dee1f3bf20d24786bc287e72d07e1b1052e6`. Nama, arah, dan nilai di bawah hanya berlaku pada rig ini. Dokumen ini tidak mengubah sheet, model atau pengaturan pengguna.

## Cara membaca

- **Langsung (71)**: respons pada mesh terukur dan tidak ada keluaran fisika berbobot positif yang mengambil alih. Sebagian tetap dikendalikan oleh kedip, suara, ekspresi atau klip.
- **Penggerak (8)**: jalur fisika menghubungkannya ke parameter dengan respons terukur. Uji Core tanpa simulasi tidak menunjukkan efek langsung pada masukan itu.
- **Fisika (290)**: hasil simulasi. Biarkan mesin menulisnya. Kolom **Via** menunjukkan penggerak awal; panah ← menunjukkan masukan langsung dan persentase bobot keluaran. Sebagian jalur belum menunjukkan efek visual.
- **Belum terbukti (115)**: fungsi mengikuti label pembuat atau konfigurasi, tanpa respons langsung atau jalur aktif menuju respons terukur. Pasangan di kolom terakhir adalah saran uji atau alternatif.
- **Pemisah (25)**: judul kelompok tanpa respons. Dua pengecualian yang perlu diperiksa: `Divider22` dan `Paramshuiyin7`.

**Bukti:** G = geometri, O = opasitas, W = warna, U = urutan render. Contoh `GO 4/6`: enam mesh berubah, empat di antaranya pernah memiliki opasitas di atas 0,001 saat berubah. Angka 0 berarti belum ada perubahan langsung. Mesh dapat tertutup, terkena masker, atau berada di luar bingkai. M/E menghitung berkas motion/ekspresi yang menyebut ID, termasuk nilai nol atau konstan. V = terdaftar di VTube Studio. Panah → menunjukkan keluaran langsung, maksimal tiga contoh per baris.

**Rentang** ditulis minimum / awal / maksimum dalam satuan asli. Nilai pada resep adalah titik awal untuk pratinjau. Untuk paket Lumimi, normalisasi terhadap rentang rig. Gerakkan sendi dengan transisi halus, ganti sakelar tangan secara diskret, lalu pulihkan pose. Pertahankan pilihan kostum pengguna.

## Resep gerakan

Untuk mulai menyusun gerakan, prioritaskan **79 kontrol** berstatus Langsung atau Penggerak. Dari 290 keluaran fisika aktif, 183 mengubah mesh secara langsung dan 2 lagi meneruskan gerak ke tahap lain. Jadi angka 254 di atas mencakup keluaran fisika.

| Tujuan | Urutan | Perhatikan |
|---|---|---|
| Memproses jawaban | Tampilkan `key8`. Langkahkan `Param11` tiap 0,25 detik dari 0 sampai 7, lalu ulang. Sembunyikan ikon sebelum mengembalikan fase. | `Param140` tidak memberi respons pada uji ini. |
| Dapat ide | Tutup ikon, kedip, lalu angkat `Movement3`. Gerakkan `Param39` ke sekitar 0,32 dan `Param41` ke 0,65–0,71. Tambahkan satu ketukan `Param43`. | Tekukan besar mendekatkan jari ke rambut. |
| Melambai | Pilih `Movement2`, naikkan `Param59` ke sekitar 0,45 dan `Param60` ke 0,55–0,63. Ayun `Param61` sekitar ±0,5. | Tampilan telapak pada `deepseekchan_wave` memakai pencerminan mesh oleh Lumimi. Rig asli menampilkan punggung tangan. |
| Berterima kasih | Pilih `Movement2`, naikkan `Param60` ke 0,94–1 dengan `Param59` sekitar 0,46. Anggukkan `AngleY` setelah tangan tiba. | Saat menunduk, cek apakah jari naik ke mulut. |
| Memainkan rumput | Matikan `Movement3`, nyalakan `Movement1`. Coba `Param41` sekitar −0,8 dan `Param39` sekitar 0,2. Beri ayunan kecil `Param42`. | Biarkan fisika melenturkan tangkai. `Param51` belum terbukti mengubah ukuran. |
| Gugup | Tahan `key13`. Aktifkan `SweatBurst2` lalu gerakkan `SweatBurst1` dari 0 ke 1. Susul `SweatBurst4` dan `SweatBurst3` sekitar 0,25 detik kemudian. | Matikan sakelar sebelum mengulang fase. Gugus 5/6 belum terukur. |
| Terharu | Naikkan `key2`, gerakkan `Param31` perlahan. Mulai `Param27` lalu `Param28` dan `RCry`. Susul `Param29`, `Param30`, `LCry` untuk sisi lain. | Beri jeda supaya kedua tetes tidak identik. Jangan anggap `Divider22` sekadar judul. |
| Menyimak | Lirik dengan `ParamEyeBallX`, lalu ikuti dengan `AngleX` dan sedikit `PositionX`. Gerakkan `LeanInput` ke arah negatif untuk mendekat. | Jangan menulis `ParamAngleX` bersamaan dengan `AngleX`. |
| Senyum malu | Naikkan `ParamMouthForm`, susul `EyeSmile` dan `key7`. Alihkan pandangan sebentar, lalu kembali. | Saat bicara, serahkan `ParamMouthOpenY` ke sinkronisasi bibir. |
| Curiga | Pilih `key12`, geser pandangan dari sisi ke sisi, persempit satu mata dengan `LEyeSquint` atau `REyeSquint`. | Gunakan satu jenis kacamata per pose. |
| Mengubah mode mata | Pilih satu di antara `key3`, `key4`, `key5`, `key6`. Turunkan mode sebelumnya sebelum menaikkan yang baru. | Untuk `key4`, patuhi pengaturan afinitas dan mode berani. `AniEyerolling` belum terbukti memutar pola. |
| Menggerakkan telinga | Naikkan satu alis, lalu miringkan kepala lewat `AngleZ`. `ParamBrowRY` masuk ke `LControl`, `ParamBrowLY` ke `RControl`. | Cocokkan dengan sisi di layar; awalan L/R tidak selalu sama dengan sisi pengamat. |

## Indeks

- [Sakelar ekspresi, tangan dan kostum](#grup-1) · 25
- [Sumbu badan dan koreksi pose](#grup-2) · 40
- [Penggerak utama](#grup-3) · 10
- [Mata dan alis](#grup-4) · 30
- [Bentuk mulut](#grup-5) · 5
- [Artikulasi dan pipi](#grup-6) · 24
- [Gerak lanjutan wajah](#grup-7) · 34
- [Poni](#grup-8) · 10
- [Rambut samping](#grup-9) · 16
- [Rambut belakang](#grup-10) · 31
- [Lengan, manset dan pita](#grup-11) · 44
- [Gerak dada](#grup-12) · 9
- [Hiasan kepala](#grup-13) · 47
- [Rok](#grup-14) · 29
- [Atasan dan renda](#grup-15) · 13
- [Telinga](#grup-16) · 13
- [Ikon dan efek khusus](#grup-17) · 76
- [Kilau mata dan air mata](#grup-18) · 16
- [Ekor dan pantulan](#grup-19) · 11
- [Gerak tangan dan rumput](#grup-20) · 18
- [Permata dan kilau](#grup-21) · 7
- [Pernapasan](#grup-22) · 1

## Metode dan batas pemeriksaan

Uji lokal Cubism Core terhadap 715 drawable. Setiap parameter diuji terpisah di 17 kondisi, dengan parameter lain tetap pada nilai dasar kondisi tersebut. Sampel di minimum, 25%, tengah, 75%, maksimum, dan nilai awal; nilai duplikat atau sama dengan dasar dilewati. Total 34.658 perubahan. Ambang: koordinat >0,00001, opasitas atau komponen warna >0,001, atau urutan render berubah.

Pemeriksaan silang memakai label `.cdi3.json`, 131 kelompok `.physics3.json`, pemetaan `.vtube.json`, 8 klip di `Animation/` dan 23 ekspresi di `Exp3/`. Jalur berbobot nol tidak dihitung sebagai penggerak. Sampel ini tidak mencakup semua kombinasi dan tidak mengukur semua hasil akhir piksel. Nama fungsi mengikuti label jika arah deformasi tidak dapat dipastikan. Angka seri membedakan kanal, bukan urutan pemutaran.

<details><summary>Kondisi dasar untuk mengulang pemeriksaan</summary>

- **netral**: default rig
- **telunjuk**: `Movement3=1`, `Param40=1`, `Param41=0.7`, `Movement2=1`, `Param60=0.9`
- **keringat**: `key13=1`, `SweatBurst2=1`, `SweatBurst4=1`, `SweatBurst6=1`
- **tetes**: `key2=1`, `Param28=1`, `Param30=1`, `RCry=0.25`, `LCry=0.25`, `RCryKey=1`, `LCryKey=1`
- **kecil**: `Clothes2=1`
- **tunjuk**: `Movement3=1`, `Param40=1`
- **senyum**: `ParamMouthForm=1`, `ParamMouthOpenY=1`, `JawOpen=0.5`
- **putar**: `key3=1`
- **kilau**: `key4=1`
- **air**: `key2=1`
- **tunggu**: `key8=1`
- **rumput**: `Movement1=1`, `Param41=-0.8`, `Clothes1=0`, `Clothes2=1`, `Clothes5=1`
- **tangis**: `key2=1`, `RCry=0.6`, `LCry=0.6`, `ParamMouthOpenY=0.7`, `TongueOut=1`, `key13=1`
- **ikon**: `key8=1`, `key3=1`, `key11=1`, `key7=1`, `key9=1`, `key10=1`
- **hati**: `key4=1`, `key12=1`, `EyeSmile=1`, `ParamEyeLOpen=0.5`, `ParamEyeROpen=0.5`, `CheeckPuff=0.85`
- **miring**: `ParamAngleX=19`, `ParamAngleY=-12`, `ParamBodyAngleX=15`, `ParamBodyAngleZ=9`, `Clothes1=1`, `Clothes3=1`, `Clothes4=1`, `Clothes5=0`, `key5=1`
- **efek**: `SWITCHA=1`, `F1Anikey=1`, `F2Anikey=1`, `F3Anikey=1`, `AngryMove3=1`, `AngryMove8=1`, `WingOpenClose=1`, `WingOpenClose2=1`, `key6=1`, `key1=1`, `SweatBurst2=1`, `SweatBurst4=1`, `SweatBurst6=1`

</details>

<a id="grup-1"></a>

## Sakelar ekspresi, tangan dan kostum

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 1 | `Paramshuiyin7` | -1 / 0 / 1 | Belum terbukti · 0 | Penanda awal tombol; juga masuk ke Press<br>→ `Press` | Lewati. Jalur Press belum memberi respons visual |
| 2 | `key1` | 0 / 0 / 1 | Langsung · GO 11/13 · E1 | Bayangan gelap di wajah | Tatapan datar setelah lelucon; redupkan sebelum tersenyum. `ParamBrowLY`, `ParamBrowRY`, `ParamMouthForm` |
| 3 | `key2` | 0 / 0 / 1 | Langsung · GO 33/35 · E1 | Mengaktifkan lapisan air mata | Mulai dari mata berkaca-kaca, susul tetesan bergantian. `Param31`, `Param27`, `Param29`, `RCry`, `LCry` |
| 4 | `key3` | 0 / 0 / 1 | Langsung · O 108/108 · M1 · E3 | Mengganti mata dengan pola spiral | Pusing; miringkan kepala bergantian. Matikan mode mata lain. `AngleZ`, `PositionZ` |
| 5 | `key4` | 0 / 0 / 1 | Langsung · O 4/4 · E3 | Menampilkan mata hati | Reaksi romantis; di Lumimi perlu afinitas aktif ≥80 dan mode berani. `key7`, `AngleZ` |
| 6 | `key5` | 0 / 0 / 1 | Langsung · O 108/108 · E3 | Mata menyipit berbentuk >< | Puncak tawa singkat; lepas sebelum mata membuka. `ParamMouthOpenY`, `ParamMouthForm` |
| 7 | `key6` | 0 / 0 / 1 | Langsung · GO 123/130 · E3 | Tatapan menyindir | Respons jahil; beri jeda sebelum melirik. `MouthX`, `AngleZ` |
| 8 | `key7` | 0 / 0 / 1 | Langsung · O 4/4 · E1 | Rona pipi | Naik perlahan saat malu dan turun sesudah kepala kembali. `AngleY`, `ParamEyeBallX` |
| 9 | `key8` | 0 / 0 / 1 | Langsung · GO 8/8 · M1 · E1 | Memunculkan ikon pemuatan | Tahan saat memproses; jalankan fase terpisah agar berputar. `Param11` |
| 10 | `key9` | 0 / 0 / 1 | Langsung · O 5/5 · E1 | Gigi depan menonjol | Nyengir singkat saat bercanda. `ParamMouthForm`, `ParamMouthOpenY` |
| 11 | `key10` | 0 / 0 / 1 | Langsung · GO 7/7 · E1 | Baskom logam di kepala | Lelucon visual; cek ruang di atas kepala. `AngleY`, `key1` |
| 12 | `key11` | 0 / 0 / 1 | Langsung · GO 2/2 · E1 | Kacamata berbingkai hitam | Mengajar; tampilkan saat berkedip. `Movement3`, `Param41` |
| 13 | `key12` | 0 / 0 / 1 | Langsung · GO 19/21 · E1 | Monokel | Menyelidiki; condong lalu sapukan pandangan. `LeanInput`, `ParamEyeBallX` |
| 14 | `key13` | 0 / 0 / 1 | Langsung · O 6/6 · E1 | Mengizinkan efek keringat dingin | Gugup; aktifkan juga sakelar tetesan, lalu jalankan fasenya. `SweatBurst2`, `SweatBurst1`, `SweatBurst4`, `SweatBurst3` |
| 15 | `Divider1` | 0 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 16 | `Movement1` | 0 / 0 / 1 | Langsung · O 31/31 · M4 · E1 | Mengganti tangan dengan genggaman rumput<br>→ `Param35` | Bermain; nolkan Movement3 sebelum masuk. `Param39`, `Param41`, `Param42` |
| 17 | `Movement2` | 0 / 0 / 1 | Langsung · GO 28/28 · M2 | Mengganti tangan dengan tangan terbuka<br>→ `Param35` | Melambai atau menyentuh dada; beda tekukan siku. `Param62`, `Param59`, `Param60`, `Param61` |
| 18 | `Movement3` | 0 / 0 / 1 | Langsung · O 33/33 · M3 · E2 | Mengganti tangan dengan telunjuk terangkat<br>→ `Param35` | Menjelaskan; nolkan Movement1 sebelum masuk. `Param40`, `Param41`, `Param42`, `Param43` |
| 19 | `Divider3` | 0 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 20 | `Clothes1` | 0 / 1 / 1 | Langsung · GO 79/85 · E1 | Pilihan panjang rok<br>→ `SkirtY`, `SkirtY2`, `SkirtY3` +11 | Pengaturan tampilan; pertahankan saat bergerak. `PositionX`, `PositionY` |
| 21 | `Clothes2` | 0 / 0 / 1 | Langsung · GO 631/711 · E3 | Variasi proporsi model<br>→ `FrontHairY1`, `FrontHairY2`, `FrontHairY3` +21 | Pilih dahulu lalu cek ulang framing dan jangkauan tangan. `Param` |
| 22 | `Clothes3` | 0 / 0 / 1 | Langsung · G 21/23 · E1 | Detail pakaian bagian dada | Pengaturan kostum; periksa setelah memilih proporsi. `Clothes2` |
| 23 | `Clothes4` | 0 / 0 / 1 | Langsung · GO 10/10 · E1 | Pilihan alas kaki | Pengaturan tampilan seluruh badan. `Clothes1` |
| 24 | `Clothes5` | 0 / 1 / 1 | Langsung · O 31/31 · E1 | Visibilitas ekor | Awal 1; ekspresi bawaan menambahkan −1. Cek pantulan saat terlihat. `Param55`, `Param56`, `Param57`, `Param58` |
| 25 | `Paramshuiyin8` | -1 / 0 / 1 | Pemisah · 0 | Penanda akhir tombol | Abaikan saat menyusun gerak |

<a id="grup-2"></a>

## Sumbu badan dan koreksi pose

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 26 | `Param2` | -1 / 0 / 1 | Belum terbukti · 0 | Bantuan umum tanpa fungsi spesifik | Lewati. Tidak ada pasangan yang terbukti |
| 27 | `Param34` | 0 / 0 / 1 | Fisika · O 82/82 | Transparansi saat proporsi berubah<br>← `Clothes2` (100%) | Periksa transisi ukuran. Via `Clothes2` |
| 28 | `Param` | 0 / 1 / 1 | Langsung · G 507/711 | Posisi model saat proporsi berubah | Sesuaikan posisi setelah memilih ukuran; uji pada Clothes2 aktif. `Clothes2` |
| 29 | `ParamAngleX` | -30 / 0 / 30 | Fisika · G 295/330 | Rotasi akhir kepala untuk menoleh horizontal<br>← `AngleX` (100%) | Menoleh ke sumber suara. Via `AngleX` |
| 30 | `ParamAngleY` | -30 / 0 / 30 | Fisika · G 295/330 | Rotasi akhir kepala untuk mengangguk atau mendongak<br>← `AngleY` (100%) | Menegaskan jawaban. Via `AngleY` |
| 31 | `ParamAngleZ` | -30 / 0 / 30 | Fisika · G 297/331 | Rotasi akhir kepala untuk memiringkan kepala<br>← `AngleZ` (100%) | Penasaran atau ragu. Via `AngleZ` |
| 32 | `AngleXbs` | -30 / 0 / 30 | Fisika · 0 | Koreksi putaran kepala X<br>← `AngleX` (100%) | Tanpa respons terukur. Periksa sudut ekstrem. Via `AngleX` |
| 33 | `AngleYbs` | -30 / 0 / 30 | Fisika · 0 | Koreksi putaran kepala Y<br>← `AngleY` (100%) | Tanpa respons terukur. Periksa sudut ekstrem. Via `AngleY` |
| 34 | `AngleXbs3` | -30 / 30 / 30 | Belum terbukti · 0 | Koreksi putaran kepala X (+15) | Periksa sudut ekstrem. `AngleX`, `AngleY` |
| 35 | `AngleXbs2` | -30 / -30 / 30 | Belum terbukti · 0 | Koreksi putaran kepala X (−15) | Periksa sudut ekstrem. `AngleX`, `AngleY` |
| 36 | `AngleYbs2` | -30 / 0 / 30 | Belum terbukti · 0 | Koreksi putaran kepala Y | Periksa sudut ekstrem. `AngleX`, `AngleY` |
| 37 | `ParamBodyAngleX` | -30 / 0 / 30 | Fisika · GO 211/249 | Gerak torso sumbu X<br>← `PositionX` (100%) | Mengikuti arah kepala. Via `PositionX` |
| 38 | `ParamBodyAngleY` | -30 / 0 / 30 | Fisika · G 631/711 | Gerak torso sumbu Y<br>← `PositionY`, `ParamBreath`, `LeanInput` (100%) | Mengangguk seluruh badan. Via `PositionY`, `ParamBreath`, `LeanInput` |
| 39 | `Param50` | 0 / 0 / 1 | Fisika · G 473/543 | Condong badan · pergeseran vertikal<br>← `LeanInput` (100%) | Periksa siluet ketika mendekat. Via `LeanInput` |
| 40 | `Param53` | 0 / 0 / 1 | Fisika · GO 2/2 | Condong badan · koreksi dua bagian kepala dan badan<br>← `LeanInput` (100%) | Periksa siluet ketika mendekat. Via `LeanInput` |
| 41 | `Param54` | 0 / 0 / 1 | Fisika · G 589/669 | Condong badan · deformasi torso dan siluet<br>← `LeanInput` (100%) | Periksa siluet ketika mendekat. Via `LeanInput` |
| 42 | `ParamBodyAngleZ` | -30 / 0 / 30 | Fisika · G 589/669 | Gerak torso sumbu Z<br>← `PositionZ`, `PositionX` (100%) | Mengimbangi kemiringan kepala. Via `PositionZ`, `PositionX` |
| 43 | `HipAngleZ` | -30 / 0 / 30 | Fisika · 0 | Kemiringan panggul; diteruskan ke koreksi panggul dan kain<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ` (80%) | Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY`, `PositionZ` |
| 44 | `LEGAngleZ2` | -30 / 0 / 30 | Fisika · G 42/42 | Kemiringan kedua kaki · Z2<br>← `HipAngleX`, `PositionZ` (100%) | Periksa pijakan saat menumpu. Via `PositionX`, `PositionZ` |
| 45 | `HipAngleX` | -30 / 0 / 30 | Fisika · GU 121/127 | Panggul · X<br>← `PositionX`, `PositionZ` (100%) | Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionZ` |
| 46 | `HipAngleY` | -30 / 0 / 30 | Fisika · 0 | Gerak vertikal panggul; diteruskan ke lapisan rok<br>← `PositionY`, `ParamBreath` (100%) | Perubahan tinggi saat bernapas. Via `PositionY`, `ParamBreath` |
| 47 | `ShoulderY` | -30 / 0 / 30 | Fisika · G 165/200 | Bahu · Y<br>← `PositionY`, `LeanInput` (100%) | Bahu mengikuti anggukan dan kemiringan badan. Via `PositionY`, `LeanInput` |
| 48 | `ShoulderZ` | -30 / 0 / 30 | Fisika · G 165/200 | Bahu · Z<br>← `ParamBodyAngleZ`, `ParamBodyAngleX` (100%) | Bahu mengikuti anggukan dan kemiringan badan. Via `PositionZ`, `PositionX` |
| 49 | `ShoulderX` | -30 / 0 / 30 | Belum terbukti · 0 | Bahu · X | Bahu mengikuti anggukan dan kemiringan badan. `PositionY`, `PositionZ` |
| 50 | `ShoulderYy` | -30 / 0 / 30 | Belum terbukti · 0 | Bahu | Bahu mengikuti anggukan dan kemiringan badan. `PositionY`, `PositionZ` |
| 51 | `Divider19` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 52 | `HipZ1` | -1 / 0 / 1 | Fisika · 0 | Panggul · Z1<br>← `HipAngleZ` (100%) | Tanpa respons terukur. Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY`, `PositionZ` |
| 53 | `HipZ2` | -1 / 0 / 1 | Fisika · G 627/707 | Panggul · Z2<br>← `ParamBodyAngleZ`, `ParamBodyAngleX` (100%) | Peralihan tumpuan kiri dan kanan. Via `PositionZ`, `PositionX` |
| 54 | `ParamBodyAngleX2` | -30 / 0 / 30 | Fisika · G 631/711 | Koreksi putaran torso X<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa peralihan berat badan. Via `PositionX`, `PositionZ` |
| 55 | `ParamBodyAngleY2` | -30 / 0 / 30 | Fisika · 0 | Koreksi torso Y<br>← `PositionY`, `LeanInput` (100%) | Tanpa respons terukur. Periksa peralihan berat badan. Via `PositionY`, `LeanInput` |
| 56 | `HipAngleX2` | -30 / 0 / 30 | Fisika · G 134/156 | Panggul · X2<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY`, `PositionZ` |
| 57 | `ParamHipAngleZ` | -30 / 0 / 30 | Fisika · G 121/127 | Panggul · Z<br>← `PositionX`, `PositionY`, `HipAngleZ`, `LeanInput` (100%) | Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 58 | `ParamHipAngleZ2` | -30 / 0 / 30 | Fisika · 0 | Panggul · Z2<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ` (80%) | Tanpa respons terukur. Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY`, `PositionZ` |
| 59 | `HipAngleYUP` | -30 / 0 / 30 | Fisika · 0 | Koreksi panggul ke atas<br>← `PositionX`, `PositionY` (14%) | Tanpa respons terukur. Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY` |
| 60 | `HipAngleYDOWN` | -30 / 0 / 30 | Fisika · 0 | Koreksi panggul ke bawah<br>← `PositionX`, `PositionY` (50%) | Tanpa respons terukur. Peralihan tumpuan kiri dan kanan. Via `PositionX`, `PositionY` |
| 61 | `HipAngleXq` | -30 / 0 / 30 | Belum terbukti · 0 | Panggul | Peralihan tumpuan kiri dan kanan. `PositionX`, `PositionZ` |
| 62 | `Param33` | -1 / 0 / 1 | Fisika · G 42/42 | Merapatkan kedua kaki<br>← `HipAngleX` (100%) | Periksa tumpuan saat berputar. Via `PositionX`, `PositionZ` |
| 63 | `ParamBodyAngleRX` | -30 / 0 / 30 | Fisika · G 631/711 | Pergeseran horizontal badan<br>← `PositionX`, `PositionZ` (100%) | Perpindahan badan saat menoleh. Via `PositionX`, `PositionZ` |
| 64 | `ParamBodyAngleRY` | -30 / 0 / 30 | Belum terbukti · 0 | Pergeseran vertikal badan | Perpindahan badan saat menoleh. `PositionX`, `PositionZ` |
| 65 | `ParamBodyAngleRZ` | -30 / 0 / 30 | Belum terbukti · 0 | Pergeseran badan sumbu Z | Perpindahan badan saat menoleh. `PositionX`, `PositionZ` |

<a id="grup-3"></a>

## Penggerak utama

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 66 | `AngleX` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan untuk menoleh horizontal<br>→ `ParamAngleX`, `LEar1`, `LEar2` +25 | Menoleh ke sumber suara. `ParamEyeBallX`, `PositionX` |
| 67 | `AngleY` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan untuk mengangguk atau mendongak<br>→ `ParamAngleY`, `SideHairY1`, `SideHairY2` +35 | Menegaskan jawaban. `ParamEyeBallY`, `PositionY` |
| 68 | `AngleZ` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan untuk memiringkan kepala<br>→ `ParamAngleZ`, `LEar1`, `LEar2` +22 | Penasaran atau ragu. `PositionZ`, `EyeSmile` |
| 69 | `PositionX` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan putaran badan dan panggul<br>→ `ParamBodyAngleX`, `ParamBodyAngleRX`, `ParamBodyAngleZ` +8 | Ikuti lirikan dengan bahu sedikit terlambat. `AngleX`, `ParamEyeBallX` |
| 70 | `PositionY` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan badan naik/turun<br>→ `ParamBodyAngleY`, `ShoulderY`, `HipAngleX2` +48 | Anggukan dan perubahan tumpuan. `AngleY`, `LeanInput` |
| 71 | `PositionZ` | -30 / 0 / 30 | Penggerak · 0 · M1 · V | Masukan kemiringan badan<br>→ `ParamBodyAngleRX`, `ParamBodyAngleZ`, `HipAngleX` +10 | Beri keseimbangan saat kepala miring. `AngleZ`, `PositionX` |
| 72 | `LeanInput` | -30 / 0 / 30 | Penggerak · 0 · E1 | Masukan badan condong; nilai negatif dipakai untuk maju<br>→ `Param50`, `Param53`, `ParamBodyAngleY` +47 | Mendekat saat menyimak lalu kembali perlahan. `AngleY`, `PositionY` |
| 73 | `Emotion` | -1 / 0 / 1 | Fisika · 0 | Campuran emosi alis dan mulut<br>← `Emotion2` (100%) | Tanpa respons terukur. Pantau ekspresi; utamakan alis dan bentuk mulut. Via `ParamBrowRY`, `ParamBrowLY`, `ParamMouthForm` |
| 74 | `Emotion2` | -1 / 0 / 1 | Fisika · 0 | Campuran emosi alis dan mulut<br>← `ParamBrowRY`, `ParamBrowLY`, `ParamMouthForm` (100%) | Tanpa respons terukur. Pantau ekspresi; utamakan alis dan bentuk mulut. Via `ParamBrowRY`, `ParamBrowLY`, `ParamMouthForm` |
| 75 | `IDLE` | 0 / 0 / 1 | Belum terbukti · 0 | Kanal berlabel istirahat | Untuk idle, gunakan napas dan gerak kepala; klip IDLE terpisah. `ParamBreath`, `AngleZ` |

<a id="grup-4"></a>

## Mata dan alis

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 76 | `EyeSmile` | -1 / 0 / 1 | Langsung · GO 99/106 · V | Lengkungan mata saat tersenyum<br>→ `REyes1`, `REyes2`, `LEyes1` +5 | Senyum hangat, ikuti perubahan bentuk mulut. `ParamMouthForm`, `ParamEyeLOpen`, `ParamEyeROpen` |
| 77 | `ParamEyeBallX` | -1 / 0 / 1 | Langsung · G 44/44 · V | Lirikan horizontal | Arahkan mata sedikit sebelum kepala. `AngleX` |
| 78 | `ParamEyeBallY` | -1 / 0 / 1 | Langsung · G 44/44 · V | Lirikan vertikal; positif ke atas<br>→ `PupilY`, `RParamGlowB`, `LParamGlowB` +1 | Mencari ide atau membaca. `AngleY` |
| 79 | `PupilX` | -1 / 0 / 1 | Fisika · 0 | Perspektif pupil · X<br>← `ParamAngleX` (100%) | Tanpa respons terukur. Tatapan saat menoleh. Via `AngleX` |
| 80 | `PupilY` | -1 / 0 / 1 | Fisika · 0 | Perspektif pupil · Y<br>← `ParamEyeBallY` (100%) | Tanpa respons terukur. Tatapan saat menoleh. Via `ParamEyeBallY` |
| 81 | `BrowInnerUp` | 0 / 0 / 1 | Penggerak · 0 · V | Masukan kenaikan pangkal alis<br>→ `ParamBrowRY2`, `ParamBrowLY2` | Cemas atau memohon; memengaruhi jalur alis melalui fisika. `ParamBrowLY`, `ParamBrowRY` |
| 82 | `Divider4` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 83 | `RParamGlowA` | 0 / 0 / 1 | Fisika · 0 | Efek cahaya mata kanan · A<br>← `ParamEyeROpen` (100%) | Tanpa respons terukur. Uji saat mata terbuka. Via `ParamEyeROpen` |
| 84 | `RParamGlowB` | -1 / 0 / 1 | Fisika · 0 | Efek cahaya mata kanan · B<br>← `AngleY`, `ParamEyeBallY` (100%) | Tanpa respons terukur. Uji saat mata terbuka. Via `AngleY`, `ParamEyeBallY` |
| 85 | `RParamGlowC` | -1 / 0 / 1 | Fisika · 0 | Efek cahaya mata kanan · C<br>← `AngleY`, `ParamEyeBallY` (100%) | Tanpa respons terukur. Uji saat mata terbuka. Via `AngleY`, `ParamEyeBallY` |
| 86 | `ParamEyeROpen` | 0 / 1 / 1.5 | Langsung · GO 59/59 · M1 · V | Bukaan mata kanan; 0 tutup, 1 normal, 1,5 lebar<br>→ `REyeball1`, `REyeball2`, `REyes1` +11 | Kedip sebelah; sinkronkan kedua sisi untuk kedip biasa. `EyeSmile`, `ParamEyeLOpen` |
| 87 | `ParamBrowRY` | -1 / 0 / 1 | Langsung · G 5/6 · V | Tinggi alis kanan<br>→ `ParamBrowRY3`, `ParamBrowRY2`, `LControl` +3 | Naikkan satu sisi untuk ragu; kedua sisi untuk terkejut. `ParamEyeROpen`, `BrowInnerUp` |
| 88 | `ParamBrowRAngleSmoothing` | -1 / 0 / 1 | Fisika · 0 | Peralihan sudut alis kanan<br>← `ParamBrowRY` (100%) | Tanpa respons terukur. Jeda perubahan ekspresi. Via `ParamBrowRY` |
| 89 | `ParamBrowRAngle` | -1 / 0 / 1 | Fisika · 0 · V | Sudut alis kanan<br>← `ParamBrowRAngleSmoothing` (100%) | Tanpa respons terukur. Ikuti perubahan tinggi alis. Via `ParamBrowRY` |
| 90 | `ParamBrowRY2` | -1 / 0 / 1 | Fisika · G 5/6 | Peredaman tinggi alis kanan<br>← `ParamBrowRY`, `BrowInnerUp`, `REyeSquint` (100%) | Ekspresi khawatir. Via `ParamBrowRY`, `BrowInnerUp`, `REyeSquint` |
| 91 | `ParamBrowRY3` | -1 / 0 / 1 | Fisika · G 36/37 | Gerak horizontal terkait alis kanan<br>← `ParamBrowRY` (100%) | Aksen alis sebelah. Via `ParamBrowRY` |
| 92 | `ShockR` | -1 / 0 / 1 | Belum terbukti · 0 · M1 | Kanal kejut kanan; keluaran fisika berbobot nol | Untuk kaget gunakan bukaan mata dan alis. `ParamEyeROpen`, `ParamBrowRY` |
| 93 | `REyeSquint` | 0 / 0 / 1 | Langsung · G 18/18 · V | Penyempitan mata kanan<br>→ `ParamBrowRY2` | Fokus atau curiga; hindari menutup penuh. `ParamBrowRY`, `ParamEyeBallX` |
| 94 | `Divider5` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 95 | `LParamGlowA` | 0 / 0 / 1 | Fisika · 0 | Efek cahaya mata kiri · A<br>← `ParamEyeLOpen` (100%) | Tanpa respons terukur. Uji saat mata terbuka. Via `ParamEyeLOpen` |
| 96 | `LParamGlowB` | -1 / 0 / 1 | Fisika · 0 | Efek cahaya mata kiri · B<br>← `AngleY`, `ParamEyeBallY` (100%) | Tanpa respons terukur. Uji saat mata terbuka. Via `AngleY`, `ParamEyeBallY` |
| 97 | `LParamGlowC` | -1 / 0 / 1 | Belum terbukti · 0 | Efek cahaya mata kiri · C | Uji saat mata terbuka. `ParamEyeBallY`, `EyeSmile` |
| 98 | `ParamEyeLOpen` | 0 / 1 / 1.5 | Langsung · GO 64/65 · M1 · V | Bukaan mata kiri; 0 tutup, 1 normal, 1,5 lebar<br>→ `LEyeball1`, `LEyeball2`, `LEyes1` +11 | Kedip sebelah; sinkronkan kedua sisi untuk kedip biasa. `EyeSmile`, `ParamEyeROpen` |
| 99 | `ParamBrowLY` | -1 / 0 / 1 | Langsung · G 5/6 · V | Tinggi alis kiri<br>→ `ParamBrowLY3`, `ParamBrowLY2`, `RControl` +3 | Naikkan satu sisi untuk ragu; kedua sisi untuk terkejut. `ParamEyeLOpen`, `BrowInnerUp` |
| 100 | `ParamBrowLAngleSmoothing` | -1 / 0 / 1 | Fisika · 0 | Peralihan sudut alis kiri<br>← `ParamBrowLY`, `ParamMouthForm` (100%) | Tanpa respons terukur. Jeda perubahan ekspresi. Via `ParamBrowLY`, `ParamMouthForm` |
| 101 | `ParamBrowLAngle` | -1 / 0 / 1 | Fisika · 0 · V | Sudut alis kiri<br>← `ParamBrowLAngleSmoothing` (100%) | Tanpa respons terukur. Ikuti perubahan tinggi alis. Via `ParamBrowLY`, `ParamMouthForm` |
| 102 | `ParamBrowLY2` | -1 / 0 / 1 | Fisika · G 5/6 | Peredaman tinggi alis kiri<br>← `ParamBrowLY`, `BrowInnerUp`, `LEyeSquint` (100%) | Ekspresi khawatir. Via `ParamBrowLY`, `BrowInnerUp`, `LEyeSquint` |
| 103 | `ParamBrowLY3` | -1 / 0 / 1 | Fisika · G 38/39 | Gerak horizontal terkait alis kiri<br>← `ParamBrowLY` (100%) | Aksen alis sebelah. Via `ParamBrowLY` |
| 104 | `ShockL` | -1 / 0 / 1 | Belum terbukti · 0 · M1 | Kanal kejut kiri; keluaran fisika berbobot nol | Untuk kaget gunakan bukaan mata dan alis. `ParamEyeLOpen`, `ParamBrowLY` |
| 105 | `LEyeSquint` | 0 / 0 / 1 | Langsung · G 23/24 · V | Penyempitan mata kiri<br>→ `ParamBrowLY2` | Fokus atau curiga; hindari menutup penuh. `ParamBrowLY`, `ParamEyeBallX` |

<a id="grup-5"></a>

## Bentuk mulut

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 106 | `Divider8` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 107 | `ParamMouthForm` | -1 / 0 / 1 | Langsung · G 8/15 · M1 · V | Bentuk mulut, dari cemberut ke senyum<br>→ `CheeksWiggleXL`, `CheeksWiggleXR`, `ParamBrowLAngleSmoothing` +5 | Ekspresi saat bicara; biarkan bukaan mengikuti suara. `EyeSmile`, `ParamMouthOpenY` |
| 108 | `ParamMouthOpenY` | 0 / 0 / 1 | Langsung · G 11/18 · M1 · V | Bukaan mulut<br>→ `CheeksWiggleY`, `LipPhysics1`, `LipPhysics2` +3 | Sinkronisasi ucapan; jangan berebut dengan pemutar suara. `JawOpen`, `ParamMouthForm` |
| 109 | `JawOpen` | 0 / 0 / 1 | Langsung · G 3/9 · M1 · V | Bukaan rahang<br>→ `CheeksWiggleY` | Aksen pada vokal lebar dan tawa. `ParamMouthOpenY` |
| 110 | `TongueOut` | 0 / 0 / 1 | Langsung · GO 2/2 · V | Menjulurkan lidah | Reaksi jahil singkat saat mulut terbuka. `ParamMouthOpenY`, `EyeSmile` |

<a id="grup-6"></a>

## Artikulasi dan pipi

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 111 | `Divider31` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 112 | `MouthX` | -1 / 0 / 1 | Langsung · G 5/11 · V | Geser mulut ke samping<br>→ `CheeksWiggleX` | Senyum miring atau ragu. `ParamMouthForm`, `ParamEyeBallX` |
| 113 | `MouthSmile_L` | 0 / 0 / 1 | Belum terbukti · 0 · V | Senyum satu sisi kiri | Untuk senyum miring coba. `MouthX`, `ParamMouthForm` |
| 114 | `MouthSmile_R` | 0 / 0 / 1 | Belum terbukti · 0 · V | Senyum satu sisi kanan | Untuk senyum miring coba. `MouthX`, `ParamMouthForm` |
| 115 | `Press` | 0 / 0 / 1 | Fisika · 0 | Tekanan ekspresi<br>← `ParamBrowLY`, `ParamBrowRY`, `Paramshuiyin7` (100%) | Tanpa respons terukur. Periksa saat alis bergerak. Via `ParamBrowLY`, `ParamBrowRY`, `Paramshuiyin7` |
| 116 | `Mouthpucker` | 0 / 0 / 1 | Langsung · G 3/9 · V | Memonyongkan bibir<br>→ `CheeksWiggleY` | Merajuk pelan. `CheeckPuff`, `MouthX` |
| 117 | `MouthFunnel` | 0 / 0 / 1 | Langsung · G 2/8 · V | Membulatkan bibir | Bentuk O saat kagum. `ParamMouthOpenY`, `MouthPuckerWiden` |
| 118 | `MouthPuckerWiden` | -1 / 0 / 1 | Langsung · G 2/8 · V | Lebar bibir | Peralihan dari vokal bulat ke lebar. `MouthFunnel`, `ParamMouthForm` |
| 119 | `CheeckPuff` | 0 / 0 / 1 | Langsung · G 69/76 · V | Menggembungkan pipi<br>→ `CheeksWiggleXL`, `CheeksWiggleXR`, `CheeckPuffR` +2 | Kesal; tahan sebelum mengembuskan napas. `Mouthpucker`, `key7` |
| 120 | `CheeckPuff2` | 0 / 0 / 1 | Fisika · 0 | Koreksi pipi mengembang · 2<br>← `CheeckPuff` (100%) | Tanpa respons terukur. Ikuti saat pipi mengempis. Via `CheeckPuff` |
| 121 | `CheeckPuffR` | 0 / 0 / 1 | Fisika · G 10/13 | Koreksi pipi mengembang kanan<br>← `CheeckPuff` (100%) | Ikuti saat pipi mengempis. Via `CheeckPuff` |
| 122 | `CheeckPuffL` | 0 / 0 / 1 | Fisika · G 10/13 | Koreksi pipi mengembang kiri<br>← `CheeckPuff` (100%) | Ikuti saat pipi mengempis. Via `CheeckPuff` |
| 123 | `MouthPressLipOpen` | -1 / 0 / 1 | Langsung · G 2/8 · V | Tekanan bibir saat membuka mulut | Menahan tangis atau ragu. `ParamMouthForm`, `ParamMouthOpenY` |
| 124 | `MouthRollUpper` | 0 / 0 / 1 | Belum terbukti · 0 · V | Bibir atas menggulung | Alternatif tekanan bibir. `MouthPressLipOpen` |
| 125 | `MouthRollLower` | 0 / 0 / 1 | Belum terbukti · 0 · V | Bibir bawah menggulung | Alternatif tekanan bibir. `MouthPressLipOpen` |
| 126 | `NoseNeer` | 0 / 0 / 1 | Belum terbukti · 0 · V | Posisi vertikal hidung | Untuk ekspresi mengernyit coba. `REyeSquint`, `LEyeSquint` |
| 127 | `PoutOffsetXL` | 0 / 0 / 30 | Fisika · 0 | Koreksi posisi bibir saat menoleh kiri<br>← `AngleX` (100%) | Tanpa respons terukur. Periksa pose merajuk. Via `AngleX` |
| 128 | `PoutOffsetXR` | 0 / 0 / 30 | Fisika · 0 | Koreksi posisi bibir saat menoleh kanan<br>← `AngleX` (100%) | Tanpa respons terukur. Periksa pose merajuk. Via `AngleX` |
| 129 | `ParamSilence` | 0 / 1 / 1 | Belum terbukti · 0 · V | Masukan jeda suara | Saat hening kembalikan bukaan mulut ke awal. `ParamMouthOpenY` |
| 130 | `ParamA` | 0 / 0 / 1 | Belum terbukti · 0 · V | Masukan vokal A | Alternatif bentuk mulut untuk bunyi A. `ParamMouthForm`, `ParamMouthOpenY` |
| 131 | `ParamI` | 0 / 0 / 1 | Belum terbukti · 0 · V | Masukan vokal I | Alternatif bentuk mulut untuk bunyi I. `ParamMouthForm`, `ParamMouthOpenY` |
| 132 | `ParamU` | 0 / 0 / 1 | Belum terbukti · 0 · V | Masukan vokal U | Alternatif bentuk mulut untuk bunyi U. `MouthFunnel`, `ParamMouthOpenY` |
| 133 | `ParamE` | 0 / 0 / 1 | Belum terbukti · 0 · V | Masukan vokal E | Alternatif bentuk mulut untuk bunyi E. `ParamMouthForm`, `ParamMouthOpenY` |
| 134 | `ParamO` | 0 / 0 / 1 | Belum terbukti · 0 · V | Masukan vokal O | Alternatif bentuk mulut untuk bunyi O. `MouthFunnel`, `ParamMouthOpenY` |

<a id="grup-7"></a>

## Gerak lanjutan wajah

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 135 | `Divider6` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 136 | `RShiftbuffer` | 0 / 0 / 1 | Belum terbukti · 0 | Peralihan warna mata kanan | Uji bersama perubahan mata. `RColorshift` |
| 137 | `RColorshift` | 0 / 0 / 1 | Belum terbukti · 0 | Warna mata kanan | Perubahan warna belum terbukti. `RShiftbuffer` |
| 138 | `REyeball1` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kanan · 1<br>← `ParamEyeROpen` (100%) | Perhatikan sesaat setelah kedip. Via `ParamEyeROpen` |
| 139 | `REyeball2` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kanan · 2<br>← `ParamEyeROpen` (100%) | Perhatikan sesaat setelah kedip. Via `ParamEyeROpen` |
| 140 | `REyeball3` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kanan · 3<br>← `ParamEyeROpen` (80%) | Perhatikan sesaat setelah kedip. Via `ParamEyeROpen` |
| 141 | `REyeLashX1` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak bulu mata kanan · X1<br>← `ParamEyeROpen`, `EyeSmile` (100%) | Periksa saat mata menyipit. Via `ParamEyeROpen`, `EyeSmile` |
| 142 | `REyeLashX2` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak bulu mata kanan · X2<br>← `ParamEyeROpen`, `EyeSmile` (100%) | Periksa saat mata menyipit. Via `ParamEyeROpen`, `EyeSmile` |
| 143 | `REyes1` | -1 / 0 / 1 | Fisika · G 31/31 | Kontur sekitar mata kanan · 1<br>← `ParamEyeROpen`, `EyeSmile` (100%) | Senyum sambil menyipit. Via `ParamEyeROpen`, `EyeSmile` |
| 144 | `REyes2` | -1 / 0 / 1 | Fisika · G 31/31 | Kontur sekitar mata kanan · 2<br>← `ParamEyeROpen`, `EyeSmile` (100%) | Senyum sambil menyipit. Via `ParamEyeROpen`, `EyeSmile` |
| 145 | `RHighLight1` | -1 / 0 / 1 | Fisika · G 14/14 | Pantulan mata kanan · 1<br>← `ParamEyeROpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeROpen` |
| 146 | `RHighLight2` | -1 / 0 / 1 | Fisika · G 13/13 | Pantulan mata kanan · 2<br>← `ParamEyeROpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeROpen` |
| 147 | `RHighLight3` | -1 / 0 / 1 | Fisika · G 13/13 | Pantulan mata kanan · 3<br>← `ParamEyeROpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeROpen` |
| 148 | `Divider7` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 149 | `LEyeball1` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kiri · 1<br>← `ParamEyeLOpen` (100%) | Perhatikan sesaat setelah kedip. Via `ParamEyeLOpen` |
| 150 | `LEyeball2` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kiri · 2<br>← `ParamEyeLOpen` (100%) | Perhatikan sesaat setelah kedip. Via `ParamEyeLOpen` |
| 151 | `LEyeball3` | -1 / 0 / 1 | Fisika · G 7/7 | Gerak lanjutan bola mata kiri · 3<br>← `ParamEyeLOpen` (80%) | Perhatikan sesaat setelah kedip. Via `ParamEyeLOpen` |
| 152 | `LEyes1` | -1 / 0 / 1 | Fisika · G 33/33 | Kontur sekitar mata kiri · 1<br>← `ParamEyeLOpen`, `EyeSmile` (100%) | Senyum sambil menyipit. Via `ParamEyeLOpen`, `EyeSmile` |
| 153 | `LEyes2` | -1 / 0 / 1 | Fisika · G 33/33 | Kontur sekitar mata kiri · 2<br>← `ParamEyeLOpen`, `EyeSmile` (100%) | Senyum sambil menyipit. Via `ParamEyeLOpen`, `EyeSmile` |
| 154 | `LEyeLashX1` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak bulu mata kiri · X1<br>← `ParamEyeLOpen`, `EyeSmile` (100%) | Periksa saat mata menyipit. Via `ParamEyeLOpen`, `EyeSmile` |
| 155 | `LEyeLashX2` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak bulu mata kiri · X2<br>← `ParamEyeLOpen`, `EyeSmile` (100%) | Periksa saat mata menyipit. Via `ParamEyeLOpen`, `EyeSmile` |
| 156 | `LHighLight1` | -1 / 0 / 1 | Fisika · G 12/12 | Pantulan mata kiri · 1<br>← `ParamEyeLOpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeLOpen` |
| 157 | `LHighLight2` | -1 / 0 / 1 | Fisika · G 11/11 | Pantulan mata kiri · 2<br>← `ParamEyeLOpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeLOpen` |
| 158 | `LHighLight3` | -1 / 0 / 1 | Fisika · G 11/11 | Pantulan mata kiri · 3<br>← `ParamEyeLOpen` (100%) | Periksa saat mata membuka kembali. Via `ParamEyeLOpen` |
| 159 | `Divider15` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 160 | `CheeksWiggleX` | -1 / 0 / 1 | Fisika · G 8/11 | Gerak lanjutan pipi · X<br>← `MouthX` (100%) | Ikuti perubahan bibir saat bicara. Via `MouthX` |
| 161 | `CheeksWiggleXR` | -1 / 0 / 1 | Fisika · G 7/10 | Gerak lanjutan pipi kanan<br>← `ParamMouthForm`, `CheeckPuff` (100%) | Ikuti perubahan bibir saat bicara. Via `ParamMouthForm`, `CheeckPuff` |
| 162 | `CheeksWiggleXL` | -1 / 0 / 1 | Fisika · G 7/10 | Gerak lanjutan pipi kiri<br>← `ParamMouthForm`, `CheeckPuff` (100%) | Ikuti perubahan bibir saat bicara. Via `ParamMouthForm`, `CheeckPuff` |
| 163 | `CheeksWiggleY` | -1 / 0 / 1 | Fisika · G 89/101 | Gerak lanjutan pipi · Y<br>← `JawOpen`, `Mouthpucker`, `ParamMouthOpenY` (100%) | Ikuti perubahan bibir saat bicara. Via `JawOpen`, `Mouthpucker`, `ParamMouthOpenY` |
| 164 | `LipPhysics1` | -1 / 0 / 1 | Fisika · 0 | Gerak lanjutan bibir · 1<br>← `ParamMouthForm`, `ParamMouthOpenY` (100%) | Tanpa respons terukur. Periksa saat vokal berganti. Via `ParamMouthForm`, `ParamMouthOpenY` |
| 165 | `LipPhysics2` | -1 / 0 / 1 | Fisika · 0 | Gerak lanjutan bibir · 2<br>← `ParamMouthForm`, `ParamMouthOpenY` (100%) | Tanpa respons terukur. Periksa saat vokal berganti. Via `ParamMouthForm`, `ParamMouthOpenY` |
| 166 | `LipPhysics3` | -1 / 0 / 1 | Fisika · 0 | Gerak lanjutan bibir · 3<br>← `ParamMouthForm`, `ParamMouthOpenY` (100%) | Tanpa respons terukur. Periksa saat vokal berganti. Via `ParamMouthForm`, `ParamMouthOpenY` |
| 167 | `ParamTongueUpDown` | -1 / 0 / 1 | Fisika · 0 | Tinggi lidah<br>← `ParamMouthOpenY` (100%) | Tanpa respons terukur. Periksa saat lidah tampil. Via `ParamMouthOpenY` |
| 168 | `ParamTongueWidth` | -1 / 0 / 1 | Fisika · 0 | Lebar lidah<br>← `ParamMouthOpenY`, `ParamMouthForm` (100%) | Tanpa respons terukur. Periksa saat lidah tampil. Via `ParamMouthOpenY`, `ParamMouthForm` |

<a id="grup-8"></a>

## Poni

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 169 | `Divider11` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 170 | `FrontHairZ` | -1 / 0 / 1 | Belum terbukti · 0 | Ayunan poni · Z | Berhenti setelah menoleh atau mengangguk. `AngleX`, `AngleY` |
| 171 | `FrontHairX1` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · X1<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Berhenti setelah menoleh atau mengangguk. Via `AngleX`, `AngleZ` |
| 172 | `FrontHairX2` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · X2<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Berhenti setelah menoleh atau mengangguk. Via `AngleX`, `AngleZ` |
| 173 | `FrontHairX3` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · X3<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Berhenti setelah menoleh atau mengangguk. Via `AngleX`, `AngleZ` |
| 174 | `FrontHairX4` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · X4<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Berhenti setelah menoleh atau mengangguk. Via `AngleX`, `AngleZ` |
| 175 | `FrontHairY1` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · Y1<br>← `ParamBreath`, `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Berhenti setelah menoleh atau mengangguk. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 176 | `FrontHairY2` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · Y2<br>← `ParamBreath`, `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Berhenti setelah menoleh atau mengangguk. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 177 | `FrontHairY3` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · Y3<br>← `ParamBreath`, `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Berhenti setelah menoleh atau mengangguk. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 178 | `FrontHairY4` | -1 / 0 / 1 | Fisika · G 12/20 | Ayunan poni · Y4<br>← `ParamBreath`, `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Berhenti setelah menoleh atau mengangguk. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |

<a id="grup-9"></a>

## Rambut samping

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 179 | `SideHairX1` | -1 / 0 / 1 | Fisika · G 27/35 | Rambut samping · X1<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Uji ayunan di sisi wajah. Via `AngleX`, `AngleZ` |
| 180 | `SideHairX2` | -1 / 0 / 1 | Fisika · G 25/33 | Rambut samping · X2<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Uji ayunan di sisi wajah. Via `AngleX`, `AngleZ` |
| 181 | `SideHairX3` | -1 / 0 / 1 | Fisika · G 25/33 | Rambut samping · X3<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Uji ayunan di sisi wajah. Via `AngleX`, `AngleZ` |
| 182 | `SideHairX4` | -1 / 0 / 1 | Fisika · G 25/33 | Rambut samping · X4<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Uji ayunan di sisi wajah. Via `AngleX`, `AngleZ` |
| 183 | `SideHairY1` | -1 / 0 / 1 | Fisika · G 27/35 | Rambut samping · Y1<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 184 | `SideHairY2` | -1 / 0 / 1 | Fisika · G 27/35 | Rambut samping · Y2<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 185 | `SideHairY3` | -1 / 0 / 1 | Fisika · G 25/33 | Rambut samping · Y3<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 186 | `SideHairY4` | -1 / 0 / 1 | Fisika · G 25/33 | Rambut samping · Y4<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 187 | `SideHairLX1` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X1<br>← `ParamBodyAngleRX`, `ParamBreath` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `PositionX`, `PositionZ`, `ParamBreath` |
| 188 | `SideHairRX1` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X1<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 189 | `SideHairRX2` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X2<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (80%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 190 | `SideHairRX3` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X3<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 191 | `SideHairRBS` | -1 / 0 / 1 | Fisika · 0 | Rambut samping<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 192 | `SideHairLX2` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X2<br>← `ParamBodyAngleRX`, `ParamBreath` (80%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `PositionX`, `PositionZ`, `ParamBreath` |
| 193 | `SideHairLX3` | -1 / 0 / 1 | Fisika · 0 | Rambut samping · X3<br>← `ParamBodyAngleRX`, `ParamBreath` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `PositionX`, `PositionZ`, `ParamBreath` |
| 194 | `SideHairLBS` | -1 / 0 / 1 | Fisika · 0 | Rambut samping<br>← `ParamBodyAngleRX`, `ParamBreath` (100%) | Tanpa respons terukur. Uji ayunan di sisi wajah. Via `PositionX`, `PositionZ`, `ParamBreath` |

<a id="grup-10"></a>

## Rambut belakang

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 195 | `LateSideHairX1` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · X1<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 196 | `LateSideHairX2` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · X2<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 197 | `LateSideHairX3` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · X3<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 198 | `LateSideHairX4` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · X4<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 199 | `LateSideHairX5` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · X5<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 200 | `LateSideHairXBS` | -1 / 0 / 1 | Belum terbukti · 0 | Rambut samping belakang | Uji setelah putaran kepala. `AngleX`, `AngleZ` |
| 201 | `LateSideHairY1` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · Y1<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 202 | `LateSideHairY2` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · Y2<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 203 | `LateSideHairY3` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · Y3<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 204 | `LateSideHairY4` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · Y4<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 205 | `LateSideHairY5` | -1 / 0 / 1 | Fisika · 0 | Rambut samping belakang · Y5<br>← `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` (100%) | Tanpa respons terukur. Uji setelah putaran kepala. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 206 | `LateSideHairYbs` | -1 / 0 / 1 | Belum terbukti · 0 | Rambut samping belakang | Uji setelah putaran kepala. `AngleX`, `AngleZ` |
| 207 | `LateHairZ` | -30 / 0 / 30 | Fisika · G 36/36 | Rambut belakang · Z<br>← `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleZ` |
| 208 | `LateHairX1` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · X1<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleX`, `AngleZ` |
| 209 | `LateHairX2` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · X2<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleX`, `AngleZ` |
| 210 | `LateHairX3` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · X3<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleX`, `AngleZ` |
| 211 | `LateHairX4` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · X4<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleX`, `AngleZ` |
| 212 | `LateHairX5` | -1 / 0 / 1 | Fisika · G 24/24 | Rambut belakang · X5<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Ikuti perubahan arah kepala. Via `AngleX`, `AngleZ` |
| 213 | `LateHairY1` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · Y1<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Ikuti perubahan arah kepala. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 214 | `LateHairY2` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · Y2<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Ikuti perubahan arah kepala. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 215 | `LateHairY3` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · Y3<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Ikuti perubahan arah kepala. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 216 | `LateHairY4` | -1 / 0 / 1 | Fisika · G 26/26 | Rambut belakang · Y4<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Ikuti perubahan arah kepala. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 217 | `LateHairY5` | -1 / 0 / 1 | Fisika · 0 | Rambut belakang · Y5<br>← `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` (100%) | Tanpa respons terukur. Ikuti perubahan arah kepala. Via `ParamBreath`, `AngleY`, `Clothes2`, `LeanInput` |
| 218 | `ShortPonytailX1` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · X1<br>← `AngleX`, `AngleZ` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `AngleX`, `AngleZ` |
| 219 | `ShortPonytailX2` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · X2<br>← `AngleX`, `AngleZ` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `AngleX`, `AngleZ` |
| 220 | `ShortPonytailXBS` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek<br>← `AngleX`, `AngleZ` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `AngleX`, `AngleZ` |
| 221 | `ShortPonytailXBS2` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · 2<br>← `AngleX`, `AngleZ` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `AngleX`, `AngleZ` |
| 222 | `ShortPonytailY` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · Y<br>← `ParamBreath`, `AngleY`, `Clothes1` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `ParamBreath`, `AngleY`, `Clothes1` |
| 223 | `ShortPonytailY2` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · Y2<br>← `ParamBreath`, `AngleY`, `Clothes1` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `ParamBreath`, `AngleY`, `Clothes1` |
| 224 | `ShortPonytailYBS` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek<br>← `ParamBreath`, `AngleY`, `Clothes1` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `ParamBreath`, `AngleY`, `Clothes1` |
| 225 | `ShortPonytailYBS2` | -1 / 0 / 1 | Fisika · 0 | Kuncir pendek · 2<br>← `ParamBreath`, `AngleY`, `Clothes1` (100%) | Tanpa respons terukur. Uji sesudah anggukan. Via `ParamBreath`, `AngleY`, `Clothes1` |

<a id="grup-11"></a>

## Lengan, manset dan pita

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 226 | `Divider9` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 227 | `Param35` | -1 / 0 / 1 | Fisika · 0 | Respons gabungan sakelar tangan<br>← `Movement1`, `Movement2`, `Movement3` (100%) | Tanpa respons terukur. Pantau saat pose berganti. Via `Movement1`, `Movement2`, `Movement3` |
| 228 | `Param44` | -1 / 0 / 1 | Fisika · G 33/35 | Putaran lengan kiri<br>← `ParamBodyAngleZ` (100%) | Mengimbangi gerak torso. Via `PositionZ`, `PositionX` |
| 229 | `LArm` | -1 / 0 / 1 | Fisika · G 55/58 | Gerak lengan atas kiri<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (60%) | Bahu mengikuti badan. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 230 | `LForearm` | -1 / 0 / 1 | Fisika · G 56/59 | Gerak lengan bawah kiri<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Ayunan setelah mengubah tumpuan. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 231 | `LWrist` | -1 / 0 / 1 | Fisika · G 14/15 | Gerak lanjutan pergelangan kiri<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah lengan berhenti. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 232 | `LHand` | -1 / 0 / 1 | Fisika · G 9/9 | Gerak jari kiri<br>← `PositionX`, `PositionY` (100%) | Periksa saat badan bergeser. Via `PositionX`, `PositionY` |
| 233 | `LHand2` | -1 / 0 / 1 | Fisika · G 8/8 | Gerak jari kiri · 2<br>← `PositionX`, `PositionY` (100%) | Periksa saat badan bergeser. Via `PositionX`, `PositionY` |
| 234 | `LSleeveX1` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · X1<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 235 | `LSleeveX2` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · X2<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 236 | `LSleeveX3` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · X3<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 237 | `LSleeveY` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · Y<br>← `ParamBreath`, `PositionY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY` |
| 238 | `LSleeveY2` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · Y2<br>← `ParamBreath`, `PositionY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY` |
| 239 | `LSleeveY3` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kiri · Y3<br>← `ParamBreath`, `PositionY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY` |
| 240 | `LRibbonX1` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kiri · X1<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 241 | `LRibbonX2` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kiri · X2<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 242 | `LRibbonX3` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kiri · X3<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 243 | `LRibbonX4` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kiri · X4<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 244 | `LRibbonY1` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kiri · Y1 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 245 | `LRibbonY2` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kiri · Y2 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 246 | `LRibbonY3` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kiri · Y3 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 247 | `LRibbonY4` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kiri · Y4 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 248 | `Divider10` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 249 | `Param25` | -1 / 0 / 1 | Fisika · G 6/6 | Putaran tangan kanan<br>← `ParamBodyAngleZ` (100%) | Mengikuti kemiringan torso. Via `PositionZ`, `PositionX` |
| 250 | `RArm` | -1 / 0 / 1 | Fisika · G 32/32 | Gerak lengan atas kanan<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (60%) | Bahu mengikuti badan. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 251 | `RForearm` | -1 / 0 / 1 | Fisika · G 32/32 | Gerak lengan bawah kanan<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Ayunan setelah mengubah tumpuan. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 252 | `RWrist` | -1 / 0 / 1 | Fisika · G 12/12 | Gerak lanjutan pergelangan kanan<br>← `PositionY`, `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah lengan berhenti. Via `PositionY`, `ParamBreath`, `PositionX`, `PositionZ` |
| 253 | `RHand` | -1 / 0 / 1 | Fisika · G 12/12 | Gerak jari kanan<br>← `PositionX`, `PositionY` (100%) | Periksa saat badan bergeser. Via `PositionX`, `PositionY` |
| 254 | `RHand2` | -1 / 0 / 1 | Fisika · G 10/10 | Gerak jari kanan · 2<br>← `PositionX`, `PositionY` (100%) | Periksa saat badan bergeser. Via `PositionX`, `PositionY` |
| 255 | `RSleeveX1` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · X1<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 256 | `RSleeveX2` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · X2<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 257 | `RSleeveX3` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · X3<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionX`, `PositionZ` |
| 258 | `RSleeveX4` | -1 / 0 / 1 | Belum terbukti · 0 | Kain lengan kanan · X4 | Periksa lipatan dekat manset. `PositionX`, `PositionY` |
| 259 | `RSleeveY1` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · Y1<br>← `ParamBreath`, `ParamBodyAngleY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 260 | `RSleeveY2` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · Y2<br>← `ParamBreath`, `ParamBodyAngleY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 261 | `RSleeveY3` | -1 / 0 / 1 | Fisika · G 9/9 | Kain lengan kanan · Y3<br>← `ParamBreath`, `ParamBodyAngleY` (100%) | Periksa lipatan dekat manset. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 262 | `RRibbonX1` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kanan · X1<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 263 | `RRibbonX2` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kanan · X2<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 264 | `RRibbonX3` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kanan · X3<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 265 | `RRibbonX4` | -1 / 0 / 1 | Fisika · 0 | Pita lengan kanan · X4<br>← `ParamBodyAngleX`, `PositionY`, `PositionZ` (100%) | Tanpa respons terukur. Periksa saat lengan berayun. Via `PositionX`, `PositionY`, `PositionZ` |
| 266 | `RRibbonY1` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kanan · Y1 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 267 | `RRibbonY2` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kanan · Y2 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 268 | `RRibbonY3` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kanan · Y3 | Periksa saat lengan berayun. `PositionX`, `PositionY` |
| 269 | `RRibbonY4` | -1 / 0 / 1 | Belum terbukti · 0 | Pita lengan kanan · Y4 | Periksa saat lengan berayun. `PositionX`, `PositionY` |

<a id="grup-12"></a>

## Gerak dada

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 270 | `Divider18` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 271 | `ChestX1` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · X1<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `PositionX`, `PositionZ` |
| 272 | `ChestX2` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · X2<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `PositionX`, `PositionZ` |
| 273 | `ChestX3` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · X3<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `PositionX`, `PositionZ` |
| 274 | `ChestXBS` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `PositionX`, `PositionZ` |
| 275 | `ChestY1` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · Y1<br>← `ParamBreath`, `PositionY`, `LeanInput` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 276 | `ChestY2` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · Y2<br>← `ParamBreath`, `PositionY`, `LeanInput` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 277 | `ChestY3` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · Y3<br>← `ParamBreath`, `PositionY`, `LeanInput` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `ParamBreath`, `PositionY`, `LeanInput` |
| 278 | `ChestY4` | -1 / 0 / 1 | Fisika · G 27/29 | Respons bagian dada · Y4<br>← `PositionY`, `LeanInput` (100%) | Periksa setelah berganti tumpuan dan bernapas. Via `PositionY`, `LeanInput` |

<a id="grup-13"></a>

## Hiasan kepala

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 279 | `Divider12` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 280 | `Shine` | -1 / -1 / 1 | Fisika · 0 | Kilau aksesori<br>← `ParamBreath` (100%) | Tanpa respons terukur. Periksa saat napas berubah. Via `ParamBreath` |
| 281 | `ShineX` | -1 / 0 / 1 | Fisika · 0 | Putaran kilau · X<br>← `ParamBreath` (100%) | Tanpa respons terukur. Periksa saat napas berubah. Via `ParamBreath` |
| 282 | `ShineBIG` | -1 / 0 / 1 | Fisika · 0 | Ukuran kilau<br>← `ParamBreath` (100%) | Tanpa respons terukur. Periksa saat napas berubah. Via `ParamBreath` |
| 283 | `Hat_XA` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · XA<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Memantul saat anggukan. Via `AngleX`, `AngleZ` |
| 284 | `Hat_XB` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · XB<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Memantul saat anggukan. Via `AngleX`, `AngleZ` |
| 285 | `Hat_XC` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · XC<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Memantul saat anggukan. Via `AngleX`, `AngleZ` |
| 286 | `Hat_YA` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · YA<br>← `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Memantul saat anggukan. Via `AngleY`, `Clothes2`, `LeanInput` |
| 287 | `Hat_YB` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · YB<br>← `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Memantul saat anggukan. Via `AngleY`, `Clothes2`, `LeanInput` |
| 288 | `Hat_YC` | -1 / 0 / 1 | Fisika · G 1/1 | Penutup kepala · YC<br>← `ParamAngleY`, `Clothes2`, `LeanInput` (100%) | Memantul saat anggukan. Via `AngleY`, `Clothes2`, `LeanInput` |
| 289 | `RBowX8` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X8<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 290 | `RBowX5` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X5<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 291 | `RBowX6` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X6<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 292 | `RBowX7` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X7<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 293 | `RBowX1` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X1<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 294 | `RBowX2` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X2<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 295 | `RBowX3` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X3<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 296 | `RBowX4` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kanan · X4<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 297 | `LBowX1` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kiri · X1<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 298 | `LowX2` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kiri · X2<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 299 | `LBowX3` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kiri · X3<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 300 | `LBowX4` | -1 / 0 / 1 | Fisika · 0 | Ornamen kepala kiri · X4<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti kepala saat menoleh. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 301 | `RJewelry1` | -1 / 0 / 1 | Fisika · 0 | Anting kanan · 1<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 302 | `RJewelry2` | -1 / 0 / 1 | Fisika · 0 | Anting kanan · 2<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 303 | `RJewelry3` | -1 / 0 / 1 | Fisika · 0 | Anting kanan · 3<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 304 | `LJewelry1` | -1 / 0 / 1 | Fisika · G 9/9 | Anting kiri · 1<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 305 | `LJewelry2` | -1 / 0 / 1 | Fisika · G 7/7 | Anting kiri · 2<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 306 | `LJewelry3` | -1 / 0 / 1 | Fisika · G 5/5 | Anting kiri · 3<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Ayunan sisa setelah menoleh. Via `AngleX`, `AngleY`, `AngleZ` |
| 307 | `Divider23` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 308 | `ribbonX1` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X1<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 309 | `ribbonX2` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X2<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 310 | `ribbonX3` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X3<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 311 | `ribbonX4` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X4<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 312 | `ribbonY1` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y1<br>← `ParamAngleY`, `ParamBreath` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY`, `ParamBreath` |
| 313 | `ribbonY2` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y2<br>← `ParamAngleY`, `ParamBreath` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY`, `ParamBreath` |
| 314 | `ribbonY3` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y3<br>← `ParamAngleY`, `ParamBreath` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY`, `ParamBreath` |
| 315 | `ribbonY4` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y4<br>← `ParamAngleY`, `ParamBreath` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY`, `ParamBreath` |
| 316 | `ribbonX5` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X5<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 317 | `ribbonX7` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X7<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 318 | `ribbonX6` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · X6<br>← `ParamAngleX`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleX`, `AngleZ` |
| 319 | `ribbonY5` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y5<br>← `ParamAngleY` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY` |
| 320 | `ribbonY6` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y6<br>← `ParamAngleY` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY` |
| 321 | `ribbonY7` | -1 / 0 / 1 | Fisika · 0 | Pita kepala · Y7<br>← `ParamAngleY` (100%) | Tanpa respons terukur. Mengikuti perubahan sudut kepala. Via `AngleY` |
| 322 | `Hat2pha` | -1 / 0 / 1 | Fisika · 0 | Ujung penutup kepala · A<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti gerak kepala. Via `AngleX`, `AngleY`, `AngleZ` |
| 323 | `Hat2phB` | -1 / 0 / 1 | Fisika · 0 | Ujung penutup kepala · B<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti gerak kepala. Via `AngleX`, `AngleY`, `AngleZ` |
| 324 | `Hat2phC` | -1 / 0 / 1 | Fisika · 0 | Ujung penutup kepala · C<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti gerak kepala. Via `AngleX`, `AngleY`, `AngleZ` |
| 325 | `Hat2phD` | -1 / 0 / 1 | Fisika · 0 | Ujung penutup kepala · D<br>← `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Tanpa respons terukur. Mengikuti gerak kepala. Via `AngleX`, `AngleY`, `AngleZ` |

<a id="grup-14"></a>

## Rok

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 326 | `Divider20` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 327 | `SkirtX1` | -1 / 0 / 1 | Fisika · G 79/85 | Kain rok · X1<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah badan bergeser. Via `PositionX`, `PositionZ` |
| 328 | `SkirtX2` | -1 / 0 / 1 | Fisika · G 79/85 | Kain rok · X2<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah badan bergeser. Via `PositionX`, `PositionZ` |
| 329 | `SkirtX3` | -1 / 0 / 1 | Fisika · G 79/85 | Kain rok · X3<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah badan bergeser. Via `PositionX`, `PositionZ` |
| 330 | `SkirtX4` | -1 / 0 / 1 | Fisika · G 31/35 | Kain rok · X4<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa setelah badan bergeser. Via `PositionX`, `PositionZ` |
| 331 | `SkirtSpecial` | -1 / 0 / 1 | Fisika · G 31/35 | Koreksi khusus rok<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa siluet saat panggul berputar. Via `PositionX`, `PositionZ` |
| 332 | `SkirtSpecial2` | -1 / 0 / 1 | Fisika · G 79/85 | Koreksi khusus rok · 2<br>← `HipAngleX`, `ParamBodyAngleZ` (100%) | Periksa siluet saat panggul berputar. Via `PositionX`, `PositionZ` |
| 333 | `SkirtY` | -1 / 0 / 1 | Fisika · G 31/35 | Kain rok · Y<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 334 | `SkirtY2` | -1 / 0 / 1 | Fisika · G 31/35 | Kain rok · Y2<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 335 | `SkirtY3` | -1 / 0 / 1 | Fisika · G 31/35 | Kain rok · Y3<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 336 | `SkirtY4` | -1 / 0 / 1 | Fisika · G 31/35 | Kain rok · Y4<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 337 | `SkirtY5` | -1 / 0 / 1 | Fisika · 0 | Kain rok · Y5<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Tanpa respons terukur. Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 338 | `SkirtYBS` | -1 / 0 / 1 | Fisika · 0 | Kain rok<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (30%) | Tanpa respons terukur. Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 339 | `SkirtY6` | -1 / 0 / 1 | Fisika · G 48/50 | Kain rok · Y6<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 340 | `SkirtY7` | -1 / 0 / 1 | Fisika · G 48/50 | Kain rok · Y7<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 341 | `SkirtY9` | -1 / 0 / 1 | Fisika · G 48/50 | Kain rok · Y9<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 342 | `SkirtY8` | -1 / 0 / 1 | Fisika · 0 | Kain rok · Y8<br>← `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` (100%) | Tanpa respons terukur. Periksa setelah badan bergeser. Via `PositionY`, `ParamBreath`, `LeanInput`, `Clothes1` |
| 343 | `SkirtLayerX1` | -1 / 0 / 1 | Fisika · G 8/8 | Lapisan rok · X1<br>← `HipAngleX` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 344 | `SkirtLayerX2` | -1 / 0 / 1 | Fisika · G 8/8 | Lapisan rok · X2<br>← `HipAngleX` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 345 | `SkirtLayerX3` | -1 / 0 / 1 | Fisika · G 4/4 | Lapisan rok · X3<br>← `HipAngleX` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 346 | `SkirtLayerX4` | -1 / 0 / 1 | Fisika · G 54/56 | Lapisan rok · X4<br>← `HipAngleX` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 347 | `SkirtLayerX5` | -1 / 0 / 1 | Fisika · G 26/26 | Lapisan rok · X5<br>← `HipAngleX` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 348 | `SkirtLayerX6` | -1 / 0 / 1 | Fisika · 0 | Lapisan rok · X6<br>← `HipAngleX` (100%) | Tanpa respons terukur. Periksa tumpang tindih saat berpindah tumpuan. Via `PositionX`, `PositionZ` |
| 349 | `SkirtLayerY1` | -1 / 0 / 1 | Fisika · G 8/8 | Lapisan rok · Y1<br>← `HipAngleY` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionY`, `ParamBreath` |
| 350 | `SkirtLayerY2` | -1 / 0 / 1 | Fisika · G 8/8 | Lapisan rok · Y2<br>← `HipAngleY` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionY`, `ParamBreath` |
| 351 | `SkirtLayerY3` | -1 / 0 / 1 | Fisika · G 4/4 | Lapisan rok · Y3<br>← `HipAngleY` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionY`, `ParamBreath` |
| 352 | `SkirtLayerY4` | -1 / 0 / 1 | Fisika · G 50/52 | Lapisan rok · Y4<br>← `HipAngleY` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionY`, `ParamBreath` |
| 353 | `SkirtLayerY5` | -1 / 0 / 1 | Fisika · G 27/29 | Lapisan rok · Y5<br>← `HipAngleY` (100%) | Periksa tumpang tindih saat berpindah tumpuan. Via `PositionY`, `ParamBreath` |
| 354 | `SkirtLayerY6` | -1 / 0 / 1 | Belum terbukti · 0 | Lapisan rok · Y6 | Periksa tumpang tindih saat berpindah tumpuan. `PositionX`, `PositionY` |

<a id="grup-15"></a>

## Atasan dan renda

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 355 | `Divider14` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 356 | `LaceRX` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kanan · X<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 357 | `LaceRX2` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kanan · X2<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 358 | `LaceRX3` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kanan · X3<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 359 | `LaceLX1` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kiri · X1<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 360 | `LaceLX2` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kiri · X2<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 361 | `LaceLX3` | -1 / 0 / 1 | Fisika · G 20/23 | Renda atasan kiri · X3<br>← `ParamBodyAngleX`, `PositionY`, `ParamBodyAngleZ`, `LeanInput` (100%) | Mengikuti torso saat membungkuk. Via `PositionX`, `PositionY`, `PositionZ`, `LeanInput` |
| 362 | `LaceX1` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · X1<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Mengikuti torso saat bergerak. Via `PositionX`, `PositionZ` |
| 363 | `LaceX2` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · X2<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Mengikuti torso saat bergerak. Via `PositionX`, `PositionZ` |
| 364 | `LaceX3` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · X3<br>← `ParamBodyAngleX`, `ParamBodyAngleZ` (100%) | Mengikuti torso saat bergerak. Via `PositionX`, `PositionZ` |
| 365 | `LaceY1` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · Y1<br>← `ParamBodyAngleY` (100%) | Mengikuti torso saat bergerak. Via `PositionY`, `ParamBreath`, `LeanInput` |
| 366 | `LaceY2` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · Y2<br>← `ParamBodyAngleY` (100%) | Mengikuti torso saat bergerak. Via `PositionY`, `ParamBreath`, `LeanInput` |
| 367 | `LaceY3` | -1 / 0 / 1 | Fisika · G 18/36 | Pita atasan · Y3<br>← `ParamBodyAngleY` (100%) | Mengikuti torso saat bergerak. Via `PositionY`, `ParamBreath`, `LeanInput` |

<a id="grup-16"></a>

## Telinga

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 368 | `Divider13` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 369 | `LControl` | -1 / 0 / 1 | Fisika · G 6/6 | Respons telinga terhadap alis kanan<br>← `ParamBrowRY` (100%) | Reaksi saat salah satu alis terangkat. Via `ParamBrowRY` |
| 370 | `RFlip` | -1 / 0 / 1 | Fisika · G 3/3 | Koreksi telinga horizontal kanan<br>← `ParamAngleX` (100%) | Mengikuti arah kepala. Via `AngleX` |
| 371 | `RFlip2` | -1 / 0 / 1 | Fisika · G 3/3 | Koreksi telinga vertikal kanan · 2<br>← `ParamAngleY`, `LControl` (100%) | Mengikuti anggukan. Via `AngleY`, `ParamBrowRY` |
| 372 | `LEar1` | -1 / 0 / 1 | Fisika · G 6/6 | Gerak lanjutan telinga kiri · 1<br>← `LControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowRY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` |
| 373 | `LEar2` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak lanjutan telinga kiri · 2<br>← `LControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowRY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` |
| 374 | `LEar3` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak lanjutan telinga kiri · 3<br>← `LControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowRY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeROpen` |
| 375 | `RControl` | -1 / 0 / 1 | Fisika · G 6/6 | Respons telinga terhadap alis kiri<br>← `ParamBrowLY` (100%) | Reaksi saat salah satu alis terangkat. Via `ParamBrowLY` |
| 376 | `LFlip` | -1 / 0 / 1 | Fisika · G 3/3 | Koreksi telinga horizontal kiri<br>← `ParamAngleX` (100%) | Mengikuti arah kepala. Via `AngleX` |
| 377 | `LFlip2` | -1 / 0 / 1 | Fisika · G 3/3 | Koreksi telinga vertikal kiri · 2<br>← `ParamAngleY`, `RControl` (100%) | Mengikuti anggukan. Via `AngleY`, `ParamBrowLY` |
| 378 | `REar1` | -1 / 0 / 1 | Fisika · G 6/6 | Gerak lanjutan telinga kanan · 1<br>← `RControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowLY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` |
| 379 | `REar2` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak lanjutan telinga kanan · 2<br>← `RControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowLY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` |
| 380 | `REar3` | -1 / 0 / 1 | Fisika · G 5/5 | Gerak lanjutan telinga kanan · 3<br>← `RControl`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` (100%) | Aksen setelah menoleh atau berkedip. Via `ParamBrowLY`, `AngleX`, `AngleY`, `AngleZ`, `ParamBreath`, `ParamEyeLOpen` |

<a id="grup-17"></a>

## Ikon dan efek khusus

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 381 | `Divider33` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 382 | `Param11` | 0 / 0 / 8 | Langsung · G 8/8 · M2 | Fase delapan ruas ikon pemuatan | Pakai langkah bulat 0–7 lalu ulang; klip IDLE menyentuh 8 sebelum reset. `key8` |
| 383 | `MicroGlows` | 0 / 0 / 1 | Belum terbukti · 0 | Cahaya mikrofon | Lewati. Belum ada pasangan yang terbukti |
| 384 | `SweatBurst1` | 0 / 0 / 1 | Langsung · G 3/3 · M1 | Gerak gugus keringat pertama | Jalankan satu siklus setelah sakelar menyala. `key13`, `SweatBurst2` |
| 385 | `SweatBurst2` | 0 / 0 / 1 | Langsung · O 3/3 · M1 | Sakelar tampil gugus keringat pertama | Aktifkan sebentar saat gugus bergerak. `key13`, `SweatBurst1` |
| 386 | `SweatBurst3` | 0 / 0 / 1 | Langsung · G 3/3 · M1 | Gerak gugus keringat kedua | Jalankan satu siklus setelah sakelar menyala. `key13`, `SweatBurst4` |
| 387 | `SweatBurst4` | 0 / 0 / 1 | Langsung · O 3/3 · M1 | Sakelar tampil gugus keringat kedua | Aktifkan sebentar saat gugus bergerak. `key13`, `SweatBurst3` |
| 388 | `SweatBurst5` | 0 / 0 / 1 | Belum terbukti · 0 | Gerak keringat ketiga · 5 | Coba gugus pertama sebagai pengganti. `key13`, `SweatBurst1`, `SweatBurst2` |
| 389 | `SweatBurst6` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar keringat ketiga · 6 | Coba gugus kedua sebagai pengganti. `key13`, `SweatBurst3`, `SweatBurst4` |
| 390 | `Sweat1` | 0 / 0 / 1 | Belum terbukti · 0 | Aliran keringat · 1 | Gunakan gugus keringat yang terukur. `key13`, `SweatBurst1`, `SweatBurst2` |
| 391 | `Sweat2` | 0 / 0 / 1 | Belum terbukti · 0 | Aliran keringat · 2 | Gunakan gugus keringat yang terukur. `key13`, `SweatBurst1`, `SweatBurst2` |
| 392 | `WingOpenClose` | -1 / 0 / 1 | Belum terbukti · 0 | Buka atau tutup sayap | Belum ada sayap yang terbukti bergerak. `WingSpread` |
| 393 | `WingSpread` | -1 / 0 / 1 | Belum terbukti · 0 | Rentang sayap | Pasangan untuk eksperimen saja. `WingOpenClose` |
| 394 | `FeatherPhysics1` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak bulu sayap · 1 | Pasangan untuk eksperimen saja. `WingSpread` |
| 395 | `FeatherPhysics2` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak bulu sayap · 2 | Pasangan untuk eksperimen saja. `WingSpread` |
| 396 | `WingRotation` | -1 / 0 / 1 | Belum terbukti · 0 | Putaran sayap | Pasangan untuk eksperimen saja. `WingSpread` |
| 397 | `WingOpenClose2` | -1 / 0 / 1 | Belum terbukti · 0 | Buka atau tutup sayap · 2 | Belum ada sayap yang terbukti bergerak. `WingSpread2` |
| 398 | `WingSpread2` | -1 / 0 / 1 | Belum terbukti · 0 | Rentang sayap · 2 | Pasangan untuk eksperimen saja. `WingOpenClose2` |
| 399 | `FeatherPhysics3` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak bulu sayap · 3 | Pasangan untuk eksperimen saja. `WingSpread2` |
| 400 | `FeatherPhysics4` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak bulu sayap · 4 | Pasangan untuk eksperimen saja. `WingSpread2` |
| 401 | `WingRotation2` | -1 / 0 / 1 | Belum terbukti · 0 | Putaran sayap · 2 | Pasangan untuk eksperimen saja. `WingSpread2` |
| 402 | `Param140` | 0 / 0 / 1 | Belum terbukti · 0 | Label pemuatan; tidak menggerakkan ikon pada uji ini | Untuk putaran gunakan pasangan terukur. `key8`, `Param11` |
| 403 | `Param137` | 0 / 0 / 1 | Belum terbukti · 0 | Bulu berdiri | Alternatif kaget. `AngleY`, `ParamEyeLOpen`, `ParamEyeROpen` |
| 404 | `Param139` | 0 / 0 / 1 | Belum terbukti · 0 | Gerak bulu berdiri | Alternatif kaget. `AngleY`, `ParamEyeLOpen`, `ParamEyeROpen` |
| 405 | `Param138` | -1 / 0 / 1 | Belum terbukti · 0 | Getaran badan | Alternatif goyangan. `PositionZ`, `AngleZ` |
| 406 | `SHOCKEYE` | -1 / 0 / 1 | Belum terbukti · 0 | Mata terkejut · E | Alternatif kaget. `ParamEyeLOpen`, `ParamEyeROpen` |
| 407 | `Param135` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak hati naik turun | Untuk mata hati ikuti aturan afinitas. `key4`, `key7` |
| 408 | `Param6` | -1 / 0 / 1 | Belum terbukti · 0 | Pantulan hati 1 | Untuk mata hati ikuti aturan afinitas. `key4`, `key7` |
| 409 | `Param7` | -1 / 0 / 1 | Belum terbukti · 0 | Pantulan hati 2 | Untuk mata hati ikuti aturan afinitas. `key4`, `key7` |
| 410 | `Param132` | -1 / 0 / 1 | Belum terbukti · 0 | Kilau air mata A | Alternatif tangis. `key2`, `Param31` |
| 411 | `Param133` | -1 / 0 / 1 | Belum terbukti · 0 | Kilau air mata B | Alternatif tangis. `key2`, `Param31` |
| 412 | `Angry` | 0 / 0 / 1 | Belum terbukti · 0 | Tanda marah | Alternatif kesal. `key1`, `ParamBrowLY`, `ParamBrowRY` |
| 413 | `Param136` | 0 / 0 / 1 | Belum terbukti · 0 | Efek uang | Lewati. Belum ada pasangan yang terbukti |
| 414 | `Angry2` | 0 / 0 / 1 | Belum terbukti · 0 | Tanda marah · 2 | Alternatif kesal. `key1`, `ParamBrowLY`, `ParamBrowRY` |
| 415 | `Angry3` | 0 / 0 / 1 | Belum terbukti · 0 | Tanda marah · 3 | Alternatif kesal. `key1`, `ParamBrowLY`, `ParamBrowRY` |
| 416 | `AniEyerolling` | 0 / 0 / 30 | Belum terbukti · 0 | Label mata spiral; putarannya belum terbukti | Untuk pola spiral gunakan key3; beri oleng kepala. `key3`, `AngleZ` |
| 417 | `Ani1` | -1 / -1 / 1 | Belum terbukti · 0 | Sakelar atau fase animasi umum · 1 | Lewati. Belum ada pasangan yang terbukti |
| 418 | `SWITCHA` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar atau fase animasi umum · A | Lewati. Belum ada pasangan yang terbukti |
| 419 | `Ani2` | -1 / 0 / 1 | Belum terbukti · 0 | Sakelar atau fase animasi umum · 2 | Lewati. Belum ada pasangan yang terbukti |
| 420 | `Param141` | 0 / 0 / 1 | Belum terbukti · 0 | Kilatan cahaya 1 | Untuk kilau mata coba. `Startwinkle` |
| 421 | `Param142` | 0 / 0 / 1 | Belum terbukti · 0 | Kilatan cahaya 2 | Untuk kilau mata coba. `Startwinkle` |
| 422 | `Divider24` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 423 | `F1Anikey` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar bunga 1 | Pasangan untuk eksperimen saja. `LittleFlower1`, `LittleFlower2` |
| 424 | `F2Anikey` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar bunga 2 | Pasangan untuk eksperimen saja. `LittleFlower3`, `LittleFlower4` |
| 425 | `F3Anikey` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar bunga 3 | Pasangan untuk eksperimen saja. `LittleFlower5`, `LittleFlower6` |
| 426 | `Colorflicker5` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas titik cahaya mata · 1 | Untuk sorot mata coba. `Param32`, `key2` |
| 427 | `Glintshift5` | 0 / 0 / 1 | Belum terbukti · 0 | Perpindahan titik cahaya mata · 1 | Untuk sorot mata coba. `Param32`, `key2` |
| 428 | `Colorflicker6` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas titik cahaya mata · 2 | Untuk sorot mata coba. `Param32`, `key2` |
| 429 | `Glintshift6` | 0 / 0 / 1 | Belum terbukti · 0 | Perpindahan titik cahaya mata · 2 | Untuk sorot mata coba. `Param32`, `key2` |
| 430 | `Colorflicker7` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas titik cahaya mata · 3 | Untuk sorot mata coba. `Param32`, `key2` |
| 431 | `Glintshift8` | 0 / 0 / 1 | Belum terbukti · 0 | Perpindahan titik cahaya mata · 3 | Untuk sorot mata coba. `Param32`, `key2` |
| 432 | `Colorflicker8` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas titik cahaya mata · 4 | Untuk sorot mata coba. `Param32`, `key2` |
| 433 | `Glintshift7` | 0 / 0 / 1 | Belum terbukti · 0 | Perpindahan titik cahaya mata · 4 | Untuk sorot mata coba. `Param32`, `key2` |
| 434 | `Divider25` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 435 | `LittleFlower1` | 0 / 0 / 1 | Belum terbukti · 0 | Bunga jatuh · 1 | Uji bersama sakelar bunga. `F1Anikey`, `LittleFlower2` |
| 436 | `LittleFlower2` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas bunga · 1 | Uji bersama sakelar bunga. `F1Anikey`, `LittleFlower1` |
| 437 | `LittleFlower9` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak lateral bunga · 9 | Uji bersama sakelar bunga. `F1Anikey` |
| 438 | `LittleFlower3` | 0 / 0 / 1 | Belum terbukti · 0 | Bunga jatuh · 2 | Uji bersama sakelar bunga. `F2Anikey`, `LittleFlower4` |
| 439 | `LittleFlower4` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas bunga · 2 | Uji bersama sakelar bunga. `F2Anikey`, `LittleFlower3` |
| 440 | `LittleFlower10` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak lateral bunga · 10 | Uji bersama sakelar bunga. `F1Anikey` |
| 441 | `LittleFlower5` | 0 / 0 / 1 | Belum terbukti · 0 | Bunga jatuh · 3 | Uji bersama sakelar bunga. `F3Anikey`, `LittleFlower6` |
| 442 | `LittleFlower6` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas bunga · 3 | Uji bersama sakelar bunga. `F3Anikey`, `LittleFlower5` |
| 443 | `LittleFlower11` | 0 / 0 / 1 | Belum terbukti · 0 | Perubahan bentuk bunga · 11 | Uji bersama sakelar bunga. `F1Anikey` |
| 444 | `LittleFlower13` | -1 / 0 / 1 | Belum terbukti · 0 | Putaran bunga · 13 | Uji bersama sakelar bunga. `F1Anikey` |
| 445 | `LittleFlower12` | -1 / 0 / 1 | Belum terbukti · 0 | Gerak lateral bunga · 12 | Uji bersama sakelar bunga. `F1Anikey` |
| 446 | `Divider28` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 447 | `Param12` | 0 / 0 / 1 | Belum terbukti · 0 | Tanda marah 1 | Alternatif kesal. `key1`, `ParamBrowLY`, `ParamBrowRY` |
| 448 | `Param13` | 0 / 0 / 1 | Belum terbukti · 0 | Tanda marah 2 | Alternatif kesal. `key1`, `ParamBrowLY`, `ParamBrowRY` |
| 449 | `AngryMove` | 0 / 0 / 1 | Belum terbukti · 0 | Pergeseran tanda marah | Alternatif kesal. `key1`, `CheeckPuff` |
| 450 | `AngryMove3` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas tanda marah · 3 | Alternatif kesal. `key1`, `CheeckPuff` |
| 451 | `AngryMove2` | -1 / 0 / 1 | Belum terbukti · 0 | Peregangan tanda marah · 2 | Alternatif kesal. `key1`, `CheeckPuff` |
| 452 | `AngryMove4` | -1 / 0 / 1 | Belum terbukti · 0 | Peregangan tanda marah · 4 | Alternatif kesal. `key1`, `CheeckPuff` |
| 453 | `AngryMove5` | 0 / 0 / 1 | Belum terbukti · 0 | Pergeseran tanda marah · 5 | Alternatif kesal. `key1`, `CheeckPuff` |
| 454 | `AngryMove8` | 0 / 0 / 1 | Belum terbukti · 0 | Visibilitas tanda marah · 8 | Alternatif kesal. `key1`, `CheeckPuff` |
| 455 | `AngryMove6` | -1 / 0 / 1 | Belum terbukti · 0 | Peregangan tanda marah · 6 | Alternatif kesal. `key1`, `CheeckPuff` |
| 456 | `AngryMove7` | -1 / 0 / 1 | Belum terbukti · 0 | Peregangan tanda marah · 7 | Alternatif kesal. `key1`, `CheeckPuff` |

<a id="grup-18"></a>

## Kilau mata dan air mata

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 457 | `Divider16` | -1 / 0 / 1 | Pemisah · 0 | Pemisah daftar | Lewati saat menyusun animasi |
| 458 | `Divider22` | -1 / 0 / 1 | Langsung · G 2/2 · M1 | Mengubah dua mesh Part59 yang juga dipengaruhi RCry | Selidiki saat tetes kanan terlihat; kurva IDLE konstan, biarkan netral. `key2`, `RCry` |
| 459 | `Param31` | -1 / 0 / 1 | Langsung · G 6/6 · M1 | Kilau genangan air mata | Mata berkaca-kaca sebelum tetesan pertama. `key2`, `Param32` |
| 460 | `Param32` | -1 / 0 / 1 | Langsung · G 22/26 · M1 | Perubahan sorot mata | Denyut halus; respons hanya terukur saat key2 aktif. `key2`, `Param31` |
| 461 | `Param27` | -1 / 0 / 1 | Langsung · G 4/4 · M1 | Pembesaran air mata kanan | Bangun genangan sebelum jatuh. `key2`, `Param28` |
| 462 | `Param28` | 0 / 0 / 1 | Langsung · GO 2/2 · M1 | Tetes awal kanan | Mulai saat genangan mencapai puncak. `key2`, `Param27`, `RCry` |
| 463 | `RCry` | 0 / 0 / 1 | Langsung · GO 4/5 · M1 | Aliran air mata kanan | Susul tetes awal; beri jeda antarsisi. `key2`, `Param28` |
| 464 | `RCryKey` | 0 / 0 / 1 | Belum terbukti · 0 | Sakelar tetesan kanan | Pakai lapisan tangis yang terukur. `key2`, `RCry`, `LCry` |
| 465 | `RCry2` | 0 / 0 / 1 | Belum terbukti · 0 | Luapan air mata kanan · 2 | Pakai aliran yang terukur. `key2`, `RCry`, `LCry` |
| 466 | `Param29` | -1 / 0 / 1 | Langsung · G 6/6 · M1 | Pembesaran air mata kiri | Bangun genangan sebelum jatuh. `key2`, `Param30` |
| 467 | `Param30` | 0 / 0 / 1 | Langsung · GO 2/2 · M1 | Tetes awal kiri | Mulai saat genangan mencapai puncak. `key2`, `Param29`, `LCry` |
| 468 | `LCry` | 0 / 0 / 1 | Langsung · GO 4/5 · M1 | Aliran air mata kiri | Susul tetes awal; beri jeda antarsisi. `key2`, `Param30` |
| 469 | `LCryKey` | 0 / 1 / 1 | Belum terbukti · 0 | Sakelar tetesan kiri | Pakai lapisan tangis yang terukur. `key2`, `RCry`, `LCry` |
| 470 | `LCry3` | 0 / 0 / 1 | Belum terbukti · 0 | Luapan air mata kiri · 3 | Pakai aliran yang terukur. `key2`, `RCry`, `LCry` |
| 471 | `Startwinkle` | -1 / 0 / 1 | Langsung · G 4/4 · M1 | Kilau bintang pada area mata | Uji saat mata terbuka; hindari tumpukan mode mata. `EyeSmile`, `ParamEyeLOpen`, `ParamEyeROpen` |
| 472 | `Startwinkle2` | -1 / 0 / 1 | Belum terbukti · 0 | Kilau bintang kedua · 2 | Alternatif kilau pertama. `Startwinkle` |

<a id="grup-19"></a>

## Ekor dan pantulan

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 473 | `Param55` | 0 / 0 / 1 | Langsung · GO 1/1 · M2 | Pantulan 1 pada ekor | Geser fase antar kilau saat ekor terlihat. `Clothes5`, `Param56` |
| 474 | `Param56` | 0 / 0 / 1 | Langsung · GO 1/1 · M8 | Pantulan 2 pada ekor | Geser fase antar kilau saat ekor terlihat. `Clothes5`, `Param58` |
| 475 | `Param58` | 0 / 0 / 1 | Langsung · GO 1/1 · M2 | Pantulan 3 pada ekor | Geser fase antar kilau saat ekor terlihat. `Clothes5`, `Param57` |
| 476 | `Param57` | 0 / 0 / 1 | Langsung · GO 1/1 · M8 | Pantulan 4 pada ekor | Geser fase antar kilau saat ekor terlihat. `Clothes5`, `Param55` |
| 477 | `Param52` | -1 / 0 / 1 | Fisika · G 9/13 | Balikan bentuk ekor<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Periksa ketika badan berputar. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 478 | `Param_Angle_Rotation84` | -45 / 0 / 45 | Fisika · G 31/35 | Tekukan ruas ekor 0<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 479 | `Param_Angle_Rotation85` | -45 / 0 / 45 | Fisika · G 31/35 | Tekukan ruas ekor 1<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 480 | `Param_Angle_Rotation86` | -45 / 0 / 45 | Fisika · G 30/34 | Tekukan ruas ekor 2<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 481 | `Param_Angle_Rotation87` | -45 / 0 / 45 | Fisika · G 24/28 | Tekukan ruas ekor 3<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 482 | `Param_Angle_Rotation88` | -45 / 0 / 45 | Fisika · G 14/18 | Tekukan ruas ekor 4<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |
| 483 | `Param_Angle_Rotation89` | -45 / 0 / 45 | Fisika · G 1/1 | Tekukan ruas ekor 5<br>← `ParamBreath`, `ParamBodyAngleX`, `ParamBodyAngleZ`, `LeanInput`, `Clothes2` (100%) | Ayunan saat berputar; pastikan ekor tampak. Via `ParamBreath`, `PositionX`, `PositionZ`, `LeanInput`, `Clothes2` |

<a id="grup-20"></a>

## Gerak tangan dan rumput

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 484 | `Param51` | -1 / 0 / 1 | Belum terbukti · 0 | Label pembesaran rumput | Ukuran belum terukur; untuk ayunan gunakan tangan. `Movement1`, `Param42` |
| 485 | `Param45` | -1 / 0 / 1 | Fisika · G 2/2 | Lenturan tangkai rumput 1<br>← `Param42`, `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Ikuti ayunan saat Movement1 aktif. Via `Param42`, `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 486 | `Param46` | -1 / 0 / 1 | Fisika · G 2/2 | Lenturan tangkai rumput 2<br>← `Param42`, `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Ikuti ayunan saat Movement1 aktif. Via `Param42`, `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 487 | `Param47` | -1 / 0 / 1 | Fisika · G 1/1 | Lenturan tangkai rumput 3<br>← `Param42`, `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Ikuti ayunan saat Movement1 aktif. Via `Param42`, `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 488 | `Param48` | -1 / 0 / 1 | Fisika · G 1/1 | Lenturan tangkai rumput 4<br>← `Param42`, `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Ikuti ayunan saat Movement1 aktif. Via `Param42`, `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 489 | `Param49` | -1 / 0 / 1 | Fisika · G 1/1 | Lenturan tangkai rumput 5<br>← `Param42`, `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Ikuti ayunan saat Movement1 aktif. Via `Param42`, `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 490 | `Param37` | 0 / 0 / 1 | Belum terbukti · 0 | Label sakelar animasi | Gunakan sakelar pose yang terbukti. `Movement2`, `Movement3` |
| 491 | `Param38` | 0 / 0 / 1 | Belum terbukti · 0 | Label sakelar kedua tangan | Gunakan sakelar pose yang terbukti. `Movement2`, `Movement3` |
| 492 | `Param40` | 0 / 0 / 1 | Langsung · G 0/1 · M2 | Koreksi sambungan lengan telunjuk | Klip asli memakainya saat menunjuk; satu mesh berubah tetapi transparan pada semua sampel. `Movement3`, `Param41` |
| 493 | `Param36` | -1 / 0 / 1 | Langsung · G 64/67 · M5 | Rotasi pangkal lengan telunjuk atau rumput | Ubah perlahan agar jari tidak bertabrakan dengan rambut. `Param39`, `Param41` |
| 494 | `Param39` | -1 / 0 / 1 | Langsung · G 55/58 · M5 | Perspektif lengan telunjuk atau rumput | Beri jangkauan saat menunjuk. `Param36`, `Param41` |
| 495 | `Param41` | -1 / 0 / 1 | Langsung · G 51/54 · M5 | Tekukan siku telunjuk atau rumput | Positif untuk menunjuk, negatif untuk mengangkat rumput. `Param39`, `Param42` |
| 496 | `Param42` | -1 / 0 / 1 | Langsung · G 32/34 · M5 | Putaran pergelangan telunjuk atau rumput<br>→ `Param45`, `Param46`, `Param47` +2 | Ayun setelah siku terangkat; ikut menggerakkan fisika rumput. `Param41`, `Movement1` |
| 497 | `Param43` | -1 / 0 / 1 | Langsung · G 2/2 · M5 | Gerak jari telunjuk | Tekankan satu kata saat menjelaskan. `Movement3`, `Param41` |
| 498 | `Param62` | -1 / 0 / 1 | Langsung · G 32/32 · M2 | Rotasi pangkal lengan tangan terbuka | Atur jarak tangan dari pipi. `Movement2`, `Param59` |
| 499 | `Param59` | -1 / 0 / 1 | Langsung · G 32/32 · M2 | Perspektif lengan tangan terbuka | Jangkauan saat menyapa. `Movement2`, `Param60` |
| 500 | `Param60` | -1 / 0 / 1 | Langsung · G 28/28 · M2 | Tekukan siku tangan terbuka | Sekitar 0,6 untuk lambaian; mendekati 1 untuk tangan di dada. `Movement2`, `Param59`, `Param61` |
| 501 | `Param61` | -1 / 0 / 1 | Langsung · G 12/12 · M2 | Ayunan pergelangan tangan terbuka | Bolak-balik saat melambai; tidak membalik sisi telapak. `Movement2`, `Param60` |

<a id="grup-21"></a>

## Permata dan kilau

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 502 | `GemReflection` | -1 / 0 / 1 | Fisika · GOW 4/4 | Pantulan permata<br>← `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ` (100%) | Perubahan sudut torso. Via `PositionX`, `PositionY`, `ParamBreath`, `LeanInput`, `PositionZ` |
| 503 | `GemHighlightx` | -1 / 0 / 1 | Fisika · GOW 6/6 | Sorot permata dan kacamata<br>← `ParamBodyAngleX` (100%) | Periksa pantulan saat torso bergerak. Via `PositionX` |
| 504 | `GemHighlighty` | -1 / 0 / 1 | Fisika · GOW 5/6 | Sorot permata dan kacamata<br>← `ParamBodyAngleY` (100%) | Periksa pantulan saat torso bergerak. Via `PositionY`, `ParamBreath`, `LeanInput` |
| 505 | `KiraA` | -1 / 0 / 1 | Fisika · OW 4/4 | Kilatan ornamen · A<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Periksa ketika kepala berputar. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 506 | `KiraB` | -1 / 0 / 1 | Fisika · OW 4/4 | Kilatan ornamen · B<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Periksa ketika kepala berputar. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 507 | `KiraC` | -1 / 0 / 1 | Fisika · OW 4/4 | Kilatan ornamen · C<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Periksa ketika kepala berputar. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |
| 508 | `KiraD` | -1 / 0 / 1 | Fisika · OW 4/4 | Kilatan ornamen · D<br>← `ParamBreath`, `ParamAngleX`, `ParamAngleY`, `ParamAngleZ` (100%) | Periksa ketika kepala berputar. Via `ParamBreath`, `AngleX`, `AngleY`, `AngleZ` |

<a id="grup-22"></a>

## Pernapasan

| No. | ID | Min / awal / maks | Status dan bukti | Fungsi dan jalur | Kegunaan dan kombinasi |
|---:|---|---|---|---|---|
| 509 | `ParamBreath` | 0 / 0 / 1 | Langsung · OW 4/4 · V | Masukan napas ke fisika; respons langsung pada warna dan opasitas<br>→ `ParamBodyAngleY`, `HipAngleY`, `FrontHairY1` +101 | Irama idle pelan; biarkan pengatur napas aktif. `AngleY`, `PositionY` |
