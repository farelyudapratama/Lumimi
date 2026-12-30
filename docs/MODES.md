# Mode dan layanan Lumimi

## Mode aktif dan teardown

Server menyimpan satu pilihan mode aktif. `modeGet` dan `modeSet` memakai
IPC `get_mode` dan `set_mode` di shell, dengan jembatan `GET/POST /api/mode`.
Nilai sah adalah `stage` (Chat, default server), `vtuber`, `assistant`,
dan `pet`. Start feed VTuber juga menyetel mode server ke `vtuber`.

| Operasi | Perilaku |
|---|---|
| Ganti panel | `static/js/mode-runtime.js` melepas panel lama, polling milik panel, dan speech panggung sebelum memasang panel berikutnya. UI mulai di Chat. |
| Tinggalkan VTuber | Klien melepas feed dan meminta stop. Core juga menghentikan VTuber saat mode server berpindah dari `vtuber`. |
| Tinggalkan Assistant | Workbench melepas listener, polling, dan stream UI. Core Assistant tetap tersedia untuk tugas aktif, CLI, dan hand-off dari Chat. |
| Tinggalkan Pet | Panel utama melepas listener dan polling. Overlay ditutup lewat kontrol Tutup atau `POST /api/pet/close`. |

Saat masuk ke Pet, panel hanya membuka jendela otomatis bila karakter sudah
siap dan status menyatakan Pet belum berjalan. Tanpa karakter, pilih
**Pilih karakter** untuk mengimpor atau memuat model. **Kembali ke Chat**
memulihkan draf dan posisi gulir. Jendela Pet tetap terbuka.

Status mode menyertakan `active`, status VTuber dan Pet, serta placeholder
Assistant. Status Worker yang sebenarnya tersedia di `GET /api/assistant/status`.
Guard proaktivitas panggung menahan idle, away, return, dan mood saat
mode selain `stage`. Di Chat, guard juga memeriksa status Worker melalui
[worker-status.ts](../src/client/agent/worker-status.ts). Serah terima
yang sedang berlangsung, `busy`, atau satu izin tertunda sudah cukup
untuk menahan komentar spontan. Bila pembacaan gagal, sumber yang masih
tersedia tetap diperiksa. Input eksplisit dan pengingat lokal tetap
berjalan. Pet memiliki governor sendiri.

## Tata letak Assistant

Activity bar dan rail proyek berada di kiri. Workbench menempati kolom tengah
dengan transcript, approval, dan composer. Dock kanan berisi panggung Live2D
di atas tab Review, Terminal, Browser, dan Memory. Pembagi dock bisa digeser,
dan dock bisa dilipat menjadi kapsul status. Kode tata letak ada di
`static/index.html`, `static/css/workbench.css`, dan
`src/client/agent/panel/workbench.ts`.

## Multi-session assistant (2026-09-07, dipersist 2026-10-07)

Riwayat sesi bernama di `data/assistant-sessions.json`
(`{active, sessions: [{id, name, workDir, ts, messages}]}`, cap 20 sesi,
migrasi sekali dari `assistant-history.json` lama + arsip `.bak`):

- Store: `core/src/agent/sessions.rs` (`sessions::load/create/switch_to/remove/
  messages/append/ensure_run_session` — path injectable untuk test).
  Auto-nama sesi = pesan user pertama (40 char), fallback tanggal. Tulis
  atomic tmp→rename.
- **Transcript dipersist.** Ask yang diterima menulis pesan user sebelum loop.
  Balasan Assistant ditulis saat tersedia, termasuk pada resume setelah izin
  dan pembatalan. Kegagalan LLM dapat menyisakan pesan user. Detail tool
  tersedia melalui event runtime dan store observability.

- **Sesi run per app dibuka** (`ensure_run_session`, memo per-proses): sesi
  agent BARU dibuat lazy saat permukaan pertama menyentuh agent (start panel,
  hand-off chat, atau CLI start) — dibuka lagi = sesi baru. Hand-off
  chat/panggung (`POST /api/assistant/ask {text, session:"run"}`) SELALU
  berlabuh ke sesi run aplikasi, terpisah dari sesi manual pilihan user di
  rail — user bebas bikin/switch sesi lain tanpa konflik; hand-off chat
  berikutnya menarik ikatan kembali ke sesi run. Yang dibawa lintas sesi
  adalah long-term memory (companion-memory), bukan transcript sesi lain.
- API: `GET /api/assistant/sessions`, `POST /api/assistant/sessions/new
  {workDir?}`, `POST /api/assistant/sessions/switch {id}`,
  `POST /api/assistant/sessions/delete {id}`. New dan switch menyimpan
  pilihan di disk lebih dahulu lalu mencoba mengikat runtime dan menghidrasi
  `rt.history`. Jika runtime sibuk, pengikatan mengembalikan 409 meski
  store sudah berubah. Delete menghapus sesi terikat saat slot bebas, lalu
  runtime pindah ke sesi pengganti atau lepas bila store kosong.
- **Pindah sesi TIDAK mematikan runtime** (kontrak mode utuh): handler
  menghidrasi `rt.history` dan mengikat ID via `assistant::bind_session`.
  Panel menangkap event DOM `agent:session-changed`
  (dilempar `projek.ts` — dan brain setelah hand-off chat) dan hydrate ulang
  transcript dari `/history`. Masuk mode Assistant ke-N (setelah stop)
  meng-hydrate ulang transcript sesi terikat, bukan mulai kosong.
  `bun run agent` ikut membuka sesi aktif tanpa perubahan.

## Status dan pembatalan Assistant

- `GET /api/assistant/status` menyajikan `running`, `busy`, `activeTask`,
  `pendingApprovals`, `plan`, `lastEvent`, dan metadata registry tool. Rail
  memakai pembaca yang sama dengan Chat dan Workbench. Rail memeriksa
  setiap empat detik di luar Assistant. Di Assistant, Workbench memeriksa
  setiap dua detik. Pembacaan bersamaan memakai satu request. Aksi dan
  kembalinya fokus jendela memicu penyegaran. Status gagal dibaca ditandai
  tidak diketahui.
- **Lihat pekerjaan** dan **Tinjau izin** di panggung membuka Workbench
  melalui pergantian mode biasa. Saat slot terisi, `POST /api/assistant/start`
  mengembalikan `attached: true` dan mempertahankan tugas, izin, sesi, folder
  serta bus event. Kembali ke Chat mempertahankan draf dan posisi gulir.
- Tombol tinjau memfokuskan kartu pertama yang masih menunggu izin. Tekan
  angka saat berada di kartu untuk memilih opsi, lalu Enter untuk konfirmasi.
  Navigasi ke panel lain tidak mengirim keputusan. Pengguna bisa mengetik
  draf di Workbench ketika sibuk. Kirim tersedia setelah slot bebas.
- `POST /api/assistant/cancel` menargetkan tugas aktif. Saat tugas berjalan,
  sinyal dibaca oleh loop, panggilan LLM yang bisa dibatalkan, dan
  `run_command`. Saat menunggu approval, cancel membuang kartu dan melepas
  slot langsung. Runtime tersedia untuk tugas berikutnya.
- `POST /api/assistant/stop` mengakhiri runtime dan membersihkan approval,
  allowlist, serta undo di RAM. Sesi tersimpan dapat dihidrasi kembali.
  Gunakan cancel untuk membatalkan eksekusi yang sedang berjalan.

## AI VTuber

Implementasi feed dan koneksi ada di `core/src/vtuber.rs`.

| Provider | Kredensial | Sumber event |
|---|---|---|
| `mock` | tidak perlu | interval 6 dtk: chat acak; setiap ke-5 donasi |
| `twitch` | nama channel (token opsional — anonim `justinfan`) | IRC `wss://irc-ws.chat.twitch.tv:443`; CAP tags; PING→`PONG :tmi.twitch.tv`; PRIVMSG diparse (tags `display-name` menang); auto-reconnect 5 dtk |
| `youtube` | API key + video ID yang sedang live | `videos.list(liveStreamingDetails)` → `activeLiveChatId` → poll `liveChatMessages.list` (part `snippet,authorDetails`), hormati `pollingIntervalMillis` (min 5 dtk); `superChatEvent`/`superStickerEvent` → **donasi** |

Endpoint: `POST /api/vtuber/start|stop`, `GET /api/vtuber/events?since=<id>`
(ring buffer 500 event), `POST /api/vtuber/mock-event` (simulasi dari UI),
`POST /api/vtuber/config` (persona/cooldown/flag respond live tanpa restart),
`POST /api/vtuber/operator` (instruksi streamer → antrean operator §7).

Behavior engine (`core/src/vtuber_scheduler.rs`, §7 ARSITEKTUR-TARGET):
SATU scheduler di server — audience chat = suppression (dedup 30 dtk +
cooldown `#vt-cooldown`), donasi = antrean FIFO-20 (penuh → item baru
DITOLAK dengan feedback feed, tidak silent-evict), operator = antrean
sendiri (masuk walau respond mati); satu active slot — donation selalu
didahulukan dari operator, item aktif tidak dipreempt; LLM role "chat"
server-side, slot ditahan selama estimasi bicara (`speech-timing`).
Balasan masuk feed sebagai event `agent`. Dua klien hanya render+speech:
app utama memutar balasan via `window.__debugSpeak` (kelas speech
"vtuber") selama overlay OBS tidak on-air (heartbeat `/api/vtuber/overlay`
→ `overlay:true`); `vtuber.html` (overlay, stack render baru Pixi 8 +
Cubism 5) memutar sendiri versinya saat on-air.

Filter chat (moderasi komentar, `core/src/chat_filter.rs`): komentar
audience yang lolos suppression DILEWATI dua lapis sebelum diproses LLM —
(1) blocklist kata/frasa milik user (section `chatFilter` di
data/config.json, diedit dari **Siaran → Filter Chat**; cocok
case-insensitive sebagai bagian teks), (2) mesin keputusan opsional
(`useDecision`): koneksi SystemOne (Jev cloud / Laya lokal) dengan role
`moderation` didahulukan lewat `v1/systemone` (pola sama dengan role
`behavior`). Jika SystemOne yang memenuhi syarat tidak ada, jalur LLM
dibuka oleh koneksi enabled yang menandai `moderation` secara eksplisit.
Setelah gate terbuka, jalur LLM mengikuti routing role umum, termasuk
kandidat wildcard.
Komentar yang ditahan tetap tampil di feed (transparansi) plus event
system alasannya, tapi tidak dibalas. Aturan tambahan bebas user
(`extraRules`) ikut jadi instruksi mesin. Fail-open: mesin gagal,
timeout (10 dtk), atau jawaban tak terbaca → komentar diteruskan dengan
catatan throttled di feed, blocklist lokal tetap jalan.

## AI Assistant

Runtime berada di `core/src/agent/assistant.rs`.

- **Satu slot eksekusi.** `ask` memberi tugas aktif ID `t_n`. Ask baru
  ditolak selama slot sibuk atau menunggu approval. `parkedTasks` di status
  berupa array kosong. Approval mempertahankan slot sampai tugas dilanjutkan
  atau dibatalkan.
- **Ubah tugas.** `POST /api/assistant/modify {taskId?, text}` memakai slot
  aktif, terlepas dari ID yang dikirim. Core membatalkan tugas yang berjalan
  secara kooperatif dan mencoba menjalankan pengganti setelah slot bebas.
  Jika menunggu approval, kartu dibuang dan slot langsung dilepas. Saat idle,
  teks dijalankan sebagai tugas baru.

- Registry `TOOLS` di `core/src/agent/loop_.rs` memuat **35 tool**:
  15 tool kerja (`list_dir`, `read_file`, `search_code`,
  `git_diff`, `write_file`, `edit_file`, `delete_file`, `run_command`,
  `lumimi_setting`, `update_plan`, `remember`, `recall`, `memory_recall`, `run_history`,
  `spawn_subagent`) + 11 tool browser CDP
  (`browser_status/open/navigate/inspect/click/type/history/screenshot/tabs/close/grant_private`)
  + 4 tool motion (`motion_analyze/validate/save/verify`) dan 5 tool integrasi
  (`extensions_list`, `skill_read`, `mcp_list`, `mcp_call`, `desktop_action`).
  Lihat [menyiapkan integrasi](ASSISTANT-INTEGRATIONS.md).
  Level `safe` jalan otomatis; `mutating` ditahan server sampai approval user.
- Protokol LLM memakai direktif teks atau native function-calling pada jalur
  provider yang mendukungnya. Parser menoleransi JSON longgar dan memberi tahu
  model ketika argumen dipulihkan dari payload terpotong.
- Hasil tool masuk ke konteks untuk iterasi berikutnya. Loop membatasi
  iterasi hingga 25 per eksekusi atau resume dan 60 panggilan AI per tugas
  termasuk subagent. Instruksi dibatasi 24.000 karakter. Saat memangkas
  konteks, core mempertahankan tujuan pengguna terbaru.
- Panel menampilkan teks dahulu. Koneksi OpenAI, Groq dan kompatibel dengan
  `stream: true` dapat menampilkan pratinjau SSE `preview` ketika model
  mengawali jawaban dengan `FINAL:`. Pratinjau bersifat sementara. Panel
  menggantinya dengan jawaban akhir dan tidak menyimpannya ke riwayat.
  Tanpa penanda atau dukungan streaming, teks tampil saat jawaban lengkap.
  Jika koneksi terputus, panel mengikuti status tanpa mengulang tindakan.
  Pengalihan POST hanya berlaku untuk endpoint SSE yang mengembalikan 404/405.
- **Bacakan kesimpulan** aktif secara bawaan. Sakelar **Teks saja** tersimpan
  di profil webview dan hanya memengaruhi Assistant. Panel memakai reaksi
  visual selama bekerja, tanpa panggilan AI untuk komentar. Sesudah teks
  tampil, karakter dapat membacakan maksimal dua kalimat awal dari paragraf
  pembuka. Kartu izin tidak dibacakan.

- Jika rencana sudah disusun untuk tugas berjalan, rencana harus disetujui
  sebelum mutasi pertama. Gerbang izin tool tetap berlaku setelahnya.
  Menolak rencana, login atau captcha menghentikan tugas. Menolak satu
  alat memberi kesempatan kepada Asisten untuk mencoba langkah lain.
- Approval: `POST /api/assistant/approve {id, approve, always}` — mengeksekusi
  tool lalu melanjutkan reasoning; menolak memasukkan pesan "User MENOLAK".
  Varian streaming `POST /api/assistant/approve-stream` (SSE) mengirim
  hasil dari lanjutan reasoning dan dipakai panel. Opsi `always` =
  allowlist SESI (kosong lagi di `stop()`), dengan kunci yang TIDAK seragam:
  tool lain per nama tool, `run_command` per **perintah persis**, dan
  `write_file`/`edit_file`/`delete_file` per **folder induk path** —
  menyetujui satu file bukan berarti seluruh workdir terbuka sesi ini
  (label kartu izin menyebut foldernya).
- Sandbox: `safePath` mengunci path di dalam folder kerja; `run_command`
  asinkron dengan timeout **per panggilan** (arg `timeout`, 1–600 dtk,
  default 120 — naikkan untuk build/test), output dipangkas 12 KB (server
  tetap responsif selama perintah jalan; pembatalan user meng-kill child
  seketika). Command line yang dicatat ke store observability dimasked pola
  rahasianya (token panjang, `--api-key=…`). Tetap: shell = akses penuh
  mesin — hanya izinkan perintah yang kamu pahami.
- `lumimi_setting` mengubah satu pengaturan Companion (`tone`, `goal`,
  `briefing`, `suggestions`, `quietStart`, `quietEnd`) atau inisiatif
  (`idleSpeak`, `awaySpeak`, `returnSpeak`) tanpa folder kerja. Model tidak
  menerima isi `config.json`. Izin berlaku sekali. Mulai ulang agar seluruh
  tampilan memakai nilai yang baru.
- `browser_screenshot` menyimpan bukti maksimal 64 MiB; batas penuh
  menolak penyimpanan baru tanpa menghapus berkas pengguna. Profil browser
  meminta Chromium membatasi cache disk 32 MiB dan cache media 16 MiB.
- Status ringkas Chat (panel aktif, status Assistant/VTuber/Pet) hanya memuat
  fakta layanan. Chat dan Pet desktop berbagi sesi. Penyerahan tugas ke
  Assistant membawa konteks terpilih ke sesi kerja terpisah. Sesi baru dan
  perpindahan folder melepas izin sesi yang lama.
- Anggaran LLM per tugas 60 panggilan (termasuk subagent); batch
  `spawn_subagent` sendiri di-cap **24 panggilan gabungan** supaya
  delegasi besar tidak melapiskan budget orchestrator.

### Panel Assistant

[`src/client/agent/panel/`](../src/client/agent/panel) dibundel sebagai
`window.__agentPanel`. Workbench memasang view, transcript, aktor karakter,
stream, dan tab dock.

- **Transcript dan izin.** `/ask-stream` dan `/approve-stream` saat ini
  mengirim `speak` bila ada, `delta` berisi jawaban utuh, dan `done` saat
  hasil tersedia. Panel mengikuti event runtime melalui `/events?since=`,
  termasuk tugas dari CLI atau Chat. Kartu approval dan plan diambil dari
  polling `/status` (setiap 2 detik).
- **Koneksi terputus.** Bila stream belum menerima event dan status segar
  menyatakan slot bebas, panel dapat mengirim ulang lewat `/ask` sekali.
  Bila event sudah diterima, panel mengikuti bus tanpa mengirim ulang.
- **Review dan Undo.** Snapshot `write_file`, `edit_file`, dan `delete_file`
  disimpan di RAM, hingga 20 entri. Satu entri per path menyimpan kondisi
  sebelum rangkaian perubahan sampai di-revert. Daftar tersedia lewat
  `GET /api/assistant/undo` dan file dikembalikan lewat
  `POST /api/assistant/revert {id}`. Efek `run_command` di luar cakupan
  undo. Tab Terminal menyajikan command dan output.
- **Observability.** `data/agent-store.db` mencatat run, langkah rencana, dan
  tool secara fail-soft. Riwayat tersedia melalui `/api/assistant/runs`
  dan tool `run_history`.

## Agenda lokal di Chat dan Pet

Chat teks bisa berjalan sebelum model Live2D siap. Untuk balasan AI, Chat
tetap memerlukan koneksi yang berfungsi. Untuk perintah berikut,
`src/client/shell/agenda.ts` memproses teks di perangkat sebelum klasifikasi
intent, memori, dan panggilan LLM. Perintah tetap bisa dipakai saat toggle
otak mati.

| Contoh di Chat | Hasil |
|---|---|
| `Catat beli kopi` | Catatan tanpa waktu |
| `Ingetin gue minum 10 menit lagi` | Pengingat satu kali |
| `Ingatkan rapat besok jam 15.30` | Pengingat dengan jam lokal |
| `Ingatkan rapat Senin jam 9` | Senin terdekat saat jam 9 belum lewat |
| `Ingatkan rapat setiap Senin jam 9.30` | Pengingat mingguan |
| `Ingatkan rapat tanggal 2028-02-29 jam 9` | Tanggal lengkap (tahun-bulan-hari) dan jam lokal |
| `Fokus 25 menit` | Pengingat istirahat |
| `Agenda` | Daftar yang belum selesai, diurutkan berdasarkan tenggat |

Tombol Catat dan Ingatkan memakai draf di kolom pesan. Pengingat seperti
`Ingatkan besok pagi rapat` membuka pilihan waktu di jendela utama.
**Selesai** mencatat penyelesaian dan memajukan pengulangan menurut jam
lokal. **Urungkan** berlaku tujuh detik bila belum ada perubahan lain.
**Tunda 10 menit** dan **Besok** hanya menggeser kejadian yang sedang tampil.
Timer fokus dihitung dari tenggat absolut. Fokus, jam tenang, mode siaran
dan izin Worker menahan sapaan spontan. Pengingat yang diminta tetap tampil.
Jam tenang memakai waktu lokal dan bisa melintasi tengah malam.
Saat pengingat jatuh tempo, **Buka di Assistant** mengisi draf untuk ditinjau.
Pengingat tidak otomatis mengirim tugas ke AI. Tombol **Google Calendar**
meminta konfirmasi sebelum membuka satu acara di browser utama. Durasi awal
30 menit; tinjau dan simpan di Google. Pengulangan dan perubahan tidak disinkronkan.

Di Chat, kalimat seperti `Aku harus mengirim laporan besok` bisa memunculkan
**Tambahkan ke Agenda** di bawah pesan pengguna. Pengenalan pola ini lokal,
tetapi pesan tetap masuk percakapan AI seperti biasa. Tawaran mengikuti
izin sapaan dan pemeriksaan gangguan. Lumimi menyalin teks ke draf tanpa
menebak jamnya. **Salin ke Agenda** di Memori membuka editor yang sama.
Keduanya baru menulis catatan atau pengingat setelah pengguna memilih **Simpan**.

Desktop menyimpan agenda di `data/daily.sqlite3`. Core membangunkan kedua
jendela melalui `agenda-changed`. Jendela utama menampilkan pengingat.
Pet memberi isyarat bila jendela utama tersembunyi. Saat aplikasi ditutup,
pengingat yang terlewat muncul pada pembukaan berikutnya. Browser dev
menggunakan `lumimi.daily.v2` di profil dan origin tersebut. STT mengikuti
pengaturan provider sebelum agenda menerima transkrip.

### Rutinitas dan pintasan

**Rutinitas dan ringkasan mingguan** membuka editor pengingat berulang.
Pagi memakai jam 08.00 dan malam jam 20.00 sebagai isian awal. Jam, judul
dan frekuensi bisa diubah sebelum menyimpan. Ringkasan mencakup hari ini
dan enam tanggal lokal sebelumnya. Penyelesaian yang diurungkan dikeluarkan
dari perhitungan. Target nol mematikan tampilan kemajuan.

Jika diizinkan, Lumimi mencari judul yang selesai pada tiga tanggal berbeda
selama tujuh hari tersebut. Timer, fokus, pengingat berulang dan judul yang
masih terbuka dikecualikan. Hanya tindakan simpan di editor yang membuat
pengingat baru. Menonaktifkan saran menghentikan perhitungan berikutnya.

**Integrasi Windows** tersedia di pengaturan AI. Pilihan startup, baki,
notifikasi dan pintasan awalnya mati. Ctrl + Alt + L membuka Chat dan
memfokuskan kolom pesan. Ctrl + Alt + N membuka jendela catatan cepat.
Enter menyimpan satu catatan lokal dan Esc membatalkan. Klik kiri ikon
baki untuk memulihkan jendela. Klik kanan untuk memilih catatan atau keluar.
Pengingat Windows menampilkan jumlah tenggat baru tanpa isi agenda.
Keluar sepenuhnya menghentikan penjadwal sampai peluncuran berikutnya.

**Integrasi Linux** menyediakan startup opsional dan notifikasi lewat
`notify-send` bila sesi desktop mendukungnya. Linux preview belum punya baki
atau pintasan global. Menutup jendela utama mengakhiri aplikasi.

## Afinitas per karakter

Di **Pengaturan → Karakter → Afinitas** pengguna bisa mengaktifkan gaya
hubungan untuk Chat, Pet yang terhubung ke Chat, dan sapaan spontan panggung.
Default mati. Skor awal 50; batas tahapnya 0–20 dingin, 21–39 menjaga jarak,
40–60 saling mengenal, 61–79 akrab, 80–100 sangat dekat. Opsi respons lebih
berani hanya mengubah gaya di kedua ujung. Gaya ikut konteks pembicara dan
Animation Director. Pemilihan klip tetap keputusan Director.

Slider dan sakelar langsung tersimpan di `localStorage` per `modelKey()`
(`lumimi.affinity.v1:`). Perubahan jalur model dapat menghasilkan kunci baru.
Mematikan fitur mempertahankan skor. Tombol kembali ke 50 menetralkan skor.
Fitur ini tidak menyimpan teks. Penyesuaian otomatis mengenali ungkapan langsung
Indonesia/Inggris. Bila System One lintas fitur aktif, permintaan klasifikasi
Chat juga menilai konteks seperti apresiasi, candaan dan permintaan maaf.
Penurunan skor hanya berlaku untuk penghinaan langsung yang dikenali aturan.
Skor baru berlaku untuk respons itu dan disimpan setelah balasan sukses.
Jeda memori, pembatalan, percobaan ulang, pergantian karakter, atau penyuntingan
skor selama permintaan mencegah penulisan lama. Sapaan spontan tidak mengubah skor.

- Penyesuaian dibatasi +9 dan −12 per sesi 30 menit, jeda 10 menit per jenis
  interaksi. Sesudah rekaman awal, perpindahan tahap otomatis memakai pita
  tiga poin agar gaya stabil. Slider tetap dapat diatur langsung.
- Kehangatan kembali mendekati 50 selama jeda tanpa mengurangi kedekatan.
  Ketegangan mereda lewat waktu, permintaan maaf atau interaksi baik.
  Suasana memengaruhi gaya, arahan Director, reaksi sentuhan Pet dan nada
  netral suara bila emosi suara aktif. Emosi eksplisit tetap diprioritaskan.
- Panel menampilkan tren sesi dan jumlah hari berbeda (UTC). Penanda 3, 7
  dan 30 hari bersifat opsional dan tidak harus berurutan. Reset ke 50
  menghapus riwayat afinitas karakter. Afinitas tidak mengubah izin alat.

### Pengenalan penonton VTuber

Di desktop, sakelar terpisah di panel VTuber berlaku sampai karakter berganti
atau aplikasi ditutup. Twitch dan YouTube memakai ID akun dari platform. Bila
ID tidak tersedia, nama tampilan saja tidak cukup untuk mengenali penonton.
Setelah balasan berhasil, `data/viewer-visits.json` menyimpan hash gabungan
karakter, platform dan ID akun, jumlah hari serta waktu kunjungan yang dihitung
terakhir. Maksimal satu hitungan per hari UTC. Entri kedaluwarsa setelah
90 hari dan disisihkan pada pencatatan berikutnya; maksimal 2.000 entri.
Hanya status pernah hadir atau rutin (5 hari) yang ditambahkan ke prompt.
Menonaktifkan menghentikan pemakaian dan pencatatan. Tombol hapus membersihkan
semua karakter. Memori pemilik, donasi dan pesan operator tidak ikut dihitung.

## Memori Companion dan hand-off Chat ke Agent

Chat dan Pet desktop memakai satu koordinator di jendela utama. Setelah
parser agenda, Pet mengirim transkrip via BroadcastChannel untuk proses
tersebut. Chat menampilkan jawaban, jendela asal memutar suara. Preview
Pet mandiri di browser masih punya konteks sendiri jika tidak ada koordinator.

1. **Konteks sesi** di RAM. Pada desktop, `core/src/companion_session.rs`
   memegang snapshot dan generasi melalui IPC. Di browser, koordinator
   memakai `src/client/agent/companion-memory.ts` langsung. Giliran percakapan
   disimpan dalam sesi (cap 400 giliran FIFO); per request dikirim:
   potongan lama paling relevan (skor tumpang-tindih token, maks 6) +
   jendela terakhir (16 giliran) — splice mentah 24-entry lama DIHAPUS,
   tidak ada lagi limit efektif ±20 pesan. Giliran lama yang menumpuk
   dikompres bergulir via LLM role "memory" (`POST /api/companion/summarize`
   — fail-soft: gagal → dicoba lagi; tidak ada data hilang karena potongan
   masih di RAM). Balasan assistant SEKARANG ikut context (dulu hanya pesan
   user yang tersimpan — model tidak pernah tahu apa yang sudah diucapkannya).
2. **Long-term memory** (persisten, core): `core/src/companion_memory.rs`,
   store `data/companion-memory.json` (cap 120 entri, dedupe Jaccard 0.7,
    eviksi entri terlemah berdasarkan jumlah dan waktu akses). Ekstraksi otomatis tiap ±6
   giliran user via LLM role "memory" (`POST /api/companion/memory/extract`,
   post-reply, tidak pernah menunda bicara); retrieval server-side
   (`GET /api/companion/memory?q=`) supaya semua surface berbagi logika yang
   sama. Hanya fakta/preferensi/keputusan layak-ingat yang disimpan — batch
   percakapan TIDAK otomatis jadi memori (LLM yang kurasi; gagal/parse
   gagal → tidak ada yang ditulis). Kontradiksi ditangani eksplisit: item
   ekstraksi boleh membawa `replacesId` untuk MENGGANTI memori lama yang
   sudah tidak benar (pindah kota, preferensi berubah) — bukan menumpuk
   versi lama dan baru. Lupa: `POST /api/companion/memory/forget {id}`
   atau `{all:true}`.
   **Shared infrastructure**: Agent punya tool `memory_recall` (safe,
   read-only) untuk menarik sendiri fakta user saat tugas membutuhkannya —
   bukan hanya menerima pilihan caller di teks hand-off. Jalur tulis tetap
   terkurasi (ekstraksi companion + POST manual); agent tidak menulis memori
   companion (memori agent sendiri tetap `remember`/`recall` di
   `.agent-memory/`).

**Hand-off Chat → Agent.** `looksTaskish` menentukan apakah pesan masuk ke
klasifikasi intent `POST /api/companion/intent` (role `memory`). Jika gagal,
Chat menawarkan **Buka di Assistant** sebagai draf. Pada AI lokal, tugas
juga perlu diteruskan secara eksplisit. Dalam mode koneksi biasa, untuk
tugas yang teridentifikasi, Chat memeriksa status Worker.
Saat slot terisi, permintaan kembali ke kolom Chat untuk diedit dan dikirim
ulang. Bila sudah ada draf baru, tombol **Sunting** di pesan asal dapat
menyisipkan teks tanpa menghapus draf. Tidak ada antrean otomatis.
Saat slot bebas, Chat meneruskan pesan, ringkasan dan memori relevan ke `/api/assistant/ask` dengan
`session:"run"`. Companion membacakan hasil ringkas dan laporan penuh
tersedia di panel Assistant. Role `memory` mengikuti [routing dan
fallback koneksi core](ARCHITECTURE-TAURI-RUST.md#4-api-management-dan-model-ai).

Session context & task state tetap terisolasi (ARSITEKTUR-TARGET §44):
memory companion tidak menyentuh `assistant-sessions.json` maupun
`.agent-memory/` milik worker. Clear chat (`clearSession()` di brain)
mengosongkan sesi IN PLACE (giliran + ringkasan); long-term memory tidak
tersentuh dan tetap mengalir ke percakapan berikutnya. Ringkasan sesi
TIDAK PERNAH otomatis ditulis ke store memori — jalur tulis long-term
memory melalui ekstraksi terkurasi, POST manual dan koreksi pengguna.
**Chat → Memori** membuka **Memori dan privasi**. Pengguna bisa mencari,
menambah, menyunting dan menghapus ingatan. Daftar menampilkan asal dan
waktu pembaruan bila tersedia. Penyuntingan oleh pengguna melindungi
entri dari penggantian, penggabungan dan penggusuran oleh ekstraksi AI.
Jika sudah ada 120 memori, hapus satu sebelum menambah memori manual.
Jeda penyimpanan otomatis berlaku untuk Chat dan Pet. Pengguna tetap bisa
menyimpan memori manual, dan AI masih bisa membaca memori yang relevan.
Koreksi dan penghapusan membatalkan ekstraksi yang sedang berjalan dan
melewati giliran yang sudah menunggu ekstraksi di koordinator. Isi sesi
masih bisa terbaca sampai percakapan dibersihkan.

**Chat → Sapaan** membuka pengaturan bersama Chat dan Pet. Izin dan jeda
satu jam langsung tersimpan. Pilih **Simpan jam tenang** setelah mengisi
dua jam berbeda. **Akhiri jeda sapaan** hanya membatalkan jeda satu jam.
Pengaturan Inisiatif di bawahnya berlaku untuk panggung. Keterangan pada
sapaan menunjukkan pemicunya, misalnya percakapan sepi atau pengguna
kembali. Di Chat, klik keterangan untuk membuka pengaturan.

Gaya bicara mengikuti karakter atau pilihan ringkas dan hangat di pengaturan.
Konteks waktu sapaan memakai periode hari lokal. Sapaan spontan diperiksa
lagi sebelum disuarakan. Pet membatasi laju gambar setelah satu menit tanpa
input ke 30 fps dan saat doze ke 15 fps pada renderer dengan ticker.
Interaksi, input baru atau suara mengembalikan batas semula.

## Mikrofon di Chat dan Pet

**Mic** di Chat dan **Bicara** di Pet membuka pemilih input. Panel memeriksa
tujuan rekaman sebelum meminta izin. **Uji mic** hanya mengukur tingkat
suara, tanpa menyimpan sampel atau mengirimnya untuk transkripsi. Pilihan
perangkat tersimpan di profil dan berlaku di kedua jendela. Untuk Whisper
di browser, **Bahasa ucapan** bisa mengikuti bahasa konfigurasi, memakai
Indonesia atau Inggris, atau mendeteksi otomatis.

- **Rekam** di Chat menambahkan transkrip di akhir draf. Pengiriman otomatis
  perlu dicentang dan hanya berlaku bila kolom kosong. `stt.autoSend: false`
  menonaktifkan pilihan itu. **Rekam dan kirim** di Pet langsung memproses
  teks setelah pengguna berhenti bicara atau memilih **Selesai**.
- **Batal** atau Esc membuang hasil dan melepas perangkat, termasuk bila izin
  baru diberikan setelah pembatalan. Esc memerlukan fokus keyboard. Pindah
  mode atau karakter juga membatalkan masukan suara. Jika audio sudah dikirim
  ke penyedia, pembatalan hanya menghentikan penantian dan pemakaian hasil.
- `speech/microphone.ts` memakai Web Locks untuk membatasi satu sesi aktif.
  Pesan antarjendela menghentikan pemutaran saat perekaman mulai. Aktivitas
  mikrofon menahan ucapan baru dan sapaan spontan. Uji maksimal 10 detik,
  rekam maksimal 30 detik. Setelah mendeteksi suara, jeda `stt.silenceMs`
  mengakhiri rekaman (bawaan 1,5 detik).
- `speech/transcription.ts` memilih Whisper native bila tersedia untuk
  `auto` atau `local`, dan Whisper di browser bila belum tersedia. `browser`
  selalu memakai jalur kedua. Chat dan Pet berbagi pemilih jalur tersebut;
  paket standar tidak membawa fitur `engine-stt`. Kode dan model browser perlu diunduh saat
  pertama dipakai. `static/js/whisper-worker.js` menjalankan inferensi di
  thread terpisah. Pembatalan menghentikan worker, sedangkan transkripsi
  sukses mempertahankannya sampai dua menit tanpa pemakaian berikutnya.
  `openai` mengirim WAV ke tujuan konfigurasi melalui core.
  Pilihan transkripsi terpisah dari koneksi AI yang menerima teks.

## Desktop Pet

**Preview Linux:** shell memakai jendela biasa berdekorasi. X11 native
bisa memasok sensor pointer; Wayland memakai input dari jendela. Overlay
X11 memerlukan compositor dan opt-in `LUMIMI_X11_OVERLAY=1`.
`GET /api/pet/state` menyertakan `clickThroughSupported`; klik-tembus hanya
tersedia jika host in-process aktif mendukungnya. Core menolak ON jika
kemampuan itu tidak tersedia; UI menyembunyikan tombol dan memulihkan input
jika status tak diketahui. Overlay X11 belum dinyatakan lulus pengujian native.

Web murni tidak bisa menembus desktop; pet berjalan di jendela aplikasi
terpisah. SATU PROSES: pet adalah window Tauri KEDUA ("pet") dalam
proses Lumimi yang sama — dibuka/tutup lewat `/api/pet/launch|close`
(server in-process memanggil balik bridge `register_pet_host` dari shell;
tutup-oleh-user disinkronkan via `notify_closed`). Tak ada proses kedua,
tak ada mode CLI `pet` lagi.

1. **Window pet in-process di Windows** — WebView2 transparan melayang di desktop,
   always-on-top native, tanpa frame, tanpa taskbar, **tak mencuri fokus**
   (`set_focusable(false)` — backend WS_EX_NOACTIVATE; menyentuh pet tidak
   memindah fokus keyboard; Esc nonaktif tanpa fokus, tombol Tutup tetap
   hidup). Jendela utama (`Lumimi.exe [main <url>]`) berdekorasi normal dan
   menunggu server bind (maks 15 dtk) sebelum membuat jendela.
    - Klik-tembus + punch-through: toggle "Klik Tembus" di panel Pet
      → `POST /api/pet/clickthrough {on}` → pet page memanggil Tauri
      `setIgnoreCursorEvents`. Saat menyala, klik menembus ke desktop
       kecuali di atas model dan kontrol Pet. Thread indra native (`agent-shell/src/
      pet_native.rs`, GetCursorPos + GetAsyncKeyState, ~25 Hz, event push
      `pet://cursor` — BUKAN polling IPC per-frame) memberi tahu pet.js
      di mana kursor berada; punch controller (`src/client/pet/punch.ts`)
      membolongkan klik dengan histeresis (enter 4 px / exit 24 px).
2. **Fallback** jika host shell tidak tersedia atau gagal membuka Pet.
   Di Windows, core mencoba menjalankan `Lumimi.exe` dengan argumen lama `pet`.
   Jika executable tidak ditemukan atau spawn gagal, core mencoba
   Chrome/Edge `--app` (opaque, always-on-top best effort, tanpa klik-tembus).
   Catatan jujur: argumen `pet` diabaikan shell (`parse_args` di
   `agent-shell/src/main.rs`) — exe yang di-spawn membuka jendela UTAMA
   kedua (`index.html`), BUKAN overlay pet transparan. Jadi fallback ini
   dev-only, bukan jalur produksi. Di Linux, core standalone dapat memakai
   browser Chromium `--app`; shell native yang gagal membuka Pet melaporkan error.
3. **Logika pet = TS** (`src/client/pet/` → entry build ke-5 `js/pet.js`;
   `pet.html` tinggal markup). Modul murni teruji bun test:
    - `senses.ts` — kinematika kursor (EMA) + waktu-idle;
    - `hit.ts` — hit-area AABB facade + konversi kursor fisik→CSS px;
    - `punch.ts` — punch-through (di atas);
    - `touch.ts` — detektor grab (geser ≥10 px) / boop (tap) / pat
      (wiggle ≥3 balikan arah);
    - `swing.ts` — pendulum teredam (zeta 0.14, sudut tampil tanh 38°)
      saat digrab-digotog (jendela mengikuti kursor via `setPosition`);
    - `react.ts` — resolusi reaksi SEMANTIK (verb → grup motion/ekspresi
      yang dimiliki model — model-agnostic, tanpa id hardcode);
    - `roles.ts` — tulis param HANYA lewat role space (`mapRoles` +
      rentang milik model) — doze menutup mata via role eyeLOpen/eyeROpen
      + `setBlinkGate(false)`;
    - `brain.ts` — otak idle: POST `/api/behavior/decide` (kosakata =
      kemampuan nyata model) tiap ~6 dtk → gaze/motion/ekspresi;
      `engine=false` → siklus deterministik lokal. Mesin remote memerlukan
      koneksi enabled yang menandai role `behavior`. Governor doze
      histeresis: idle 10 menit → tidur, input apa pun bangun;
    - `proactive.ts` — komentar unprompted ber-budget (maks 3/jam
      bergulir, tenang 30 menit pasca-sentuh dan syarat user hadir).
      `/api/chat-stream` menghasilkan caption singkat berdasarkan event.
      Stempel budget disimpan di localStorage.
    - `voice.ts` + `wav.ts` + `chat.ts`: AudioWorklet menangkap sampel mono
      untuk [transkripsi](#mikrofon-di-chat-dan-pet), lalu `/api/chat-stream` → director
      `/api/animate-text` → per segmen `POST /api/tts` → playback +
      lip-sync (`AudioLipSync` modul yang sama dengan app.js, provider ke
      `setLipsyncProvider`).
      Pada desktop, koordinator utama mengambil konteks dan menjalankan
      pemeliharaan memori satu kali. Pet menjalankan director dan suara
      untuk jawaban yang dimintanya.
      Perintah agenda berhenti setelah transkripsi. Hanya percakapan
      biasa yang dilanjutkan ke memori, chat dan director.
   Semua reaksi/gerak dieksekusi lokal (framework); IPC hanya event input
   + command, render loop tidak pernah lewat IPC.
4. Panel Pet membuka overlay jika jendela belum berjalan. Overlay yang
   sudah terbuka dapat dipakai sambil berpindah panel di app utama. Setelah
   pemuatan berhasil, panggung menyimpan folder karakter menurut alamat
   core di profil lokal. Pet memeriksa pilihan itu terhadap daftar model
   di disk dan memuat ulang ketika pengguna mengganti karakter.

## Catatan pengembangan lanjutan

- Twitch donasi asli butuh EventSub (webhook/public URL) atau layanan pihak
  ketiga (StreamElements) — belum dibangun; donasi Twitch saat ini hanya via
  mock/inject.
- Click-through pet sudah ada via shell Tauri (`set_ignore_cursor_events`);
  fallback Chrome tidak mendukungnya.
- YouTube `liveChatMessages.streamList` bisa mengganti polling bila tersedia
  di semua akun.
