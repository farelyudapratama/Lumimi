# Riset Mendalam: Proyek Sejenis & Peluang Peningkatan Lumimi

> **Tanggal:** 17 Desember 2026 · **Sifat:** dokumen riset (bukan spesifikasi
> mengikat). Rekomendasi di sini tetap tunduk pada aturan di
> [`AGENTS.md`](../../AGENTS.md), [`MODEL-AGNOSTIC-RULES.md`](../MODEL-AGNOSTIC-RULES.md),
> [`SHEET-SYSTEM.md`](../SHEET-SYSTEM.md), [`MOTION-SYSTEM-SPEC.md`](../MOTION-SYSTEM-SPEC.md),
> [`MODES.md`](../MODES.md), dan [`ARCHITECTURE-TAURI-RUST.md`](../ARCHITECTURE-TAURI-RUST.md).
> Angka bintang, rilis, serta perbandingan platform adalah cuplikan saat riset.
> Setelah audit ini, Linux preview masuk `master`; lihat
> [status platform terkini](../STATUS-LINUX-PORT.md).

## 0. Ringkasan eksekutif

Lumimi sudah berada di posisi yang tidak dimiliki banyak pesaing sekaligus:
**satu exe Windows** (Tauri + core Rust in-process), **model Live2D apa pun**
lewat role space yang model-agnostic, **Motion Studio + critic numerik + probe**,
**agenda lokal SQLite tanpa API**, **memori dua lapis yang bisa dikoreksi user**,
**approval gate agent**, **privasi webcam 100% lokal**, dan **i18n id/en dengan
guard**. Pesaing biasanya unggul di satu-dua hal, bukan semuanya.

Kesenjangan terbesar Lumimi terhadap lanskap Desember 2026, diurutkan dari
dampak × kemudahan:

| # | Peluang | Contoh pesaing | Dampak | Usaha |
|---|---------|----------------|--------|-------|
| 1 | **Kartu karakter V2/V3 (SillyTavern) impor/ekspor + lorebook** | N.E.K.O, xiaokeai, AIRI | Tinggi | Sedang |
| 2 | **Jurnal harian + daftar komitmen + Sleep Agent** (konsolidasi malam) | Miru, N.E.K.O (5 dimensi) | Tinggi | Sedang |
| 3 | **Attention log & penganggaran interupsi** (auditable proactive) | Miru AttentionEngine, riset TMLR 2026 | Tinggi | Kecil–Sedang |
| 4 | **Barge-in + VAD lokal + wake word** (suara setengah full-duplex) | Open-LLM-VTuber, N.E.K.O, Pipecat/LiveKit | Tinggi | Sedang |
| 5 | **Idle liveliness prosedural lanjutan** (sway, weight-shift, saccade, micro-expression) | AIRI MAGIC1, praktik Live2D | Sedang–Tinggi | Kecil |
| 6 | **Emosi kontinu PAD/OCC** yang menggerakkan ekspresi & motion | N.E.K.O, riset PAD/OCC/ALMA | Sedang–Tinggi | Sedang |
| 7 | **Paket komunitas & MCP**: share sheet+motion+persona, impor tool MCP lewat gate | N.E.K.O plugin/Workshop, AIRI, Open-LLM-VTuber | Sedang | Sedang |
| 8 | **Diagnostik impor model Live2D** (referensi hilang, aset tak terpakai, laporan kesehatan rig) | AIRI import report, `rig_report` Lumimi | Sedang | Kecil |
| 9 | **VMC/OSC + API aksi eksternal** untuk VTuber/OBS | N.E.K.O VMC, ViviPet | Sedang | Kecil–Sedang |
| 10 | **Computer use lokal (UIA + OCR)** dengan gate & audit | LLM-Live2D-Desktop-Assitant, N.E.K.O CUA | Tinggi (risiko tinggi) | Besar |
| 11 | **Multi-perangkat / mobile / sinkronisasi** | Miru (SSE + kode undangan), N.E.K.O, AIRI | Tinggi (jangka panjang) | Besar |
| 12 | **Pasar plugin ber-sandbox** | N.E.K.O plugin SDK + CLI, Steam Workshop | Sedang (jangka panjang) | Besar |

Prinsip yang dipegang di seluruh rekomendasi: **tetap model-agnostic** (tidak
ada id parameter bernomor/ nama model di logika), **tetap lokal dulu**
(cloud hanya pilihan sadar), **tidak pernah mengunggah frame webcam** (dan bila
nanti ada screen sensing: screenshot tidak pernah dikirim/diunggah, hanya teks
yang diturunkan secara lokal), **satu exe satu proses**, dan setiap fitur baru
datang dengan test/guard tanpa jaringan serta tanpa menulis `data/config.json`
seperti definisi "selesai" di `AGENTS.md`.

---

## 1. Metode & cakupan

Riset dilakukan dengan membaca README, kode/struktur yang bisa diakses publik,
halaman rilis, dan literatur/benchmark dari proyek terkait. Cakupan sengaja
lebar ("darimana aja"):

1. **AI VTuber / Live2D companion** open-source (AIRI, Open-LLM-VTuber, aituber-kit, ChatdollKit, Ikaros-521/AI-Vtuber, LangCore Live2D Studio).
2. **Desktop pet + memori/proaktif** (Miru, l2dpet, zhuomianling, N.E.K.O, Warashi, ai-vtuber-desk-pet, AAAAGENT).
3. **Waifu/roleplay + companion agent** (Soul-of-Waifu, xiaokeai, my-neuro, ChatWaifu_Mobile, ViviPet, LLM-Live2D-Desktop-Assitant).
4. **Infrastruktur** (pipeline suara full-duplex: Pipecat, LiveKit Agents, Moshi/Kyutai; memori: Mem0, Zep/Graphiti, Letta/MemGPT, MemOS, EverMemOS, A-MEM; kartu karakter SillyTavern V2/V3; PAD/OCC/ALMA; lisensi Cubism SDK).
5. **Riset proaktif 2026** (survey TMLR "When Should the Agent Speak?", "Ask Less, Ask Better" tentang interruption budget).

Keterbatasan: angka akurasi memori yang dipublikasikan vendor (LoCoMo,
LongMemEval, BEAM) tidak dapat dibandingkan langsung karena konfigurasi
retrieval, judge, dan prompt berbeda; banyak klaim fitur berasal dari README
proyek yang belum diverifikasi independen. Karena itu laporan ini memisahkan
"fakta yang terlihat di sumber" dari "pelajaran desain".

---

## 2. Peta lanskap

### 2.1 AI VTuber / Live2D companion

| Proyek | Bahasa / lisensi | Yang menonjol |
|---|---|---|
| **moeru-ai/airi** | TS/Vue + Rust (Electron/Tauri/PWA), ±52k ★, MIT | Multi-platform (browser, desktop, mobile), VRM+Live2D, WebGPU lokal, memori in-browser (DuckDB WASM/`pglite`) + Memory Alaya (WIP), main game (Minecraft; Factorio WIP), bot Discord/Telegram/iMessage, **MAGIC1** (driver gerak ala Neuro-sama: profil Idle/kalmar dan Speaking/bersemangat), **Live2D Motion Control workbench** (rekam, edit, putar, filter, input keyboard/gamepad, generasi gerak prosedural), recipes sebagai kartu chat interaktif, **tool card + approval Computer Use di dalam bubble chat**, penanganan "outcome tak diketahui" untuk aksi yang terputus, impor riwayat Claude/Grok/Character.AI/SillyTavern `.jsonl`, laporan impor Live2D (referensi hilang, resource tak terpakai), sinkronisasi memori lintas perangkat, ekosistem sub-proyek (`unspeech`, `xsai`, `awesome-ai-vtuber`). |
| **Open-LLM-VTuber** | Python, ±15k ★ | **Interupsi suara tanpa headphone**, Silero VAD, persepsi visual (kamera/layar), touch feedback, pemetaan emosi Live2D, pet mode click-through, **menampilkan inner thoughts**, proactive speaking, terjemahan TTS, antarmuka modular ASR/LLM/TTS/Agent (HumeAI, Letta, Mem0), MCP. Pernah memakai Letta untuk memori jangka panjang (1.2.0, memori sempat dicabut saat rewrite). |
| **aituber-kit** | Next.js/TS, ±1k ★ | Live2D + VRM + MotionPNG, chat YouTube, ringan untuk web. |
| **ChatdollKit** | Unity/C#, ±1.3k ★ | SDK karakter 3D/VRM untuk Unity; pipeline wake word, dialog, animasi. |
| **Ikaros-521/AI-Vtuber** | Python, ±4.7k ★ | Multi-platform streaming (banyak platform live), integrasi TTS/LLM. |
| **Misakago/langcore-live2d-studio** | WebGL2, AGPL-3.0, ±3.5k ★ | Studio Live2D web + **motion capture wajah lokal** (MediaPipe/ARKit) untuk rig & animasi. |
| **ai-vtuber-desk-pet** | C# WPF/.NET 8 Windows, PolyForm Noncommercial | Native Windows, local-first tanpa akun cloud; desk pet + co-host livestream (banner, kuis, tier membership). **Tidak membundel Cubism SDK** karena lisensinya; membebankan pemasangan sendiri ke user. |
| **ViviPet** | — | Menyediakan **API aksi agent eksternal** untuk Live2D (agent lain bisa menyuruh karakter bereaksi). |

### 2.2 Desktop pet + memori/proaktif

| Proyek | Yang menonjol |
|---|---|
| **poeticmedia/kiyotakali/Miru** | macOS/Windows/Android, Live2D pet, **AttentionEngine** memutuskan "bicara atau diam" terpisah dari agent penulis kalimat, **memori Markdown yang bisa diverifikasi** (slot: proyek/orang/diri/topik + **jurnal harian** + **daftar komitmen**), **Sleep Agent** mengorganisir memori di malam hari, emosi kontinu + kepribadian di `soul.md`, screen sensor (interval 30–60 detik, lewati bila layar tak berubah, **screenshot dianalisis lalu dibuang**, yang disimpan hanya teks aktivitas), SSE sync multi-perangkat dengan kode undangan / server self-hosted. |
| **jinsc123654/l2dpet** | C++17, MIT, Windows/Linux/macOS. State game: **energi, tingkat keintiman, mood**, interaksi sentuh (sapu kepala, genggam tangan, lelucon, suit), perilaku siang/malam, memori lintas sesi per kepribadian model, paket portabel satu file. |
| **zhuomianling** | Electron local-first: editor pet, baris event, **buku memori**, recall semantik, GPT-SoVITS. |
| **Project-N-E-K-O/N.E.K.O** | Apache 2.0, Python, ±3.3k ★, di Steam. **Memori lima dimensi** (kerja, terkini, fakta, refleksi, kepribadian), suara realtime + vision, pemahaman layar, topik hangat/media sosial, berbagi hal menarik, **proaktif**, Agent tool (CUA/OpenClaw A2A/plugin), avatar Live2D/VRM/MMD/PNGTuber/desktop widget + mocap & tracking layar penuh, **VMC output**, plugin SDK + `neko-plugin` CLI + pasar plugin/knowledge pack + **Steam Workshop** (karakter, suara, kartu cerita), 14+ provider AI, rute gratis ter-host, sinkronisasi multi-perangkat (Steam Cloud, mobile closed beta), rencana perangkat pintar. |
| **Warashi** | Fork Open-LLM-VTuber: desktop companion + wizard setup. |

### 2.3 Waifu/roleplay & companion agent lain

| Proyek | Yang menonjol |
|---|---|
| **Soul-of-Waifu** | ±1.5k ★, desktop roleplay; **grup room**, **AI Game Master** untuk tabletop, avatar 2.5D/VRM, lokal/cloud. |
| **xiaokeai** | VRM/MMD/GLB + Live2D opsional; **kartu SillyTavern & lorebook**; nonton video bareng, tarot, memori. |
| **my-neuro** | ±1.5k ★; respons suara ~1 detik, kloning suara, vision, memori jangka panjang. |
| **ChatWaifu_Mobile** | ±1.4k ★; Android. |
| **AAAAGENT** | macOS-first (Windows dalam pengembangan): Live2D companion dengan suara, **memori emosional**, integrasi WeChat, orkestrasi Codex/DeepSeek Harness. |
| **LLM-Live2D-Desktop-Assitant** | Screen sense + clipboard + **kontrol komputer penuh**. |
| **DasterProkio/awesome-ai-companion** | Daftar kurasi proyek/infrastruktur companion; berguna untuk pemantauan tren. |

### 2.4 Infrastruktur & standar

| Domain | Temuan kunci |
|---|---|
| **Pipeline suara** | Pipecat dan LiveKit Agents kini default ke **belajar batas giliran (turn detection)**: Smart Turn v3 (BSD-2, 23 bahasa, ±8 MB terkuantisasi, CPU) di Pipecat; turn-detector v1-mini lokal di LiveKit. **Barge-in** = hentikan pemutaran, batalkan LLM/TTS yang sedang jalan, riwayat hanya menyimpan bagian yang benar-benar didengar user; backchannel "uh-huh" tidak boleh dihitung interupsi (ada mode adaptif/strategi false-interruption). Moshi (Kyutai, bobot Apache 2.0) menunjukkan arah full-duplex speech-to-speech sub-200ms secara teoretis, tetapi belum praktis untuk aplikasi desktop ringan. |
| **Memori** | Mem0 (fakta terstruktur + vector store + retrieval selektif), Zep/Graphiti (temporal knowledge graph), Letta/MemGPT (core memory + paging ala OS), MemOS, A-MEM, EverMemOS. Benchmark 2026: LoCoMo, LongMemEval, **BEAM** (skala 1M/10M token). **Pelajaran:** angka leaderboard vendor saling berselisih; yang lebih bisa dipegang adalah segitiga **akurasi × token × latensi** pada beban kerja sendiri. Memori selektif memangkas token drastis vs full-context. |
| **Kartu karakter** | Spesifikasi komunitas **Character Card V2** (`spec: "chara_card_v2"`, JSON atau PNG chunk `tEXt` bernama `chara`, base64 UTF-8): `description`, `personality`, `scenario`, `first_mes`, `mes_example`, `creator_notes`, `system_prompt`, `post_history_instructions`, `alternate_greetings`, `character_book` (lorebook), `tags`, `extensions`. **V3** (`chara_card_v3`, chunk `ccv3`, `.charx` zip): superset V2 + `assets`, `nickname`, `creator_notes_multilingual`, `source`, `group_only_greetings`, `creation_date`, `modification_date`, serta **dekorator lorebook** (`@@depth`, `@@position`, `@@role`, `@@activate_only_after`, dll.). |
| **Emosi** | **PAD** (Pleasure–Arousal–Dominance, Mehrabian) untuk mood kontinu; **OCC** (Ortony–Clore–Collins) untuk appraisal event; **ALMA** menggabungkan OCC→PAD dan mood yang meluruh kembali ke baseline (kepribadian OCEAN menentukan baseline). |
| **Live2D** | Praktik idle: jangan hanya mengandalkan physics (rambut/aksesori); beri sway periodik kecil di parameter sudut tubuh/kepala, breathing, auto-blink, dan look-at. **Lisensi:** Cubism SDK gratis untuk pengembangan; rilis oleh individu/usaha kecil umumnya bebas lisensi rilis, **kecuali "aplikasi ekspansif"** (mis. software tracking) yang selalu butuh persetujuan; usaha menengah/besar butuh Cubism SDK Release License (ambang historis ¥10 juta penjualan tahunan untuk PRO/rilis; ada juga ketentuan khusus untuk antarmuka AI/chatbot di halaman lisensi Live2D). Core bersifat proprietary dan tidak boleh diredistribusi. |

---

## 3. Matriks perbandingan fitur

Legenda: ✅ ada dan cukup matang · ◐ sebagian/WIP · ✗ belum ada/tidak jelas.

| Kapabilitas | Lumimi | AIRI | Open-LLM-VTuber | N.E.K.O | Miru | l2dpet |
|---|---|---|---|---|---|---|
| Live2D model apa pun (Cubism 4/5) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| VRM / MMD / PNGTuber | ✗ | ✅ | ✗ | ✅ | ✗ | ✗ |
| Desktop pet click-through | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Satu exe native (tanpa runtime eksternal) | ✅ Windows | ◐ Electron/Tauri/PWA | ✗ Python | ◐ Python/Steam | ◐ Flask+native shell | ✅ single-file |
| Suara lokal (TTS) | ✅ SuperTonic ONNX | ◐ Kokoro/cloud | ◐ banyak opsi | ✅ CosyVoice/GPT-SoVITS/faster-whisper | ◐ API | ◐ API |
| STT lokal | ✅ Whisper native / browser | ◐ browser/cloud | ✅ Whisper dsb. | ✅ faster-whisper | ◐ API | ◐ API |
| Interupsi suara / barge-in | ✗ | ✗ (belum terlihat) | ✅ (termasuk tanpa headphone) | ✅ realtime | ✗ | ✗ |
| Wake word | ✗ | ✗ | ◐ | ◐ | ✗ | ✗ |
| Memori jangka panjang | ✅ JSON 120 entri, 2 lapis | ◐ in-browser DB, Alaya WIP | ◐ modular (Letta/Mem0) | ✅ 5 dimensi | ✅ Markdown terverifikasi + jurnal + komitmen | ✅ lintas sesi |
| Kendali/koreksi memori oleh user | ✅ cari/koreksi/hapus/jeda | ✗/◐ | ◐ | ◐ | ✅ (file Markdown) | ◐ |
| Jurnal & komitmen harian | ✗ | ✗ | ✗ | ◐ | ✅ | ✗ |
| Konsolidasi memori terjadwal (sleep agent) | ◐ (ringkasan/ekstraksi on-demand) | ◐ Alaya WIP | ✗ | ◐ refleksi | ✅ | ✗ |
| Proaktif saat idle | ✅ (presence, mood, budget) | ◐ | ✅ | ✅ | ✅ (AttentionEngine) | ✅ (energi/intimacy) |
| Sinyal "kapan bicara" yang diaudit | ✗/◐ | ✗ | ✗ | ◐ | ✅ | ◐ |
| Screen sensing lokal | ✗ | ✗ | ✅ (kamera/layar) | ✅ | ✅ (30–60 dtk, gambar dibuang) | ✗ |
| Emosi kontinu + kepribadian | ◐ (emosi diskrit/mood webcam) | ◐ | ◐ | ◐ | ✅ | ✅ |
| Agent tool + approval gate | ✅ 21 tool, rencana & kartu izin | ✅ (Computer Use + kartu di chat) | ◐ MCP | ✅ (CUA/plugin) | ◐ | ✗ |
| Agenda/reminder lokal tanpa API | ✅ SQLite + rutinitas | ✗ | ✗ | ◐ | ◐ | ✗ |
| Kartu karakter SillyTavern V2/V3 | ✗ | ◐ (impor riwayat `.jsonl`) | ✗ | ◐ (kartu cerita) | ✗ | ✗ |
| Lorebook / world info | ✗ | ✗ | ✗ (ada MCP) | ✗/◐ | ✗ | ✗ |
| Plugin SDK / pasar | ✗ | ◐ WIP | ◐ modular | ✅ SDK + pasar + Workshop | ✗ | ✗ |
| Sinkronisasi multi-perangkat | ✗ | ◐ | ✗ | ✅ (Steam Cloud + mobile beta) | ✅ (SSE + kode undangan / self-host) | ✗ |
| Mobile | ✗ | ✅ PWA/pocket | ✗ | ◐ closed beta | ✅ Android | ✗ |
| Model-agnostic role/preset sheet | ✅ (kekuatan inti) | ◐ | ✗ | ◐ | ✗ | ✗ |
| Motion editor / critic / probe | ✅ Motion Studio + critic + probe | ✅ workbench (rekam/edit/filter/gamepad) | ✗ | ◐ mocap | ✗ | ✗ |
| Idle liveliness prosedural | ◐ (blink/breath/gaze updater) | ✅ MAGIC1 + prosedural | ◐ | ◐ | ◐ | ✅ |
| Mocap wajah lokal | ✗ | ✅ (gamepad/mocap) | ✗ | ✅ | ✗ | ✗ |
| Keluaran VMC/OSC untuk VTube Studio/OBS | ◐ (overlay OBS sendiri) | ✗/◐ | ✗ | ✅ VMC | ✗ | ✗ |
| VTuber live chat (Twitch/YouTube) + filter | ✅ | ◐ | ◐ | ◐ | ✗ | ✗ |
| i18n id/en dengan parity test | ✅ | ✅ | ✅ | ✅ (8 bahasa) | ◐ | ✅ |
| Privasi webcam lokal | ✅ | — | ◐ (unggah opsional) | ◐ | ✅ (screenshot dibuang) | — |

---

## 4. Pelajaran desain per domain

### 4.1 Memori: dari "daftar fakta" ke "kehidupan yang tercatat"

Yang membedakan Miru dan N.E.K.O dari "JSON memori berisi fakta":

1. **Struktur bertingkat**: kerja (RAM) → terkini → fakta → refleksi → kepribadian. Lumimi sudah punya sesi RAM + JSON jangka panjang; yang belum adalah **lapisan turunan** (ringkasan sesi/harian, refleksi mingguan) yang bisa ditelusuri ke sumbernya.
2. **Memori yang bisa diverifikasi**: Miru menulis Markdown yang bisa dibuka/diekspor; agen percakapan **hanya membaca** memori, penulisan berasal dari kejadian nyata. Lumimi sudah lebih baik di kontrol user (cari/koreksi/hapus/jeda) tetapi belum punya **provenance** per entri (dari percakapan mana, kapan, keyakinan berapa) dan belum ada ekspor Markdown.
3. **Jurnal + komitmen**: kategori praktis yang langsung terasa bagi user ("aku janji kirim file malam ini"). Ini bisa tumbuh dari agenda/kalimat chat dan memakai ulang UI "Yang Lumimi ingat".
4. **Konsolidasi malam (Sleep Agent)**: pekerjaan LLM terjadwal saat idle (mis. setelah jam tenang): gabungkan duplikat, turunkan fakta basi, tulis ringkasan harian, usulkan komitmen yang terlewat. Harus opt-in, ber-budget, dan menghormati mode/quiet hours yang sudah ada.
5. **Evaluasi internal, bukan kejar leaderboard**: vendor benchmark saling berselisih (LoCoMo/LongMemEval/BEAM berbeda konfigurasi). Yang berguna: buat set uji kecil dari data sintetis sendiri (single-hop, multi-hop, temporal/koreksi, "lupakan") dan ukur **akurasi retrieval × token prompt × latensi** di mock LLM. Ini juga menjaga test bebas jaringan.

Yang **tidak** disarankan meniru: menyimpan seluruh percakapan sebagai prompt penuh (mahal), atau menyembunyikan memori dari user.

### 4.2 Suara: interupsi & giliran bicara

Open-LLM-VTuber dan N.E.K.O sudah menawarkan interupsi saat karakter sedang bersuara (termasuk tanpa headphone). Pipeline modern (Pipecat, LiveKit) menunjukkan resepnya:

1. **VAD lokal** (Silero ONNX di CPU) mendeteksi suara user per frame.
2. **Turn detection** mengalahkan timer hening: Smart Turn v3 (BSD-2, 23 bahasa, ±8 MB terkuantisasi) atau model serupa; untuk awal cukup kombinasi VAD + speech timeout adaptif.
3. **Barge-in**: saat user mulai bicara, hentikan playback TTS, batalkan LLM/TTS yang in-flight, dan **riwayat hanya menyimpan bagian yang benar-benar terdengar** (bukan teks yang dipotong di tengah). Backchannel pendek seperti "uh-huh", "hmm" perlu strategi guard agar tidak dianggap interupsi.
4. **Streaming di semua tahap**: STT parsial → LLM streaming → TTS per kalimat (SuperTonic sudah streaming?) agar latensi awal rendah.
5. **Wake word** (opsional, lokal ONNX seperti openWakeWord): hanya untuk mode hands-free di Pet; default tetap push-to-talk agar tidak boros dan tidak mencuri suara.

Mode headphone vs speaker luar: pendekatan N.E.K.O (anti-echo saat speaker mati, full-duplex saat headphone) realistis tanpa AEC canggih. Jangan langsung mengejar arsitektur speech-to-speech full-duplex ala Moshi — itu ganti total pipeline dan tidak cocok dengan core Rust ringan saat ini.

### 4.3 Proaktif: "kapan bicara" harus bisa diaudit

Riset 2026 (survey TMLR *When Should the Agent Speak?*, *Ask Less, Ask Better*):

- Keputusan bicara yang rasional = **expected benefit > expected cost of interrupting**. Biaya interupsi satu alert desktop pernah diukur setara ±20 menit perhatian; gelombang proactive agent 2024–2026 sering mengabaikan suku biaya ini.
- **Interruption budget**: membatasi 1–3 pertanyaan/ajakan per sesi memotong biaya perhatian 36–73% dengan tetap mempertahankan 86–94% reward tugas; meninjau pertanyaan terhadap memori jawaban sebelumnya menghemat biaya perhatian ~13% tambahan.

Lumimi sudah punya gerbang bagus (mode, jam tenang, fokus, status worker, budget per jam, hening satu jam). Yang kurang:

- **Satu tempat untuk melihat keputusan**: "kapan terakhir dia menyapa, apa pemicunya, berapa budget tersisa, apa yang membuatnya ditahan" — seperti AttentionEngine Miru, tapi sebagai **log/riwayat** yang bisa dilihat user di panel Chat/Pet.
- **Klasifikasi pemicu**: `idle` / `away-return` / `mood` / `agenda` / `routine` / `screen-activity` (nanti) dengan bobot biaya berbeda. Budget tidak sekadar hitungan per jam, tetapi biaya × nilai.
- **Telemetri lokal**: rasio sapaan yang dibalas/diabaikan/diminta berhenti (disimpan lokal) untuk menyetel ambang tanpa cloud.
- **Senyap yang lebih pintar**: saat user mengetik atau jendela aktif terdeteksi sibuk (Lumimi sudah punya izin "kategori aplikasi aktif di Windows"), jangan hanya menahan — catat "tertunda" agar bisa disapa saat kembali, bukan hilang.

### 4.4 Avatar & motion: hidup di antara klip

- **Idle liveliness**: physics Live2D tidak menggerakkan tubuh/kepala itu sendiri. Praktik umum: osilasi sangat pelan di parameter sudut tubuh/kepala (role `bodyAngle`/`headAngle`), breathing, auto-blink, gaze wander, occasional micro-expression. Lumimi sudah punya updater blink/breath/gaze ber-gate; langkah berikutnya adalah **lapisan prosedural yang sadar konteks & kepribadian** (mis. Sway/Gaze Saccade/Breath dengan amplitudo & tempo dari profil sheet/persona) yang ditambahkan secara aditif di role space, dengan fallback aman saat role absen. Semua dapat diatur/dimatikan per model.
- **Driver gaya (MAGIC1)**: AIRI membundel profil "Idle/kalmar" dan "Speaking/bersemangat" yang menjaga lip-sync dan arah pandang. Untuk Lumimi, ini bisa diwujudkan sebagai **preset MotionRuntime/overlay**, bukan kode khusus model.
- **Mocap lokal**: LangCore dan N.E.K.O memakai wajah/kamera lokal. Lumimi sudah punya preseden pemrosesan webcam lokal (deteksi mood) — tracking ekspresi lokal untuk menggerakkan head-angle/look-at (tanpa upload) adalah ekstensi alami, tetapi sebaiknya setelah lapisan liveliness prosedural.
- **Keluaran lain**: VMC/OSC untuk VTube Studio/OBS dan "action API" ala ViviPet membuka Lumimi sebagai otak yang menggerakkan avatar di aplikasi lain — murah secara arsitektur (UDP/WebSocket lokal) dan bernilai untuk VTuber.
- **Motion Studio**: AIRI menonjol di recording/replay/filter/input gamepad. Lumimi unggul di validasi & critic numerik; celahnya adalah **impor/rekam gerak yang ramah** (mis. rekam dari pose/keyboard sebagai draf `.motion3.json`, lalu di-compile/validasi) — bisa jadi Quick Win berikutnya di Motion Studio.

### 4.5 Ekosistem & interoperabilitas

1. **Kartu karakter V2/V3**: standar de-facto komunitas waifu/roleplay. Impor/ekspor JSON dan PNG (`chara` untuk V2, `ccv3` untuk V3, fallback `.charx`) membuka Lumimi ke ribuan kartu yang sudah ada tanpa membangun pasar sendiri. Pemetaan: persona/system prompt + contoh dialog + alternate greetings + lorebook → state karakter Lumimi; **sheet model tetap terpisah** (jangan mencampur `paramGroups`/`presets` dengan kartu karakter — aturan `SHEET-SYSTEM.md` tetap berlaku). Ekspor kembali harus mempertahankan field yang tidak dipahami (principle: lossless round-trip untuk field asing).
2. **Paket komunitas**: bundel `.lumimi` (zip) berisi kartu karakter + motion/sheet prosedural + preset audio + pengaturan, **tanpa** model berlisensi. Dengan validasi versi skema dan penolakan aset tak dikenal; model Live2D diimpor terpisah oleh user (menghormati lisensi Live2D/model), seperti yang ditegaskan proyek ai-vtuber-desk-pet.
3. **MCP & plugin**: ekosistem 2026 bergerak ke MCP (Open-LLM-VTuber, N.E.K.O) dan plugin SDK (N.E.K.O). Lumimi sudah punya agent tool loop + approval gate yang kuat. Jalur termurah: **klien MCP bawaan** yang setiap tool-nya wajib lewat gate persetujuan yang sama, dibanding membangun sandbox plugin sendiri lebih dulu.
4. **Impor riwayat**: AIRI bisa mengimpor riwayat dari Claude/Grok/Character.AI/SillyTavern `.jsonl`. Untuk Lumimi, impor obrolan (SillyTavern `.jsonl`) sebagai bahan memori/sesi adalah fitur migrasi user yang murah dan menarik.

### 4.6 Emosi

Pemetaan emosi Lumimi saat ini diskrit (direktif `[EMOTION:]`, mood webcam). Model PAD/OCC/ALMA menawarkan:

- **State mood kontinu** (pleasure, arousal, dominance) yang berubah oleh event (appraisal OCC sederhana: pencapaian user, pujian, penolakan, error berulang, kehadiran/kembalinya user) dan **meluruh ke baseline kepribadian** (OCEAN ringan dari persona/kartu karakter).
- Mood memengaruhi **pemilihan motion/expression** lewat sheet (id semantik yang sudah dimiliki model), tempo gerak, dan **keputusan proaktif** (mood karakter sendiri ikut menjadi biaya/keuntungan).
- Semua tetap lewat role space/sheet; tidak ada nama parameter.

Ini bukan sekadar "lebih mirip manusia": ia menyatukan emosi, gerak, dan proaktif dalam satu state yang bisa diuji deterministik (dengan waktu disuntik di test).

### 4.7 Lisensi & kepatuhan

- **Cubism Core proprietary** — Lumimi sudah mengunduh saat setup dan tidak meng-commit; pertahankan.
- **SDK Release License**: individu/usaha kecil di bawah ambang pendapatan umumnya bebas, **kecuali aplikasi ekspansif** (mis. software tracking). Halaman resmi Live2D menyebut konten yang memakai Cubism SDK sebagai antarmuka AI/chatbot untuk memeriksa rencana yang berlaku. Karena Lumimi adalah aplikasi distribusi yang menggerakkan avatar dengan AI, sebaiknya ada catatan kepatuhan yang jelas di `README`/`BACA-SAYA.txt` dan verifikasi ke Live2D sebelum rilis komersial.
- **Model & aset**: jangan pernah membundel model contoh berlisensi; impor oleh user.
- **Plugin/paket pihak ketiga**: perlu kebijakan bahwa paket tidak boleh menyertakan SDK/Core atau aset yang tidak boleh diredistribusi.

---

## 5. Analisis gap Lumimi

### 5.1 Kekuatan yang harus dijaga (jangan dikorbankan)

- Satu exe, satu proses, Rust core in-process — kelas berat aplikasi Electron/Python tidak bisa menandingi ini untuk desktop companion.
- **Model-agnostic**: role space + sheet + MotionRuntime + probe/critic — pesaing cenderung hardcode nama parameter/ekspresi per model; ini adalah parit kompetitif sejati.
- **Agenda lokal tanpa API** — belum ada pesaing sekelas ini yang menggabungkannya dengan companion suara + Live2D.
- **Privasi**: webcam lokal, loopback, AI lokal opsional.
- **Guard & test** yang menjaga kontrak.

### 5.2 Gap dengan dampak terbesar

| Area | Kondisi Lumimi | Pembanding | Akibat bagi user |
|---|---|---|---|
| Identitas & kepribadian | Persona tersebar di pengaturan/prompt; tidak ada manifest karakter yang bisa dibagi | Kartu V2/V3 (SillyTavern, xiaokeai), Steam Workshop (N.E.K.O) | Mengunci konten; tidak bisa memakai kartu komunitas |
| Memori | Fakta JSON maks 120, tanpa jurnal/komitmen/provenance | Miru (markdown, jurnal, komitmen, sleep agent), N.E.K.O (5 dimensi) | Terasa "ingat fakta" bukan "ikut hidup"; sulit diaudit |
| Proaktif | Gerbang ada, tetapi keputusan tidak terlihat & pemicu tidak berbobot | Miru AttentionEngine, riset interruption cost | User tak tahu kenapa dia menyapa; sulit menyetel |
| Suara | Push-to-talk, belum ada barge-in/wake word/VAD | Open-LLM-VTuber, N.E.K.O | Percakapan terasa bergantian kaku; tidak bisa menyela |
| Gerak idle | Blink/breath/gaze ada; sway/weight-shift/micro-expressions belum | AIRI MAGIC1, praktik Live2D | Diam terasa "membeku" di sela klip |
| Emosi | Diskrit; mood tidak mengalir ke gerak & proaktif secara kontinu | PAD/OCC (N.E.K.O, riset) | Reaksi terasa bait-per-bait |
| Ekosistem | Tidak ada impor kartu, paket komunitas, MCP | N.E.K.O plugin/Workshop, Open-LLM-VTuber MCP | Tidak ada flywheel konten |
| Kepadatan aktivitas | Belum ada screen sensing/komitmen otomatis | Miru, Open-LLM-VTuber, N.E.K.O | Proaktif hanya dari jam & mood webcam |
| Jangkauan perangkat | Windows saja | AIRI (PWA/mobile), Miru (Android), N.E.K.O (mobile beta) | Tidak bisa dibawa pindah perangkat |

---

## 6. Rekomendasi berprioritas

Setiap butir menyebut **cara menjaga aturan repo** (model-agnostic, 1 exe,
privasi, i18n, test).

### A. Quick wins (target 0.2.x, masing-masing beberapa hari–1 minggu)

#### A1. Kartu Karakter V2/V3 (impor/ekspor) + lorebook
- **Apa:** modul `src/shared/character-card.ts` (parser/serializer) + `core/src/character_card.rs` (validasi & simpan di `data/characters/`). Baca JSON, PNG tEXt `chara`/`ccv3`, `.charx`/`.charx`-like zip, `.jsonl` SillyTavern (opsional fasenya). Petakan: `name`, `description`, `personality`, `scenario`, `first_mes`, `alternate_greetings`, `mes_example`, `system_prompt`, `post_history_instructions`, `character_book` entries → persona & lorebook (entri dengan keyword, urutan, budget token). Field tak dikenal **dipertahankan** untuk round-trip.
- **UI:** "Impor Kartu Karakter" di Pengaturan/Panel Chat; daftar kartu; tombol ekspor JSON/PNG. Semua string di `dict-id.ts` + `dict-en.ts`.
- **Privasi/keamanan:** isi kartu adalah data tidak tepercaya yang masuk ke prompt — bungkus sebagai data, jangan instruksi sistem yang mengesampingkan kebijakan Lumimi; sanitasi ukuran & encoding.
- **Test:** unit parser untuk contoh sintetis V1/V2/V3/PNG/`.charx` (bukan aset pihak ketiga), round-trip field asing, batas ukuran, i18n parity, tidak ada jaringan.
- **Kenapa duluan:** membuka distribusi konten & migrasi user; tidak menyentuh renderer/motion.

#### A2. Diagnostik Impor Model Live2D
- **Apa:** perluas hasil impor/inspeksi dengan daftar terstruktur: ekspresi/motion yang direferensikan tapi tidak ada, file yang tidak direferensikan, parameter yang tak terpakai, texture atlas di luar batas, sekaligus tautkan ke `rig_report`. UI: kartu ringkas setelah impor + di Inspeksi Model.
- **Kenapa:** AIRI melakukannya; mengurangi friksi "model saya tidak jalan"; murni membaca disk, tidak menyentuh pemetaan role.

#### A3. Log Keputusan Proaktif (Attention Log)
- **Apa:** perpanjang `src/client/pet/proactive.ts` / `brain.ts` agar setiap evaluasi menghasilkan `{waktu, pemicu, keputusan: speak|hold, alasan, budgetSisa}` yang disimpan ringan (ring buffer di memori + ringkasan opsional ke SQLite/JSON). UI di panel Chat/Pet: "Riwayat Sapaan" dengan filter, dan pengaturan budget per pemicu.
- **Test:** waktu disuntik; verifikasi budget, quiet hours, fokus, worker busy tetap menang; tidak mengirim prompt.
- **Kenapa:** fondasi untuk semua evolusi proaktif; murah, auditable, sejalan dengan semangat "Yang Lumimi ingat".

#### A4. Idle Liveliness Prosedural Lanjutan (role-space)
- **Apa:** di `Live2DUserModel` updater ber-gate (yang sudah mengurus blink/breath/gaze), tambahkan overlay aditif yang dikonfigurasi `sheet`/profil: sway tubuh & kepala lambat (2–3 osilator dengan fase acak-tapi-deterministik), weight shift sesekali, saccade pandangan mikro, micro-expression (senyum/alis tipis) berjarak. **Hanya lewat role space** (`pokeRoleRef`/`pokeRoleNorm`), fallback no-op bila role absen, amplitudo di bawah ambang yang mengganggu.
- **Kontrol:** slider "Kelincahan idle" di Pengaturan/Motion Studio; preview di Motion Studio; save ke profil (aditif di sheet, `user > ai`).
- **Test:** snapshot nilai role pada waktu tetap, tidak menimpa (`override`) param yang sedang dipegang motion/lipsync, model tanpa role aman, deterministik dengan seed.

#### A5. Ekspor Memori Markdown + Ekspor Paket
- **Apa:** tombol "Ekspor memori" → Markdown per kategori/fakta dengan id, waktu, sumber (bila ada); "Impor" dengan mode gabung. Sekalian "Ekspor paket" (kartu karakter + preset sheet/motion yang dipilih, tanpa model) sebagai `.lumimi.zip` dengan `manifest.json` berversi.
- **Test:** round-trip, tolak versi lebih baru, tolak file berbahaya (path traversal), tidak butuh jaringan.

#### A6. VMC/OSC Output (mode VTuber)
- **Apa:** pengirim UDP OSC (VMC protocol) opsional dari pose param hasil role mapping ke VTube Studio/OBS; default nonaktif, hanya loopback/LAN yang diizinkan user. Sertakan pemetaan role→nama parameter target yang bisa diedit user (tetap tanpa hardcode model di logika inti).
- **Test:** serializer OSC diuji dengan byte yang diharapkan, tanpa socket nyata di test.

### B. Medium bets (0.3.x)

#### B1. Suara: Barge-in + VAD + Turn Detection Lokal
- **Tahap 1:** VAD ONNX (Silero) di Rust core atau WebAudio worklet + state machine giliran: saat TTS berbunyi dan VAD mendeteksi suara berdurasi X ms, kirim `interrupt` → hentikan playback, batalkan stream LLM/TTS, simpan hanya teks yang sudah terdengar ke transkrip. Guard backchannel (energi pendek/1 suku kata diabaikan).
- **Tahap 2:** turn detection berbasis model (Smart Turn v3 ONNX bila lisensi & ukuran cocok — BSD-2, ±8 MB) menggantikan timer hening; endpointing adaptif.
- **Tahap 3:** wake word opsional (openWakeWord ONNX) di mode Pet; default PTT tetap.
- **Tahap 4:** mode headphone/speaker sederhana; jangan klaim AEC penuh.
- **Arsitektur:** tetap di dalam proses (ONNX Runtime sudah dipakai SuperTonic), tanpa sidecar; keputusan suara tetap satu pemilik (aturan speech ownership di `ARSITEKTUR-TARGET.md`).
- **Test:** state machine dengan audio sintetis/sinyal; barge-in membatalkan tepat sekali; riwayat hanya memuat yang terdengar; tidak ada panggilan jaringan.

#### B2. Memori v2: Jurnal, Komitmen, Provenance, Sleep Agent
- **Skema aditif:** `companion-memory.json` tetap kompatibel; tambah (`journal[]`, `commitments[]`, `reflections[]`, `meta` per entri: `sourceSession`, `createdAt`, `confidence`, `lastUsedAt`, `replacesId`). Atau tabel baru di `daily.sqlite3` bila lebih pas (jurnal = data harian). Jangan perbesar tanpa batas: eviksi berdasarkan `lastUsedAt` × `confidence`.
- **Jurnal:** ringkasan satu hari (dari agenda selesai + percakapan) ditulis saat idle/malam; user bisa koreksi/hapus.
- **Komitmen:** deteksi kalimat janji ("nanti aku kirim…") secara lokal/LLM role `memory`, sinkron opsional dengan item agenda (dengan konfirmasi user, bukan otomatis memenuhi agenda).
- **Sleep Agent:** job terjadwal lokal (mirip agenda scheduler) saat idle + quiet hours: merge duplikat, kontradiksi lewat `replacesId`, ringkasan mingguan. Biaya dijaga budget token; bisa dimatikan.
- **Provenance & audit:** tampilkan "asal" di panel "Yang Lumimi ingat".
- **Test:** migrasi skema lama, eviksi, koreksi, grep teks; mock LLM untuk ekstraksi; tidak menulis `data/config.json` di test.

#### B3. Mood Kontinu (PAD) + Appraisal OCC + Kepribadian
- **Apa:** `src/client/character/mood.ts` (state P, A, D; baseline dari persona/OCEAN ringan; decay dengan waktu yang bisa disuntik) + appraisal event sederhana (user memuji, tugas selesai, user kembali lama, error beruntun, agenda terlewat). Mood → bobot pemilihan motion/ekspresi (lewat id semantik sheet), tempo liveliness, dan bobot proaktif.
- **Guard:** directive `[EMOTION:]` tetap ada; mood memperkaya, bukan mematikan. Semua pemetaan lewat role/sheet.
- **Test:** PAD klamp [-1,1], decay ke baseline, deterministik dengan waktu palsu, mood tidak menulis param absolut di luar jalur yang diizinkan.

#### B4. Klien MCP + Tool Registry yang Sama
- **Apa:** impor server MCP (stdio lokal atau HTTP loopback) → daftarkan tool Dinamis ke registry agent; semua tool mutasi tetap lewat kartu persetujuan + allowlist sesi; tool read-only dapat ditandai aman eksplisit. UI: daftar server MCP, status, izin per tool; string i18n.
- **Keamanan:** server lokal dijalankan sebagai child process terisolasi? Minimal: kebijakan path & argumen, batas output, audit log pemanggilan, persetujuan eksplisit saat pertama. Jangan pernah auto-approve.
- **Test:** manifest tool palsu; pemanggilan ditolak tanpa approval; tidak ada jaringan di test.

#### B5. Studio: Rekam Gerak Sederhana → `.motion3.json`
- **Apa:** meniru sebagian workbench AIRI: di Motion Studio, pengguna dapat merekam gerakan (drag preview/hotkey/keyboard) menjadi kurva keyframe, lalu `motion-compiler`/validator memeriksa dan menyimpannya sebagai motion native. Tidak perlu mocap kamera dulu.
- **Test:** compiler round-trip, validasi motion, guard nama parameter lewat role space.

### C. Long bets (0.4+ / eksperimen)

1. **Screen sensing lokal** (ala Miru/Open-LLM-VTuber) — hanya jika ada desain privasi kuat: sampling jarang, lewati frame identik, screenshot **tidak pernah keluar dari mesin** (idealnya diproses pada snapshot yang segera dibuang; yang disimpan hanya teks aktivitas), opt-in per aplikasi, indikator merekam yang jelas. Ini membuka komitmen otomatis & proaktif berbasis aktivitas. Harus lewat audit aturan privasi repo (bahkan di `AGENTS.md` saat ini tertulis aturan untuk webcam; aturan setara untuk layar perlu ditambahkan eksplisit).
2. **Multi-perangkat**: jangan bangun cloud. Opsi realistis: ekspor/impor paket, folder sinkron (OneDrive/Drive milik user) dengan file perangkat yang digabung, atau server self-hosted opsional dengan kode undangan ala Miru. Itu pun setelah memori v2 punya format stabil & konflik.
3. **Aplikasi mobile/PWA**: stage web + backend loopback belum bisa tanpa server; jangan janjikan sampai ada desain sync.
4. **Computer use (UIA + OCR lokal)**: bangunan besar; risiko tinggi. Jika dilakukan, wajib: approval per aksi, batas aplikasi, audit log, ringkasan aksi tak diketahui (pelajaran AIRI: "unknown outcome" harus dilaporkan jujur, bukan diasumsikan sukses), dan tidak ada jaringan otomatis.
5. **Plugin sandbox / pasar**: perlu manifest, izin, tanda tangan, review; mulai dari paket komunitas datar (A5) + MCP (B4).
6. **Mocap wajah lokal** (opsional, tracker ringan) → menggerakkan head angle/look-at lewat role space; tetap di mesin.
7. **Game companion** (Minecraft dsb.) sebagai plugin eksternal, bukan inti.

---

## 7. Yang sebaiknya **tidak** dilakukan

- Meniru SaaS cloud/default-upload (bertentangan dengan identitas privasi Lumimi).
- Mengejar full-duplex speech-to-speech model besar (Moshi dsb.) sebagai pengganti pipeline — berat, butuh GPU, melanggar "satu exe kecil".
- Hardcode nama parameter/ekspresi per model untuk fitur baru (melanggar aturan inti); selalu role space/sheet, fallback no-op.
- Menggabungkan `paramGroups` dan `presets`, atau menyimpan kartu karakter ke dalam sheet model.
- Plugin/tool MCP dengan auto-approve atau tanpa audit.
- Mengunggah screenshot/webcam/audio mentah ke provider tanpa pilihan sadar user.
- Membundel model contoh berlisensi atau Cubism SDK/Core ke paket distribusi.

---

## 8. Usulan urutan rilis

| Rilis | Tema | Isi |
|---|---|---|
| **0.2.0 — Karakter & Ketenangan** | Interoperabilitas + proaktif yang terlihat | A1 kartu V2/V3 + lorebook, A2 diagnostik impor, A3 attention log, A4 idle liveliness, A5 ekspor memori/paket, A6 VMC/OSC |
| **0.3.0 — Suara & Ingatan** | Percakapan natural + memori hidup | B1 barge-in/VAD/turn detection, B2 memori v2 (jurnal, komitmen, provenance, sleep agent), B3 PAD/OCC, B5 rekam gerak |
| **0.4.0 — Ekosistem** | Tool & konten | B4 MCP client, paket komunitas dengan registry lokal, (eksperimen) screen sensing lokal opt-in, (eksperimen) sinkron folder/self-host |

Setiap rilis mengikuti definisi selesai repo: `bun run build` bersih, `bunx tsc --noEmit` bersih, `bun run test` hijau (unit + guard), `cargo test --workspace` hijau, i18n parity, tanpa test berjaringan atau menulis `data/config.json`, serta pembaruan dokumen (`README-ID.md`, `CHANGELOG.md`, `MODES.md`/`MOTION-SYSTEM-SPEC.md` bila kontrak berubah) pada commit yang sama.

---

## 9. Cara mengukur keberhasilan (benchmark internal, tanpa jaringan)

| Area | Metrik | Cara uji |
|---|---|---|
| Memori | akurasi retrieval (single-hop, multi-hop, temporal, koreksi, "lupakan"), token prompt rata-rata, latensi retrieval | set data sintetis kecil + provider `mock` (gaya LoCoMo/LongMemEval versi mini) |
| Proaktif | rasio diterima vs diabaikan, jumlah sapaan/jam, kepatuhan budget, waktu tanggap setelah "tertunda" | attention log + simulasi waktu |
| Suara | latensi barge-in (ms), false interruption rate, waktu ke kata pertama TTS | audio sintetis & state machine; perangkat nyata dicatat terpisah seperti catatan verifikasi 0.1.3 |
| Idle motion | tidak ada "beku" (varians parameter per jendela waktu), tidak ada tabrakan dengan motion/lipsync | snapshot deterministik + preview manual |
| Kartu karakter | round-trip fidelity field asing, cakupan V1/V2/V3 | unit test fixture sintetis |

---

## 10. Sumber utama

**Proyek**
- AIRI — https://github.com/moeru-ai/airi (README, catatan rilis v0.12.0-beta.5, dokumentasi arsitektur/ekosistem)
- Open-LLM-VTuber — https://github.com/Open-LLM-VTuber/Open-LLM-VTuber (README, catatan rilis 1.2.0)
- N.E.K.O — https://github.com/Project-N-E-K-O/N.E.K.O (README multi-bahasa, halaman Steam)
- Miru — https://github.com/poeticmedia/Miru dan https://github.com/kiyotakali/Miru (README, `attention_engine.py`)
- l2dpet — https://github.com/jinsc123654/l2dpet
- Soul of Waifu — https://github.com/jofizcd/Soul-of-Waifu
- LangCore Live2D Studio — https://github.com/Misakago/langcore-live2d-studio
- aituber-kit, ChatdollKit, Ikaros-521/AI-Vtuber, xiaokeai, my-neuro, ChatWaifu_Mobile, zhuomianling, Warashi, ai-vtuber-desk-pet, ViviPet, LLM-Live2D-Desktop-Assitant, awesome-ai-companion — README masing-masing di GitHub.

**Riset & standar**
- TMLR 2026, *When Should the Agent Speak? A Survey of Intervention Timing for Always-On AI Assistants* (OpenReview).
- *Ask Less, Ask Better: Allocating User Attention in Proactive LLM Agents with Interruption Budgets* (arXiv 2610.24411, Okt 2026).
- Mehrabian (1996) PAD; Ortony–Clore–Collins (OCC); ALMA (Gebhard, 2005) — ringkasan di literatur PAD/OCC aplikatif.
- Character Card V2/V3 spec (SillyTavern community) — ringkasan spesifikasi & field.
- Dokumentasi/turn detection Pipecat (Smart Turn v3) & LiveKit Agents; Moshi (Kyutai).
- Mem0, Zep, Letta, MemOS, EverMemOS — halaman riset/benchmark LoCoMo, LongMemEval, BEAM (2026).
- Live2D Cubism — halaman lisensi SDK Release License & panduan idle motion/breathing/auto-blink.

**Internal Lumimi**
- `README-ID.md`, `CHANGELOG.md` (0.1.0–0.1.3), `docs/RENCANA-DAILY-COMPANION.md`, `docs/ARSITEKTUR-GAP.md`, `docs/MODES.md`, `docs/AGENT-HARNESS.md`.
