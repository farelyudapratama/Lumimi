# SPECIFICATION — Motion Studio & AI Motion System

> Spesifikasi mengikat sistem motion di repo ini. Sistemnya sudah terbangun
> penuh (7 fase selesai; jalur beats + instrumen rig ditambah 2026-10-24,
> §17c–§17d) — dokumen ini menjelaskan makna setiap keputusan dan
> pagar yang tidak boleh dilanggar saat mengubah sistem motion.

## 0. Peta implementasi

```text
src/client/animation/motion-dsl.ts        Format Motion Asset + evaluator keyframe + sanitize
src/client/animation/motion-io.ts         Konversi dua arah Motion Asset ↔ .motion3.json (ekspor/impor)
src/client/animation/motion-registry.ts   Registry klip native, gerakan user, dan paket model
src/client/motion-packs/                  Paket keyframe role per sidik jari rig
src/client/animation/motion-runtime.ts    Satu-satunya pemutar animasi (scheduler + blending)
src/client/animation/motion-compiler.ts   Beat storyboard → keyframe deterministik (§17c)
src/client/animation/motion-critic.ts     Critic numerik read-only: skor + temuan (§17c)
src/client/animation/motion-probe.ts      Metrik diff piksel probe (logika murni, §17d)
src/client/engine/motion-taxonomy.ts      Klasifikasi klip .motion3.json di frontend (padanan Rust: core/src/motion_taxonomy.rs)
src/client/engine/native-clips.ts         Daftar klip native per-file + overlay alias rename
src/client/engine/role-mapping.ts         Inferensi role → parameter id milik model
src/client/agent/brain.ts                 AI Motion Director (prompt, directive, arbitrase)
static/js/motion-editor.js                UI Motion Studio (timeline, metadata, preview)
static/js/app.js                          Bridge runtime ↔ render loop ↔ state.aiPose
POST /api/motions (+ /native-alias), /api/motions/analyze, /api/motions/generate, /api/motions/validate, /api/motions/verify
GET /api/model/motions, /api/model/motion-analysis, /api/model/rig-report, /api/model/motion-taxonomy; POST /api/model/probe   (core/src/motions.rs + motion_ai.rs + motion_files.rs + motion_analysis.rs + motion_validation.rs + motion_vision.rs + motion_dsl.rs + motion_taxonomy.rs + rig_report.rs + motion_probe.rs)
```

Semua di-bundle/di-bridge lewat `window.MotionDSL / MotionRegistry /
MotionRuntime / MotionCompiler / MotionCritic / MotionProbe` + `window.__agent`
(lihat `src/client/bundle-entry.ts`).

# 1. Main Goal

User bisa membuat/mengedit motion secara visual, lalu motion itu tersedia untuk
LLM. Arsitektur akhir:

```text
USER → CHAT/LLM → AI MOTION DIRECTOR → MOTION REGISTRY → SCHEDULER → RUNTIME → LIVE2D MODEL
```

LLM TIDAK boleh memanipulasi parameter ID Live2D secara langsung — hanya
memilih semantic motion ID + properti tingkat tinggi. Runtime yang
menterjemahkan tindakan semantik menjadi animasi model.

# 2. Core Design Principle: Motion Asset

Motion Asset = definisi animasi semantik yang independent dari model.
Bisa berupa: keyframe buatan user, `.motion3.json` native, atau hasil AI.
Semuanya tampak sama bagi LLM:

```text
motion ID · description · tags · emotion compatibility · duration · intensity range · availability
```

# 3. Batas target yang boleh dipilih LLM

Di percakapan, LLM memilih aksi semantik seperti
`{"type":"motion","id":"think","intensity":0.7}`. Di Motion Studio, planner
beat juga boleh memilih param tambahan dari daftar yang disetujui user
(§17c–17d). Compiler menentukan nilai dalam range rig. ID arbitrer dan
nilai absolut bebas berada di luar kontrak LLM.

Layer semantik memakai nama field kanonik. Kosakata v1: `ax ay ex ey bodyX
bodyY bodyZ mouthForm`; **diperluas 2026-09-29** (field ekspresi, semua role
yang SUDAH dipetakan `role-mapping.ts`): `az` (tilt kepala), `browLY/browRY`
(alis naik-turun), `browLF/browRF` (bentuk alis), `smileL/smileR` (senyum
mata), `mouthOpen` (bukaan mulut). Dua kategori semantik nilai:

- **Simetris** (default): 0 = netral, ±bound = ekstrem — `az` ±30 derajat,
  sisanya ±1.
- **Deviasi-dari-default** (`NORM_DEF_FIELDS`: `smileL/smileR/mouthOpen`):
  0 = **default milik model** (pose istirahat), +1 = max, −1 = min — dipetakan
  `devToActual` (`role-mapping.ts`), bukan midpoint, supaya rig dengan default
  non-nol tidak tersenyum permanen saat track pulang ke 0. Konversi role→param
  (`rolesToParamTracks`, harness, preview) sudah def-true sejak awal dan
  otomatis benar untuk kedua kategori.

Playback (app.js): field simetris ikut jalur `applyPoseDelta`→`POSE_FIELDS`
seperti v1; field deviasi ditulis **aditif** (`targetDev` = offset dari
default model) sehingga blink/lipsync/pose framework tetap pemilik baseline —
bukan SET yang menimpanya. Capability baru `brow` (dari `caps.hasBrow` + role
map); model tanpa alis melewatkan track-nya dengan anggun.

Resolusi role → parameter ID dilakukan sistem role-mapping model
(`static/js/app.js`, lihat `MODEL-AGNOSTIC-RULES.md`). Jangan pernah berasumsi
dua model memakai parameter ID yang sama. Kedip sengaja TIDAK masuk kosakata
(`eyeLOpen/eyeROpen` milik blink updater framework).

# 4–5. UI Editor

Motion Studio = tab 🎬 (`static/js/motion-editor.js`): library + preview Live2D
realtime + timeline keyframe. Preview harus realtime: geser slider / ketik
angka / scrub playhead → model langsung berubah. Dua tingkat akses:

- **Semantic mode** (default): Head (turn X/Y, tilt Z), Eyes (look X/Y), Body
  (lean X/Y, rotation), Face (smile, mouth open, eye openness, brow bila ada),
  Energy (bounce, amplitude).
- **Advanced mode** (opsional, tidak wajib): memperlihatkan parameter rig yang
  ter-resolve. Implementasi melangkah lebih jauh: timeline bekerja pada
  **parameter mentah rig** (satu track per parameter, seperti Cubism Editor),
  dengan mode semantik 8 field tetap bisa dibuka (migrasi via
  `rolesToParamTracks` + peta role model aktif, nilai diproyeksikan ke range
  asli parameter).

# 6. Timeline

Operasi wajib: add/move/delete/duplicate keyframe, edit value & timestamp,
scrub, play/pause/stop/loop, change duration. Interpolasi smooth (linear,
ease-in, ease-out, ease-in-out) — `src/client/animation/easing.ts`. Tidak boleh
ada parameter snap mendadak kecuali user memilih stepped.

# 7. Motion File Format

```text
data/motions/<model-key>/<id>.motion.json
```

Format inti: `version, id, name, description, tags[], duration, loop,
intensity{min,max,default}, emotionCompatibility{...}, tracks[{target,
keys[{t,v,easing?}]}]`. Extensible. Field `sourceModelId` menandai motion
berbasis parameter mentah **terikat ke model asalnya**: dibuka di model lain,
parameter yang tidak ada dilewati dengan aman (track abu-abu "tidak ada di
model ini") — tidak error, tidak merusak data.

**Konversi dua arah `.motion3.json` (`motion-io.ts`, revisi 2026-09-29).**

- **Ekspor** (`toMotion3`) — unduh draft sebagai `.motion3.json` native
  (tombol ⤒ Motion Studio): track role di-resolve lewat roleMap + range model
  aktif (`rolesToParamTracks`), role tak terpetakan dilaporkan (bukan
  ditebak); easing DSL → segmen native (linear/stepped langsung, ease-* →
  bezier kontrol setara cubic-bezier CSS); `Meta` dihitung dari isi kurva.
  Metadata semantik tidak punya padanan di native — `.motion.json` tetap
  sumber kebenaran, hasil ekspor artefak turunan.
- **Impor** (`motion3ToAsset`) — klip native (tombol ⤓ di daftar, atau file
  picker) dibuka jadi draft milikmu; native asli tidak pernah ditulis ulang.
  Kurva linear/stepped 1:1; bezier bentuk ease dikenali, sisanya disubdividi
  linear; `PartOpacity` dilewati (editor belum punya track part); inverse-
  stepped diemulasi lompatan awal ruas. Gerbang `sanitize` tetap berlaku —
  durasi > 20 dtk/keyframe lebih dari 64/track dipotong DENGAN warning.

# 8. Motion Registry

```js
MotionRegistry.createRegistry()  // src/build.ts → window.MotionRegistry
register(asset) · get(id) · has(id) · list() · remove(id, source) · search({tags, emotion})
```

Registry menggabungkan tiga sumber:

1. **native** — klip `.motion3.json` milik model, **per-klip** (priority 90,
   via `registerNativeClips`; tiap entri membawa `native:{group,index}` untuk
   playback exact)
2. **user** — Motion Asset buatan Motion Studio / agent (`replaceUserMotions`)
3. **builtin** dengan `fromPack` — paket gerakan untuk rig yang cocok. SHA-256
   dihitung lokal dari buffer `.moc3` saat dimuat. Nama folder bebas. Paket
   tidak menyertakan model, tidak ditulis ke `data/`, dan mengalah pada ID
   klip native, motion user, serta preset gerak yang sudah ada saat pemuatan.
   Untuk menambah paket, ikuti `src/client/motion-packs/lumine.json`, daftarkan
   di `index.ts` sebelahnya dan tambahkan label `motionPack.<prefix>_<id>`
   ke kedua kamus. Setiap kurva berisi pasangan detik dan nilai role; titik
   netral awal dan akhir ditambahkan otomatis sebelum sanitasi.
   Field opsional `reaction` memilih pemicu di Chat: `idle`, `listen`,
   `question`, atau `return`. Setiap pemicu punya antrean acak sendiri
   (`nextReaction`), tanpa pengulangan sampai satu putaran lengkap. Hanya
   entri `fromPack` yang ikut; klip lokal dengan ID sama tidak diputar otomatis.

   Untuk paket Lumine, `lumine-eyes.json` mengatur bukaan kedua kelopak
   (`both`, dengan pengganti per sisi `left`/`right`), senyum dan aksen mata.
   Nilai kelopak −1/0/+1 berarti minimum/default/maksimum rig. Saat registrasi,
   `devToActual` mengubah kurva ke trek parameter berdasarkan role aktif dan
   range Core. ID efek tambahan hanya berlaku pada hash paket yang cocok.
   Kedip mengikuti waktu klip termasuk saat durasi mengikuti ucapan. Intensitas
   tubuh tidak mengurangi penutupan kelopak. Setelah klip selesai, framework
   kembali mengatur kedip. Trek mata hati hanya diputar jika afinitas dan
   opsi berani aktif dengan skor minimal 80 saat klip dipilih.

   `speech` menandai klip untuk balasan tanpa gerakan eksplisit. Registry
   merotasi klip yang cocok dengan emosi, tanda baca dan durasi. Bila audio
   masih panjang, `timeupdate` membuka kesempatan berikutnya setelah jeda.
   Web Speech memakai estimasi durasi untuk gestur awal saja.

   `deepseekchan.json` memakai 44 koreografi, waktu kedip dan label yang
   sama dengan paket Lumine. Profil ini menyesuaikan amplitudo dan arah
   lirikan, memetakan alis, senyum mata, serta input badan, dan memberi
   aksen seperti pipi merah. Semua pengikat parameter tambahan dibatasi
   oleh hash rig dan range aktual. Klip native tetap terdaftar terpisah.
   Bagian `extra` berisi 18 klip khusus untuk tangan, properti dan ekspresi
   DeepSeek-chan. Lihat [atlas 509 parameter rig ini](DEEPSEEK-CHAN-PARAMETER.md)
   untuk rentang, jalur fisika dan kombinasi kontrol.
   Setiap entri membawa `curves`, `eyes`, `accents` serta
   nama terjemahan sendiri. Nilai aksen adalah deviasi dari default rig.
   Daftar `stepped` memilih aksen diskret (sakelar tangan dan fase ikon
   pemuatan). Sudut sendi tetap diinterpolasi agar lengan bergerak mulus.
   Untuk `wave` dan `ta_da`, profil `palm` menentukan mesh dan sumbu lokal pergelangan.
   Renderer mencerminkan siluet tangan selama klip paket memiliki sakelar
   tangan aktif, lalu memulihkan vertex setelah setiap draw. Tekstur tetap asli.
   Pemutar melepas parameter setelah klip berakhir atau diganti. Klip khusus
   tersedia di Motion Studio dan katalog AI. `deepseek-scenes.ts` menambah
   24 klip sehingga totalnya 86 klip paket. Tiga klip (`rustle`, `firefly`,
   `yawn`) ikut antrean idle; komedi dengan properti tetap dipilih secara
   eksplisit. Gerak mata mengikuti kunang-kunang dan meniup minuman adalah
   pantomim. Katalog Director membatasi deskripsi ke 96 entri per permintaan.

   Saat motion berganti, `PoseTransition` mencampur pose terakhir dengan
   hasil scheduler yang terus bergerak sebelum `model.update()` selama
   280 ms (160 ms untuk ekspresi native). Campuran tidak ikut tersimpan
   sebagai baseline. Bukaan mulut lip-sync tetap bebas. Sakelar `stepped`
   mempertahankan nilai diskret saat sendi kembali ke posisi istirahat.
   Saat suara disiapkan, `speechReserved` menahan pemilihan klip idle
   berikutnya; gerakan tubuh dan tatapan kursor tetap aktif. `aiLock`
   untuk bicara baru aktif saat audio dimulai dan dilepas per segmen.
   Peralihan masuk/keluar memakai 420/460 ms. Klip yang menyusul tidak
   memperpendek sisa transisi.

> **Gesture bawaan aplikasi (9 gesture prosedural `GESTURE_LIBRARY`) DIHAPUS**
> (keputusan user, 2026-09-27): model Live2D tidak bisa memakainya secara
> bermakna, dan daftarnya justru memenuhi prompt LLM. Paket per rig hanya
> masuk katalog saat sidik jari cocok.

Setiap entri: `id, name, description, source, tags, duration,
emotionCompatibility, intensityRange, cooldown, priority, capabilities`.

# 9–10. Native Integration

**Discovery & adopsi (revisi 2026-09-25).** Klip native ditemukan dua jalur
yang bertemu di manifest in-memory (`buildModelSettings` app.js):

- **Deklarasi rigger** — grup di `FileReferences.Motions` model3.json.
- **Adopsi klip yatim** — `GET /api/model/motions` (core/src/motion_files.rs)
  scan disk rekursif; file `.motion3.json` yang tidak dideklarasikan masuk
  sebagai grup baru satu-klip (nama grup = stem file, bentrok → akhiran _2;
  stem yang sudah dideklarasikan dilewati — salinan `runtime/`, folder
  nested tidak menggandakan entri). Padanan persis adopsi `.exp3`; manifest
  hasil adopsi TIDAK pernah ditulis ke disk. Durasi klip dari `Meta.Duration`.

**Registrasi per-klip, bukan per-grup.** `src/client/engine/native-clips.ts`
membangun daftar klip dari manifest: id = `motion_<grup>` untuk grup bernama
ber-1 klip (paritas perilaku lama), selain itu `motion_<stem>` (+ akhiran _n
bila bentrok). Grup bernama string kosong (`""`) sah di Cubism dan klipnya
ikut didaftarkan — dulu klip di grup `""` dan di grup multi-klip tidak pernah
bisa dimainkan (hanya "acak per grup"). Runtime meneruskan `native:{group,
index}` ke `bridge.playNative`, jadi tiap klip teralamat exact.

Taxonomy (`src/client/engine/motion-taxonomy.ts`) tetap mekanisme otoritatif
penemuan/klasifikasi klip native; native clips masuk registry sebagai entri
`source:"native"`. Kalau preset user punya nama semantik yang sama, berlaku
precedence sheet (`user` > `ai`; lihat `SHEET-SYSTEM.md` aturan #3) — tidak
pernah timpan diam-diam.

**Rename via overlay alias (revisi 2026-09-29).** Nama tampilan klip native
bisa diganti tanpa menyentuh file model: overlay `data/motions/<key>/
native-aliases.json` (key = path `File` klip persis di manifest) dipakai
`buildNativeClips` saat membangun id/nama registry — `native:{group,index}`
untuk playback tetap asli, jadi alamat exact tidak bergeser. API:
`GET/POST /api/motions/native-alias`. Nama kosong = hapus alias. Sesuai
MODEL-AGNOSTIC-RULES: pelengkap manifest itu in-memory/user-data, bukan
tulis-balik ke file model.

# 11. Motion Runtime

```js
MotionRuntime.createRuntime(registry, bridge)   // window.MotionRuntime
play(id, {intensity, blendIn, blendOut, fitToMs}) · stop(id) · stopAll() · isPlaying(id) · getActive()
```

Satu pintu playback, MULTI-LAYER: N motion boleh berjalan paralel; tiap frame
runtime menghitung gabungan semua layer dan menerapkannya dalam SATU
`applyPoseDelta` + `applyParamDrive` (bridge app.js unwind-then-apply, jadi
tidak ada dua penulis per frame). Bagian lain aplikasi tidak boleh memanipulasi
state motion secara langsung — app.js men-bridge hasil evaluasi runtime ke
`state.aiPose` tiap frame (16 POSE_FIELDS, v2 ekspresi), plus delegasi
`motion_<id>` untuk klip native.

# 12. Scheduler / Prioritas

```text
100  manual user control          60  preset 'gerak'    20  idle/fidget
 90  native motion clip           40  emotion           10  breathing
 80  explicit LLM motion
```

Multi-layer (ownership per field): layer baru MENGGANTIKAN semua layer
prioritas <= miliknya (same band & di bawah — paritas cut perilaku lama) dan
BERJALAN BERSAMA layer prioritas lebih tinggi. Field/param hanya ditulis layer
prioritas tertinggi yang menganimasikannya; klaim ownership tetap berlaku walau
nilai sedang 0 (track yang melintasi nol tidak melepas kepemilikan). Cap 4
layer: play yang lebih rendah ditolak saat penuh — band sama tetap bisa
menggantikan. Konsekuensi yang diinginkan: preset 'gerak' kini menyusun DI
BAWAH `[MOTION:id]` (brain memainkan keduanya; field benturan otomatis ditekan,
sisa field seperti mata/badan tetap bergerak). Native clip tidak menyentuh
layer DSL — app.js punya guard `clipUntil` sendiri selama klip main. Cooldown
lewat registry (`canPlay`/`markPlayed`; dari LLM dihormati, manual bypass).
Watchdog 250 ms di samping rAF mencegah motion yatim mengunci parameter.

**Paritas protokol prioritas di framework (revisi 2026-09-25).** Aturan
"band sama menggantikan" juga berlaku pada antrean motion native Cubism:
`Live2DUserModel.startMotionGroup` mengizinkan replace band-sama (klip loop
`Meta.Loop` tidak pernah `isFinished` — tanpa ini satu klip mengunci semua
play sesama band), dan `Live2DUserModel.update` memanggil `updateMotion` tanpa
syarat supaya `_currentPriority` ter-reset saat antrean kosong (dulu lengket
selamanya). app.js menghentikan klip loop lewat `stopMotions()` facade saat
`clipUntil` habis — auto-idle kembali masuk.

# 13–14. Blending & Intensity

Transisi smooth (`blendIn` default 120 ms, `blendOut` 250 ms + envelope
amplitude) — jangan pernah `idle → motion → idle` tanpa blend. Parameter-drive
blending menginterpolasi dari `paramBase`. Intensity menskalakan motion
semantik (`[INTENSITY:]` clamp 0.1..1), bukan mengalikan semua parameter
 secara buta; scaling per-track dipakai bila perlu.

Stretch (`fitToMs`, dihitung `estimateSpeechMs` di brain dari panjang teks
segmen): playback `[MOTION:id]` dilar agar mengisi seluruh durasi bicara TTS —
pelambatan dibatasi 2× (`STRETCH_MAX`), sisanya menahan nilai keyframe
terakhir sampai fade. Motion tidak pernah dipercepat, loop tidak di-stretch
(sudah mengisi waktu sendiri). Blend-out (fade) boleh disela playback
prioritas lebih rendah — fade dianggap bukan "masih main"; playback utama
tetap dilindungi aturan prioritas.

# 15. Metadata Editor

Setiap motion punya panel metadata: Name, ID, Description, Tags, compatible
emotions (senang/normal/malu/sedih/…), intensity min/default/max, cooldown,
priority, loop, AI enabled.

# 16. AI Analyze Motion

`POST /api/motions/analyze` menerima representasi semantik (duration, tracks
dengan range + jumlah keyframe — `summaryForLLM`), BUKAN state internal
aplikasi. Return: description, tags, emotionCompatibility. **User harus
approve** sebelum disimpan.

# 17. AI Motion Generation

`POST /api/motions/generate` — user minta gerak dengan teks ("Buat gerakan
malu, kepala menunduk lalu melihat ke samping") → draft DSL semantik →
Preview → approval → Save → Registry → tersedia untuk LLM. Draft disanitasi
server (sanitize via `motion-dsl`, clamp bounds, id dinormalisasi).

**Model-aware (revisi 2026-09-26).** Klien mengirim `model` (folder model
aktif) + `roleMap` (peta role→paramId hasil role-mapping engine). Server
menganalisis motion milik model dari disk (`motion_analysis`) dan menyisipkan
konteks ke prompt: amplitudo teramati per role, role yang terpetakan ke param
output physics (dilarang), atau catatan "belum ada motion referensi". Tanpa
`model`/`roleMap`, prompt byte-per-byte sama seperti semula (backward compat).
Angka konteks murni engine (dari disk) — LLM hanya MENERIMA konteks, balasan
LLM tetap tanpa range, clamp server tetap `FIELD_BOUNDS`.

**Kosakata diperluas (revisi 2026-09-29).** Prompt generate, legend analyze,
dan daftar fix memuat 16 field (v1 8 field + `az/mouthOpen/smileL/smileR/
browLY/browRY/browLF/browRF`). Karena `roleMap` klien dibangun dari iterasi
`ROLE_FOR_FIELD`, konteks amplitudo per field baru ikut terisi otomatis dari
analisis disk — tanpa perubahan `motion_analysis`.

**Jalur beats (revisi 2026-10-24).** `POST /api/motions/generate` menerima
`mode:"beats"`: LLM hanya menulis storyboard beat (pose semantik + timing +
intensitas), keyframe dirakit compiler deterministik di klien lewat panel
Terima Batch. Kontrak lengkap di §17c; jalur tracks lama di atas tetap ada
sebagai fallback.

# 17a. Analisis Model & Validasi Independen (revisi 2026-09-26)

Pola dari referensi live2d-add-motion-sample-web-ui: **loop analisis →
desain → validasi independen → perbaiki sendiri → simpan**.

- **`motion_analysis`** (`core/src/motion_analysis.rs`) memindai semua
  `.motion3.json` + `physics3.json` + `cdi3.json` model dari disk:
  range nilai observasi per param, **base pose** (modus keyframe pertama),
  dan **output physics3** (★ — destination `PhysicsSettings[].Output[]`).
  Inferensi role TETAP satu sumber di `role-mapping.ts` (klien); server hanya
  melipat peta `role→paramId` yang dikirim klien, tidak menebak sendiri.
  Endpoint: `GET /api/model/motion-analysis?name=X&roles={...}`.
- **`motion_validation`** (`core/src/motion_validation.rs`) — validator
  TERPISAH dari generator: struktural (gerbang `motion_dsl::sanitize`),
  kualitas raw (keyframe di luar durasi/tak terurut/di-clamp dilaporkan,
  bukan dibuang diam-diam), dan semantik vs analisis (di luar range
  observasi, target output physics, tidak pulang ke base pose). Advisory —
  sanitize server tetap gerbang akhir saat Simpan.
  Endpoint: `POST /api/motions/validate {model?, roleMap?, motion}`.
- **Tool agent bawaan** (`core/src/agent/motion_tools.rs`):
  `motion_analyze` (safe) → agent mendesain track role → `motion_validate`
  (safe, agent mengoreksi issue-nya sendiri) → `motion_save` (mutating,
  lewat kartu persetujuan). Model aktif + roleMap dikirim panel saat
  `POST /api/assistant/start` (`Runtime.model`/`Runtime.role_map`).
- **Aturan kualitas** (dari referensi, mengikat untuk AI authoring): output
  physics TIDAK PERNAH dianimasikan langsung (gerakkan penyebabnya — angka
  badan/kepala — lalu fisika mengikutkan); aksi satu-tembakan mulai dari dan
  PULANG ke base pose; nilai di dalam range terobservasi model.

# 17b. Critic Visual — Jalur Vision (revisi 2026-09-26; filmstrip batch + kunci 2026-10-25)

Implementasi Fase 4d `PLAN-MOTION-PIPELINE.md`. Agent/studio bisa meminta
**penilaian visual** atas draft motion:

- **`motion_vision`** (`core/src/motion_vision.rs`): buka halaman harness
  (`static/harness-motion.html` + `src/client/harness/harness-motion.ts`,
  satu jalur render — live2d-view.mjs) di browser terkelola → muat model +
  asset (migrasi role→param deterministik di harness) → **8 frame** → kirim
  filmstrip ke LLM role **`motion-vision`** → verdict JSON
  `{playing, matchesIntent, artifacts[], notes, confidence}`. Seluruh
  filmstrip dirender + dicapture BATCH dalam SATU `Runtime.evaluate`
  (`__motionHarness.filmstrip`) — satu round-trip CDP, bukan satu evaluate
  per frame. Fase browser digenani `harness_lock` (lihat §17d) agar tidak
  tumpang tindih dengan probe. Gagal migrasi role saat load = error keras
  (dulu ditelan → verdict `playing:false` palsu dari pose kosong).
- **Capture deterministik**: jendela ter-occlude mematikan rAF & kompositor
  (screenshot permukaan CDP = frame basi). Harness karenanya render eksplisit
  per frame — `pixiApp.render()` (clear) → `renderer.draw()` (update pipeline
  + gambar Cubism) — lalu baca buffer via `canvas.toDataURL()` **dalam task
  yang sama** (komposit alpha ke latar gelap dulu; JPEG tanpa alpha).
- **Role `motion-vision`**: koneksi HARUS ditandai eksplisit
  (`roles:["motion-vision"]` di panel Koneksi AI); wildcard tidak pernah
  dipakai untuk gambar (model teks tidak boleh menerima gambar). Tanpa
  koneksi → verdict `{skipped:true}` + petunjuk (degrade anggun).
- **Akses**: tool agent `motion_verify` (safe) — loop
  analyze→design→validate→**verify**→save; endpoint `POST /api/motions/verify`
  + tombol "Cek Visual" di Motion Studio.
- **Privasi**: yang dikirim ke VLM = render canvas model Live2D (aset milik
  user), BUKAN frame webcam — aturan "webcam tak pernah di-upload" tidak
  tersentuh (amanat PLAN 2d).

# 17c. Pipeline Beats — Planner → Storyboard → Compiler → Critic (revisi 2026-10-24)

Implementasi Fase 4a–4e `PLAN-MOTION-PIPELINE.md`. Jalur kedua generate yang
menjaga prinsip §3 lebih ketat: LLM tidak pernah menyentuh angka keyframe —
dia hanya menulis **storyboard beat**, dan **compiler deterministik** yang
merakit keyframe.

- **Planner 2-langkah** (`core/src/motion_ai.rs::plan_roles`): langkah A
  memilih role yang relevan (maks 4, dari 16 role canonical `KNOWN_ROLES`
  yang sama dengan kosakata §17), langkah B prompt generate dibatasi ke role
  terpilih. Fail-soft: planner gagal/kosong → prompt penuh seperti semula.
- **Storyboard beat** (`mode:"beats"` di `POST /api/motions/generate`): LLM
  mengembalikan `{id, name, duration, beats:[{beatId, role, start, duration,
  intensity, sign, holdEnd, easing}]}` — satu beat = satu role. Server
  memvalidasi bentuk (`parse_beats`: role harus `KNOWN_ROLES`, maks 8 beat,
  start dalam durasi, beat 0.05..3 s, intensitas 0..1, sign ±1), menormalkan
  id, membuang kunci emosi di luar daftar emosi yang diizinkan, dan melepas
  field `tracks` bila LLM mencoba menyelundupkannya. Balasan yang mengulang
  instruksi di-retry sekali (echo-retry); gagal parse → fallback ke jalur
  tracks lama (§17).
- **Panel Terima Batch** (`static/js/motion-editor.js`): hasil beats TIDAK
  langsung mengganti draft — staging per-beat (sertakan/hapus, slider
  intensitas, tanda ±) dan menunggu persetujuan user. Baru setelah itu
  `compileMotion` dijalankan dan critic numerik berjalan otomatis. Refine
  user per-beat bersifat deterministik (ubah beat → recompile):
  **keyframe tetap tulisan compiler, bukan LLM.**
- **Compiler** (`src/client/animation/motion-compiler.ts`) — jaminan yang
  tidak boleh dilemahkan: loop selalu tertutup (nilai akhir = nilai awal)
  dan pulang ke base pose (`returnToDefault`); amplitudo dari statistik
  native rig (fallback default bila tidak ada); clamp ke `safeRange`;
  track ke output physics DITOLAK (fisika mengikuti penyebabnya, aturan
  §17a); gate capability model (role/param yang tidak dimiliki model →
  skip); `beatId` disematkan di tiap track hasil compile (bekal refine
  terpetaan); durasi beat ada lantai 0.05 s (stretch penuh belum dibangun).
  Catatan gap konsep: `holdEnd` beat hanya tercatat di meta — keyframe
  terakhir TETAP pulang ke base pose (`returnToDefault` selalu aktif di
  compiler sekarang), padahal prompt beats menyuruh LLM memakai holdEnd
  untuk "berakhir di pose". holdEnd sungguhan = backlog.
- **Critic numerik** (`src/client/animation/motion-critic.ts`) — read-only,
  tidak mengubah asset. Sampling kurva tiap ~25 ms; skor 0..100 (makin
  tinggi makin baik) plus temuan: jerk (p90 distribusi native bila
  tersedia, fallback heuristik), endStuck (akhir ≠ awal tanpa holdEnd),
  diskontinuitas antar-keyframe bersebelahan, contention (dua track
  merebut target sama), physics-output gate. Tombol "Cek Kurva" di Motion
  Studio memicunya manual.
- **Refine loop server** (`motion_ai.rs::refine_with_validator`): maks 3
  iterasi memakai validator independen (§17a); hasil perbaikan hanya dipakai
  bila jumlah issue signifikan MENURUN — kalau tidak, draft terbaik
  dipertahankan. Refine LLM per-`beatId` belum dibangun (backlog,
  `ARSITEKTUR-GAP.md`).
- **Beat kind param (revisi 2026-10-24, Fase 3 jalur B)**: beat boleh memakai
  field `param` (paramId hasil approve user, §17d) alih-alih `role`. Prompt
  beats menambahkan daftar param approve (`probeParams` dari klien — server
  TIDAK membaca sheet); `parse_beats` menerima `param` HANYA bila paramId ada
  di daftar itu (param asing tetap ditolak — kosakata role kanonik tetap
  terkunci). Compiler mengubah beat param → track `kind:"param"` (didukung
  sanitize `motion_dsl` sejak awal): amplitudo/base dari `safeRange` approve
  (fallback statistik paramId rig report), clamp safeRange, `min`/`max`
  tersemat, physics gate `physicsParamIds`, capability gate `ownedParams`,
  loop closure + `beatId` tetap berlaku. safeRange datang dari layer user,
  BUKAN dari LLM — angka tetap bukan milik LLM.

Bukan engine motion kedua (§31): hasil compiler tetap Motion Asset biasa —
jalurnya tetap Registry → Scheduler → Runtime.

# 17d. Rig Report & Probe Param (revisi 2026-10-24; perbaikan harness 2026-10-25)

Implementasi Fase 1–2 `PLAN-MOTION-PIPELINE.md` — instrumen rig dari disk
yang memberi EVIDENSA tambahan. **Bukan pengganti role-mapping**: makna
tetap satu sumber di `role-mapping.ts` (klien); Rust tidak menebak role
(aturan §17a).

- **Rig report** — `GET /api/model/rig-report?name=<folder>`
  (`core/src/rig_report.rs`): membungkus `motion_analysis` (§17a) dan
  menambahkan daftar parameter lengkap dari `cdi3.json` (termasuk yang tak
  terobservasi di motion native) dengan **provenance** per param —
  `curveClassified` / `unclassified` / `displayLabel` / `physicsOutput` —
  plus `modelHash` ringkas (path + ukuran file model) untuk invalidasi
  cache klien, dan daftar `unclassified` siap pakai. Provenance hanya
  menyatakan "dari mana angka ini berasal", bukan makna semantik.
- **Probe param** — `POST /api/model/probe {model, params?}`
  (`core/src/motion_probe.rs`): jalur CDP yang sama dengan critic visual
  (§17b) lewat harness `__motionHarness.probe()`. Per param: drive patch
  default → min → mid → max (TANPA asset — pose murni dari drive) → settle
  physics → capture sinkron → metrik diff piksel (`changedPixels`,
  `diffRatio`, `bbox`, `centroid`, plus `content` = bbox konten di koordinat
  frame; logika murni di `src/client/animation/motion-probe.ts`).
  Mekanika harness (2026-10-25):
  - **Drive patch di-re-enqueue tiap frame render** (`reapplyDrive` di loop
    settle sinkron + `driveLoop` rAF) — antrean tulis resmi (order 900 /
    pra-physics) sekali konsumsi per frame; tanpa re-apply, capture settle
    membaca pose default dan SEMUA param salah dianggap mati (bug lama).
  - **Settle adaptif konvergen**: render sampai rerata selisih signature
    grayscale antar frame (48×27, `meanAbsDiff`) di bawah ambang 2×
    berturut, cap 150 — bukan hitungan frame ajaib; rig tanpa physics
    konvergen seketika, rig physics lambat dapat waktu.
  - **Noise floor**: dua capture pose basis setelah settle terpisah → diff
    keduanya = lantai noise (sway sisa). `dead` = sweep terburuk tak
    melampaui k× lantai (`classifyDeadWithFloor`, k=3, dasar 8).
  Param hidup dikirim frame sweep-nya ke LLM role `motion-vision` (koneksi
  eksplisit, aturan §17b) untuk cross-check region/sign/side/safeRange/
  confidence — parser loose, jawaban sampah diawetkan ke `raw`. `side`
  didefinisikan relatif GAMBAR (`layar_kiri|layar_kanan|tengah`, sudut
  pandang penonton; sisi karakter butuh info arah hadap — backlog). Tanpa
  koneksi vision → `skipped` per param (degrade anggun; metrik piksel tetap
  hasil). Default `params` = daftar `unclassified` rig report, cap 6 per
  panggilan.
- **Kunci operasi harness** — probe dan critic visual berbagi halaman CDP
  yang sama; `motion_vision::harness_lock` (tokio mutex global) menggenangi
  seluruh fase browser tiap operasi (open+load+sweep / open+load+filmstrip)
  dan dilepas sebelum panggilan LLM. Tanpa ini, operasi tumpang tindih saling
  menimpa state load/pose dan menghasilkan data sampah senyap.
- **UI**: tombol "Probe Param", "Setujui Param", dan "Cek Kurva" di footer
  Motion Studio; hasil probe satu param tampil sebagai lint ringan (metrik
  piksel + region/sign/side VLM).
- **Panel Approve Batch (revisi 2026-10-24, Fase 3 bentuk asli)**: tombol
  "Setujui Param" mem-probe batch param `unclassified` (6/panggilan,
  sekuensial) lalu menampilkan baris per param **urut kebutuhan mata
  manusia**: `conflict` (cross-check VLM ↔ piksel, `motion-probe.ts::
  crossCheck`: bbox-kosong-vs-klaim + region-vs-pita-vertikal-konten +
  side-layar-vs-tengah-konten) → `dead`/gagal → tanpa vision → percaya
  rendah (<0.6) → konsisten. Per baris: pilih role kanonik (25 role
  `ROLE_KEYWORDS`) atau "param ekstra", label (prefill cdi), evidensa
  (region/sign/side/confidence/piksel/safeRange). Approve → entri promosi ke
  **layer `user`** sheet (`probeApprovals.user`, schema v5 — `user` > `ai`
  mutlak, selamat re-inspeksi via `USER_AUTHORED_FIELDS`); tolak = uncheck.
  Entri tersimpan ditampilkan dengan badge **stale** bila `modelHash` berubah
  (konsumen `modelHash` yang pertama) + tombol hapus.
- **Konsumsi hasil approve** — dua jalur:
  - **Override role-mapping (jalur A)**: entri ber-role jadi tier 0
    `mapRoles(paramSet, official, overrides)` — dicek SEBELUM grup resmi,
    divalidasi `paramId ∈ paramSet` (id basi ditolak senyap), invariant
    mouthOpenY≠mouthForm tetap dijaga. Diterapkan di `state.caps.ids`
    (app.js `applyRoleOverrides` — roleMap/roleIdFor/generate ikut otomatis)
    DAN runtime renderer (`Live2DRenderer.setRoleOverrides` → rebuild
    RoleController + refresh look/breath/blink-fallback; batas: updater
    lipsync memegang id load-time, override mouthOpenY baru mengikat penuh
    setelah reload model).
  - **Beat kind param (jalur B)**: entri role=null dikirim klien sebagai
    `probeParams` di `POST /api/motions/generate` → lihat §17c.
- **Privasi**: sama dengan §17b — yang keluar hanya render canvas model
  milik user, bukan frame webcam.
- **Backlog terbuka** (dicatat di `ARSITEKTUR-GAP.md`): cache-hash → stale
  UI untuk RIG REPORT itu sendiri (approvals sudah divalidasi modelHash);
  retry bersyarat `coupled_with`; atribusi per mesh/drawable; side sisi
  KARAKTER (butuh info arah hadap model — side layar sudah jalan); holdEnd
  sungguhan di compiler.

# 18–19. LLM Integration & Catalog

Format lama (`{text, emotion, gesture, intensity}`) dan format baru
(`actions[]`) dinormalisasi ke representasi internal yang sama — jangan
pernah mematahkan format lama. LLM menerima catalog ringkas dari registry
(`catalogForLLM`, slice terbatas): id, description, tags, compatibleEmotions,
plus catatan INTENSITY. Aturan untuk LLM:

```text
Hanya pakai motion ID yang ada di registry. Jangan pernah mengarang ID.
Pilih motion yang semantiknya cocok. Jangan pakai motion yang bertentangan
dengan emosi. Hormati cooldown dan availability.
```

# 20. LLM Tidak Punya Kebebasan Tanpa Batas

ID motion yang tidak ada → **ditolak server, dibuang runtime, jatuh ke preset
gerak biasa**. Validasi: motion exists, enabled, model support, intensity dalam
range, duration valid, target valid, nilai keyframe dalam batas aman
(`sanitizeMotionAsset`). Cegah NaN/Infinity/timestamp invalid/duration
negatif/target asing. Jalur beats: bentuk storyboard divalidasi server
(`parse_beats`), angka keyframe di-clamp compiler, critic numerik advisory
(§17c).

# 21. Context-aware Selection

Motion Director (LLM) mempertimbangkan konteks percakapan, emosi aktif,
motion sebelumnya, cooldown, kemampuan model. Contoh: "Aku pergi dulu." →
`sedih/normal` + `wave_goodbye`; "HAHAHAHA" → `senang` + `laugh_bounce`;
"Tunggu, aku mikir." → `normal` + `think`. **LLM = director semantik;
runtime = executor deterministik.**

# 22. Idle System

Di Chat, bila gerakan idle dan Mode Otak aktif, setiap kesempatan idle ketiga
dapat memakai klip `idle` setelah gerbang proaktif (termasuk status Worker).
Klip `listen` merespons aktivitas suara lokal pada rekaman mikrofon Chat,
maksimal sekali per 7–9,5 detik, tanpa memicu saat tes mic. Klip `question`
dipicu sesudah segmen terakhir balasan Chat selesai dengan tanda tanya.
Klip `return` mengikuti gerbang sapaan saat pengguna kembali. Pemicu ini
memakai prioritas 20, mengalah pada speech, edit, dan motion aktif. Saat
berpindah panel, reaksi otomatis dihentikan. Preview manual melalui Motion
Studio tetap tersedia. Director melihat hingga 96 deskripsi motion; klip
percakapan didahulukan dari klip reaktif.

Micro-motion/idle tetap ada, sebagai layer motion prioritas TERENDAH. Idle
otomatis mundur saat motion prioritas lebih tinggi memegang parameter
relevan (`lockAI()` membekukan fidget & interaksi selama playback segmen;
unlock kini terjadi SEKALI di akhir chain — selesai alami atau chain
digulingkan policy speech preempt, `brain.playSegments` onPreempted).

# 23. Model Capability Awareness

Setiap asset dievaluasi terhadap kemampuan model (`fieldCapability`,
`state.modelParams`). Model tanpa parameter body → jalankan track yang ada,
skip sisanya. **Degrade gracefully, tidak pernah gagal.**

# 24–25. UX & Undo/Redo

Editor terasa: cepat, visual, forgiving, non-destructive, preview mudah.
Hindari: modal berlebihan, raw JSON sebagai UI utama, ratusan parameter
Cubism tampil default. Undo/redo untuk edit timeline; persist hanya saat
save eksplisit (atau autosave terkendali) — jangan tulis disk tiap klik.

# 26. Persistence

```text
data/motions/<model-key>/<motion-id>.motion.json
```

Jangan timpan motion user yang ada diam-diam — konflik ID → tanya user atau
generate ID aman (server: 409 duplicate). Data versi lama kompatibel: copy
`motions/` dari arsip → `data/motions/`.

# 27. API

```text
GET    /api/motions?model=<key>        GET    /api/motions/{id}
POST   /api/motions                    PUT    /api/motions/{id}
DELETE /api/motions/{id}
GET    /api/motions/native-alias       POST   /api/motions/native-alias
POST   /api/motions/analyze            POST   /api/motions/generate
POST   /api/motions/validate           POST   /api/motions/verify
GET    /api/model/motions              GET    /api/model/motion-analysis
GET    /api/model/rig-report           POST   /api/model/probe
GET    /api/model/motion-taxonomy
```

API key tetap hanya di server — jangan pindah ke browser. (Semua endpoint di
`core/src/` — mis. motions.rs, sheet.rs, director.rs.)

# 28. Security / Validation

Tidak pernah percaya ID motion dari LLM. Server dan runtime sama-sama
memvalidasi; nilai di-clamp; target tak dikenal ditolak.

# 29. Testing

Minimal: registry (register/get/remove/search/duplicate), parser (valid,
invalid, missing fields, keyframe invalid, target asing), runtime
(play/stop/blend/intensity/cooldown/priority/ownership), LLM (motion valid,
ID asing, intensity invalid, format lama + baru), capability (full model,
head-only, tanpa mata, tanpa body), compiler/critic/probe (§17c–§17d:
`test/motion-{compiler,critic,probe,fixture-refine}.test.ts`). Status:
`bun run test` — unit TS
(`test/motion-{dsl,registry,runtime,taxonomy,io,compiler,critic,probe,fixture-refine}.test.ts`,
directive parser, voice-input), guard legacy `test/legacy/` (api-origin,
core6-compat, exp3-adoption, fase1-sheet-schema, param-notes-ui), dan guard
invarian nama di `test/role-mapping.test.ts`.

# 30. Implementation Strategy (status)

Fase 1 (core tanpa UI) — ✅. Fase 2 (sambungkan preset/native/taxonomy) — ✅.
Fase 3 (Motion Studio UI) — ✅. Fase 4 (metadata editor) — ✅.
Fase 5 (integrasi LLM, dua format) — ✅. Fase 6 (AI analyze) — ✅.
Fase 7 (AI generation) — ✅ (`/api/motions/generate`).
Jalur beats (planner → storyboard → compiler → critic, §17c) dan instrumen
rig (rig report + probe, §17d) — ✅ (revisi 2026-10-24).

# 31. Architectural Rule

Tepat SATU pipeline konseptual eksekusi motion:

```text
Motion Asset → Registry → Scheduler → Runtime → Live2D
```

Jangan membuat engine motion kedua. `app.js`, agent, preset 'gerak', editor,
idle system — semuanya lewat Motion Runtime, bukan menulis parameter sendiri.

# 32. Quality Bar

Berhasil bila: user bisa buat motion visual → edit keyframe → preview → save
→ reload → beri metadata → lihat di registry → dipakai dari chat. LLM bisa
menemukan motion, memilih yang tepat, mengatur intensity, menggabungkan
dengan emosi, dan TIDAK PERNAH mengarang ID. Runtime bisa blend, mencegah
penulis parameter bertabrakan, hormati prioritas & cooldown, degrade sesuai
kemampuan model. Aplikasi lama tetap jalan utuh (preset 'gerak', native motions,
sheets, format LLM lama).

# 33. Final Principle

Tujuan Motion Studio bukan sekadar timeline animasi:

> **Mengubah animasi menjadi kemampuan semantik yang bisa dipahami dan
> dipakai AI agent.**

User membuat `shy_look_away` dengan description + tags +
emotionCompatibility → Registry → LLM melihatnya → user bilang hal
memalukan → LLM memilih `emotion=malu, motion=shy_look_away, intensity=0.8`
→ Scheduler → Runtime → karakter Live2D melakukannya.

Optimalkan untuk: **kejelasan semantik + eksekusi deterministik + animasi
smooth + extensibility + kompatibilitas dengan project** — bukan jumlah fitur.
