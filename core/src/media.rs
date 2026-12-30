//! Media TTS in-process — memanggil `live2d_engine::tts` (SuperTonic) LANGSUNG,
//! tanpa sidecar HTTP. Ini bagian dari tujuan single-exe: TTS dijalankan di
//! proses Rust yang sama, bukan diproxy ke engine.exe.
//!
//! Model diambil dari `~/.cache/supertonic3` (berbagi dengan Python) atau
//! `engines/models/supertonic3`. STT (whisper) di belakang feature engine-stt.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use live2d_engine::tts::{nasal_filter, pitch_resample, SuperTonic};
use live2d_engine::wav;

use crate::config;
use crate::paths::AppPaths;
pub(crate) mod laya;

// Model TTS dimuat sekali (4 ONNX mahal) lalu di-cache. Synth = kerja blocking
// (CPU/GPU via ONNX Runtime) → dijalankan di spawn_blocking; Mutex menjaga
// akses serial.
static TTS_ENGINE: OnceLock<Mutex<Option<SuperTonic>>> = OnceLock::new();

/// Backend terakhir yang dipilih engine (diisi saat engine TTS siap) — dibaca
/// status tanpa perlu mengunci TTS_ENGINE yang bisa lama saat sintesis.
static TTS_BACKEND: OnceLock<Mutex<Option<live2d_engine::tts::BackendInfo>>> = OnceLock::new();
fn tts_backend_cell() -> &'static Mutex<Option<live2d_engine::tts::BackendInfo>> {
    TTS_BACKEND.get_or_init(|| Mutex::new(None))
}

/// Kunci agar unduhan runtime ONNX Runtime (bila belum ada) tidak dobel.
static ORT_ENSURE_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn tts_runtime_dir(paths: &AppPaths) -> PathBuf {
    paths.root.join("engines").join("runtime")
}

// Paket installed dapat menyediakan runtime read-only di samping static/.
// User runtime tetap menang, dan lazy download hanya ke lokasi writable.
fn bundled_runtime_dir(paths: &AppPaths) -> Option<PathBuf> {
    paths.static_dir.parent().map(|p| p.join("engines/runtime")).filter(|p| *p != tts_runtime_dir(paths))
}
fn runtime_available_dir(paths: &AppPaths, a: &crate::ort_runtime::Artifact) -> Option<PathBuf> {
    std::iter::once(tts_runtime_dir(paths)).chain(bundled_runtime_dir(paths))
        .find(|p| crate::ort_runtime::files_present(a, p))
}
/// Pemeriksaan ringan untuk polling UI; hash diverifikasi sebelum load.
pub fn tts_runtime_available(paths: &AppPaths) -> bool {
    crate::ort_runtime::artifact().is_some_and(|a| runtime_available_dir(paths, &a).is_some())
}

async fn ensure_ort_runtime(paths: &AppPaths) -> Result<PathBuf, String> {
    use crate::ort_runtime::{artifact, extract, files_verified};
    let a = artifact().ok_or("ONNX Runtime belum didukung pada OS/arsitektur ini")?;
    let dir = tts_runtime_dir(paths);
    let library = dir.join(&a.files[0].name);
    let lock = ORT_ENSURE_LOCK.get_or_init(|| tokio::sync::Mutex::new(()));
    let _guard = lock.lock().await;
    if files_verified(&a, &dir) { return Ok(library); }
    if let Some(p) = bundled_runtime_dir(paths).filter(|p| files_verified(&a, p)) {
        return Ok(p.join(&a.files[0].name));
    }
    if let Ok(mut g) = downloads_cell().lock() {
        g.insert("runtime".into(), DownloadState {
            status: "running".into(), progress: 0, total: 0,
            file: a.description.clone(), error: String::new(),
        });
    }
    let result: Result<PathBuf, String> = async {
        let client = http_client(600)?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let tmp = tempfile::tempdir_in(&dir).map_err(|e| e.to_string())?;
        let pkg = tmp.path().join("runtime.zip");
        download_one(&client, &a.url, &pkg, "runtime", &a.description).await?;
        let desc = a.description.clone();
        let dest = dir.clone();
        tokio::task::spawn_blocking(move || {
            let _tmp = tmp;
            extract(&a, &pkg, &dest)
        }).await.map_err(|e| format!("task ekstrak runtime {desc}: {e}"))??;
        Ok(library.clone())
    }.await;
    if let Ok(mut g) = downloads_cell().lock() {
        if let Some(st) = g.get_mut("runtime") {
            match &result {
                Ok(_) => { st.status = "done".into(); st.progress = st.total.max(1); }
                Err(e) => { st.status = "error".into(); st.error = e.clone(); }
            }
        }
    }
    result
}

/// Kecepatan bicara dasar SuperTonic (sedikit lebih cepat dari netral) —
/// dikali `rate` dari config sebelum dikompensasi pitch.
const BASE_TTS_SPEED: f32 = 1.05;

/// SuperTonic siap pakai hanya bila SEMUA file manifest ada — bukan cuma
/// vocoder.onnx. Cache setengah jadi (mis. warisan app lain atau unduhan
/// lama yang terputus) tidak dipercaya sebagai sumber model.
fn supertonic_dir_usable(dir: &Path) -> bool {
    supertonic_files_ok(dir) == SUPERTONIC_FILES.len()
}

/// Direktori model SuperTonic: cache Python bila lengkap, else engines/models.
fn tts_model_dir(paths: &AppPaths) -> PathBuf {
    if let Some(home) = dirs_home() {
        let shared = home.join(".cache").join("supertonic3");
        if supertonic_dir_usable(&shared) {
            return shared;
        }
    }
    paths.root.join("engines").join("models").join("supertonic3")
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

/// Sintesis TTS in-process (SuperTonic). Return (WAV bytes, mime) atau error.
/// `pitch` >1 = lebih tinggi (efek "anak kecil"), `rate` = kecepatan bicara,
/// `nasal` 0..1 = penekanan resonansi hidung (cempreng). Pitch dicapai dengan
/// resample + kompensasi durasi (synth lebih lambat sebesar pitch) supaya
/// tempo bicara tetap normal. Blocking di-offload ke spawn_blocking.
pub async fn synth_tts(paths: &AppPaths, text: &str, voice: &str, lang: &str, pitch: f32, rate: f32, nasal: f32) -> Result<(Vec<u8>, &'static str), String> {
    if text.trim().is_empty() {
        return Err("teks kosong".into());
    }
    let model_dir = tts_model_dir(paths);
    if !supertonic_dir_usable(&model_dir) {
        return Err(format!(
            "model SuperTonic belum lengkap di {} ({}/{} file) — unduh/lanjutkan lewat panel Mesin Native",
            model_dir.display(),
            supertonic_files_ok(&model_dir),
            SUPERTONIC_FILES.len()
        ));
    }
    let runtime_dll = ensure_ort_runtime(paths).await?;
    let text = text.to_string();
    let voice = voice.to_string();
    let lang = lang.to_string();
    tokio::task::spawn_blocking(move || -> Result<(Vec<u8>, &'static str), String> {
        let cell = TTS_ENGINE.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().map_err(|_| "lock TTS")?;
        if guard.is_none() {
            live2d_engine::tts::init_runtime(&runtime_dll)?;
            let eng = SuperTonic::load(&model_dir)?;
            let b = eng.backend().clone();
            eprintln!(
                "[tts] engine siap: backend={} device={:?} adapter={:?} fallback={:?}",
                b.backend, b.device_id, b.adapter_name, b.fallback_error
            );
            if let Ok(mut g) = tts_backend_cell().lock() {
                *g = Some(b);
            }
            *guard = Some(eng);
        }
        let eng = guard.as_mut().unwrap();
        let style = SuperTonic::load_style(&model_dir, &voice)?;
        let lang_opt = if lang.is_empty() { None } else { Some(lang.as_str()) };
        // Kompensasi durasi: synth selama pitch× lebih panjang, lalu resample
        // naik sebesar pitch → durasi akhir normal, frekuensi ×pitch.
        let engine_speed = (BASE_TTS_SPEED * rate / pitch).max(0.25);
        let mut samples = eng.synthesize(&text, &style, 8, engine_speed, 0.3, lang_opt)?;
        if (pitch - 1.0).abs() > 1e-3 {
            samples = pitch_resample(&samples, pitch);
        }
        if nasal > 1e-3 {
            samples = nasal_filter(&samples, eng.sample_rate(), nasal);
        }
        Ok((wav::encode_pcm16(&samples, eng.sample_rate()), "audio/wav"))
    })
    .await
    .map_err(|e| format!("task TTS gagal: {e}"))?
}

// ── STT in-process (whisper) — di belakang feature engine-stt (cmake+LLVM) ──
#[cfg(feature = "engine-stt")]
static STT_ENGINE: OnceLock<Mutex<Option<live2d_engine::stt::Whisper>>> = OnceLock::new();

/// Path model GGML whisper: engines/models/ggml-<name>.bin (release) atau
/// engine/models/ggml-<name>.bin (dev). None bila tak ada.
#[cfg(feature = "engine-stt")]
fn stt_model_path(paths: &AppPaths, name: &str) -> Option<PathBuf> {
    stt_lookup(paths, name)
}

/// Pencarian file GGML tanpa gating feature — dipakai pelaporan status UI.
fn stt_lookup(paths: &AppPaths, name: &str) -> Option<PathBuf> {
    let clean: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
    for base in [paths.root.join("engines").join("models"), paths.root.join("engine").join("models")] {
        let p = base.join(format!("ggml-{clean}.bin"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

/// Status ketersediaan mesin native untuk UI (GET /api/media/status). Model
/// TIDAK dibundel & tidak diunduh otomatis — yang dilaporkan apa adanya:
/// tersedia atau belum, plus path tempat ia dicari/ditemukan.
pub fn media_status(paths: &AppPaths, config_path: &Path) -> serde_json::Value {
    let tts_dir = tts_model_dir(paths);
    let tts_ready = supertonic_dir_usable(&tts_dir);
    let runtime_available = tts_runtime_available(paths);
    let artifact = crate::ort_runtime::artifact();
    let runtime_path = artifact.as_ref().map(|a| runtime_available_dir(paths, a).unwrap_or_else(|| tts_runtime_dir(paths)).join(&a.files[0].name));
    let runtime_json = serde_json::json!({
        "available": runtime_available,
        "path": runtime_path.map(|p| p.to_string_lossy().into_owned()),
        "supported": artifact.is_some(),
        "kind": artifact.map(|a| a.description),
    });
    let accel_json = match tts_backend_cell().lock().ok().and_then(|g| g.clone()) {
        Some(b) => serde_json::json!({
            "active": b.backend,
            "device_id": b.device_id,
            "adapter": b.adapter_name,
            "fallback_error": b.fallback_error,
        }),
        None => serde_json::json!({ "active": null }),
    };
    let gpu_json = match live2d_engine::tts::preferred_adapter() {
        Some(a) => serde_json::json!({
            "name": a.name,
            "device_id": a.index,
            "vram_mb": a.dedicated_vram_mb,
        }),
        None => serde_json::Value::Null,
    };
    let (_, stt_model, _) = stt_provider_model(config_path);
    let stt_compiled = cfg!(feature = "engine-stt");
    let (stt_found, stt_path) = match stt_lookup(paths, &stt_model) {
        Some(p) => (true, Some(p.to_string_lossy().into_owned())),
        None => (false, None),
    };
    let whisper_models: Vec<serde_json::Value> = WHISPER_MODELS
        .iter()
        .map(|m| {
            serde_json::json!({
                "name": m,
                "available": stt_lookup(paths, m).is_some(),
                "path": stt_lookup(paths, m).map(|p| p.to_string_lossy().into_owned()),
            })
        })
        .collect();
    let downloads = downloads_cell()
        .lock()
        .map(|g| serde_json::to_value(&*g).unwrap_or_else(|_| serde_json::json!({})))
        .unwrap_or_else(|_| serde_json::json!({}));
    // Lokasi lain yang juga berisi file SuperTonic (mis. cache bersama
    // ~/.cache/supertonic3 padahal engine memakai engines/models, atau
    // sebaliknya) — dilaporkan agar user bisa melihat & menghapus semuanya.
    let other_paths: Vec<String> = supertonic_candidate_dirs(paths)
        .iter()
        .filter(|d| **d != tts_dir && supertonic_files_ok(d) > 0)
        .map(|d| d.to_string_lossy().into_owned())
        .collect();
    serde_json::json!({
        "laya": {"available": laya::available(paths)},
        "tts": { "supertonic": {
            "available": tts_ready,
            "path": tts_dir.to_string_lossy(),
            "files_ok": supertonic_files_ok(&tts_dir),
            "files_total": SUPERTONIC_FILES.len(),
            "other_paths": other_paths,
            "runtime": runtime_json,
            "accel": accel_json,
            "gpu": gpu_json,
        } },
        "stt": {
            "compiled": stt_compiled,
            "model": stt_model,
            "available": stt_compiled && stt_found,
            "path": stt_path,
            "whisperModels": whisper_models,
        },
        "downloads": downloads,
    })
}

// ── Unduhan model native — per-engine terpisah (SuperTonic saja / Whisper
// saja / keduanya). Sumber resmi: HF Supertone/supertonic-3 (openrail, tidak
// gated) & whisper.cpp (ggerganov). Progres dilacak per kunci target. ──

pub const SUPERTONIC_HF: &str = "https://huggingface.co/Supertone/supertonic-3/resolve/main";
/// Yang benar-benar dibutuhkan engine (4 onnx + 2 json + 10 voice style).
pub const SUPERTONIC_FILES: &[&str] = &[
    "onnx/duration_predictor.onnx",
    "onnx/text_encoder.onnx",
    "onnx/vector_estimator.onnx",
    "onnx/vocoder.onnx",
    "onnx/tts.json",
    "onnx/unicode_indexer.json",
    "voice_styles/F1.json",
    "voice_styles/F2.json",
    "voice_styles/F3.json",
    "voice_styles/F4.json",
    "voice_styles/F5.json",
    "voice_styles/M1.json",
    "voice_styles/M2.json",
    "voice_styles/M3.json",
    "voice_styles/M4.json",
    "voice_styles/M5.json",
];
const WHISPER_HF: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
pub const WHISPER_MODELS: &[&str] = &["tiny", "base", "small", "medium"];

#[derive(Debug, Clone, serde::Serialize)]
pub struct DownloadState {
    pub status: String, // "running" | "done" | "error"
    pub progress: u64,  // byte selesai
    pub total: u64,     // estimasi total (0 = tak diketahui)
    pub file: String,   // file yang sedang/terakhir diambil
    pub error: String,
}

fn downloads_cell() -> &'static Mutex<HashMap<String, DownloadState>> {
    static CELL: OnceLock<Mutex<HashMap<String, DownloadState>>> = OnceLock::new();
    CELL.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Semua lokasi cache SuperTonic yang dikenal: folder engines milik app +
/// cache bersama `~/.cache/supertonic3` (konvensi Python). Dipakai pelaporan
/// status dan penghapusan agar tidak ada salinan yang tak terlihat user.
fn supertonic_candidate_dirs(paths: &AppPaths) -> Vec<PathBuf> {
    let mut v = vec![paths.root.join("engines").join("models").join("supertonic3")];
    if let Some(home) = dirs_home() {
        v.push(home.join(".cache").join("supertonic3"));
    }
    v
}

/// Direktori tujuan unduhan SuperTonic: cache bersama bila sudah ada (dilengkapi
/// di sana), selain itu folder engines milik app.
fn supertonic_download_dir(paths: &AppPaths) -> PathBuf {
    if let Some(home) = dirs_home() {
        let shared = home.join(".cache").join("supertonic3");
        if shared.exists() {
            return shared;
        }
    }
    paths.root.join("engines").join("models").join("supertonic3")
}

/// Berapa file manifest yang sudah ada di disk (untuk status UI).
pub fn supertonic_files_ok(dir: &Path) -> usize {
    SUPERTONIC_FILES
        .iter()
        .filter(|f| dir.join(f).exists())
        .count()
}

/// Unduh satu file dengan streaming (progress per chunk). Skip bila sudah
/// ada. Ditulis ATOMIK: ke `<nama>.part` lalu di-rename — unduhan yang putus
/// tidak pernah meninggalkan file final terpotong (dulu: file setengah jadi
/// dianggap "sudah ada" dan di-skip selamanya = korup permanen).
async fn download_one(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    key: &str,
    label: &str,
) -> Result<(), String> {
    if dest.exists() {
        return Ok(());
    }
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("gagal menghubungi {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} untuk {url}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    {
        let mut g = downloads_cell().lock().map_err(|_| "lock unduhan")?;
        let st = g.get_mut(key).ok_or("state unduhan hilang")?;
        st.file = label.to_string();
        st.total = total;
        st.progress = 0;
    }
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("buat folder {}: {e}", parent.display()))?;
    }
    let part = dest.with_file_name(format!(
        "{}.part",
        dest.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
    ));
    let mut written: u64 = 0;
    let hasil: Result<(), String> = async {
        let mut file = tokio::fs::File::create(&part)
            .await
            .map_err(|e| format!("buat file {}: {e}", part.display()))?;
        let mut stream = resp;
        while let Some(chunk) = stream
            .chunk()
            .await
            .map_err(|e| format!("aliran unduhan terputus: {e}"))?
        {
            tokio::io::AsyncWriteExt::write_all(&mut file, &chunk)
                .await
                .map_err(|e| format!("tulis {}: {e}", part.display()))?;
            written += chunk.len() as u64;
            let mut g = downloads_cell().lock().map_err(|_| "lock unduhan")?;
            if let Some(st) = g.get_mut(key) {
                st.progress = written;
            }
        }
        tokio::io::AsyncWriteExt::flush(&mut file)
            .await
            .map_err(|e| format!("flush {}: {e}", part.display()))?;
        Ok(())
    }
    .await;
    if let Err(e) = hasil {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e);
    }
    // Server melaporkan content-length tapi mengirim kurang = aliran terpotong
    // diam-diam. Jangan pernah di-rename ke nama final.
    if total > 0 && written != total {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(format!("{label} terpotong ({written}/{total} byte) — coba unduh lagi"));
    }
    tokio::fs::rename(&part, dest)
        .await
        .map_err(|e| format!("finalisasi {}: {e}", dest.display()))?;
    Ok(())
}

/// Mulai unduhan (background). Idempoten: bila target masih berjalan, tidak
/// disubmit ulang. target = "laya" | "supertonic" | "whisper" (model: tiny/base/...).
pub fn start_media_download(paths: AppPaths, target: &str, model: &str) -> Result<(), String> {
    let (key, file, url, dest) = match target {
        "laya" => ("laya".into(), "Laya multilingual".into(), String::new(), laya::dir(&paths)),
        "supertonic" => {
            let dir = supertonic_download_dir(&paths);
            (
                "supertonic".to_string(),
                format!("model SuperTonic ({}/{} file)", supertonic_files_ok(&dir), SUPERTONIC_FILES.len()),
                SUPERTONIC_HF.to_string(),
                dir,
            )
        }
        "whisper" => {
            let m = model.trim().to_lowercase();
            if !WHISPER_MODELS.contains(&m.as_str()) {
                return Err(format!("model whisper '{}' tidak dikenal (pilih: {})", m, WHISPER_MODELS.join(", ")));
            }
            (
                format!("whisper:{m}"),
                format!("ggml-{m}.bin"),
                format!("{WHISPER_HF}/ggml-{m}.bin"),
                paths.root.join("engines").join("models").join(format!("ggml-{m}.bin")),
            )
        }
        other => return Err(format!("target unduhan tidak dikenal: {other}")),
    };
    {
        let mut g = downloads_cell().lock().map_err(|_| "lock unduhan")?;
        if let Some(st) = g.get(&key) {
            if st.status == "running" {
                return Ok(()); // sedang berjalan — jangan submit ulang
            }
        }
        g.insert(
            key.clone(),
            DownloadState { status: "running".into(), progress: 0, total: 0, file: file.clone(), error: String::new() },
        );
    }
    tokio::spawn(async move {
        let out = match key.as_str() {
            "laya" => laya::install(&paths).await,
            "supertonic" => match http_client(600) {
                Ok(client) => {
                    let mut err = None;
                    for f in SUPERTONIC_FILES {
                        let u = format!("{SUPERTONIC_HF}/{f}");
                        if let Err(e) = download_one(&client, &u, &dest.join(f), &key, f).await {
                            err = Some(e);
                            break;
                        }
                    }
                    match err {
                        Some(e) => Err(e),
                        None => Ok(()),
                    }
                }
                Err(e) => Err(e),
            },
            k if k.starts_with("whisper:") => match http_client(600) {
                Ok(client) => download_one(&client, &url, &dest, &key, &file).await,
                Err(e) => Err(e),
            },
            _ => Ok(()),
        };
        // Task background tak mengembalikan Result — kegagalan lock hanya
        // berarti status akhir tak tercatat; unduhan itu sendiri sudah selesai.
        if let Ok(mut g) = downloads_cell().lock() {
            if let Some(st) = g.get_mut(&key) {
                match out {
                    Ok(()) => {
                        st.status = "done".into();
                        st.progress = st.total.max(1);
                    }
                    Err(e) => {
                        st.status = "error".into();
                        st.error = e;
                    }
                }
            }
        }
    });
    Ok(())
}

// ── Penghapusan model native — semua lokasi yang dikenal, supaya panel UI
// bisa menawarkan "hapus sampai bersih" tanpa user menyelusuri file manager. ──

/// Total byte sebuah file (None bila tak ada).
fn file_size(path: &Path) -> Option<u64> {
    std::fs::metadata(path).ok().filter(|m| m.is_file()).map(|m| m.len())
}

/// Total byte isi folder secara rekursif (folder tak ada → 0).
fn dir_size(dir: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                total += dir_size(&p);
            } else if let Ok(m) = e.metadata() {
                total += m.len();
            }
        }
    }
    total
}

/// Hapus folder (rekursif) bila ada; return byte yang dibebaskan.
fn remove_tree_summed(dir: &Path) -> Option<u64> {
    if !dir.exists() {
        return None;
    }
    let bytes = dir_size(dir);
    match std::fs::remove_dir_all(dir) {
        Ok(()) => Some(bytes),
        Err(e) => {
            eprintln!("[media] gagal hapus {}: {e}", dir.display());
            None
        }
    }
}

/// Hapus satu file bila ada; return byte yang dibebaskan.
fn remove_file_summed(path: &Path) -> Option<u64> {
    let bytes = file_size(path)?;
    match std::fs::remove_file(path) {
        Ok(()) => Some(bytes),
        Err(e) => {
            eprintln!("[media] gagal hapus {}: {e}", path.display());
            None
        }
    }
}

/// Dua folder pencarian model whisper (padanan `stt_lookup`).
fn whisper_model_dirs(paths: &AppPaths) -> Vec<PathBuf> {
    vec![
        paths.root.join("engines").join("models"),
        paths.root.join("engine").join("models"),
    ]
}

/// Lupakan engine in-process yang sedang dimuat — dipanggil setelah model
/// dihapus, agar synth/transcribe berikutnya memuat file baru dari disk
/// (dulu: engine lama bertahan sampai restart meski filenya sudah diganti).
fn reset_cached_engines() {
    if let Some(cell) = TTS_ENGINE.get() {
        if let Ok(mut g) = cell.lock() {
            *g = None;
        }
    }
    #[cfg(feature = "engine-stt")]
    if let Some(cell) = STT_ENGINE.get() {
        if let Ok(mut g) = cell.lock() {
            *g = None;
        }
    }
}

/// Hapus model native dari disk — SEMUA lokasi yang dikenal, supaya "hapus"
/// di panel benar-benar bersih. target = "supertonic" (hapus folder model di
/// engines/models DAN cache bersama ~/.cache/supertonic3) | "whisper"
/// (hapus ggml-*.bin; model kosong/"all" = semua varian, bukan cuma yang
/// aktif). Menolak saat unduhan serumpun masih berjalan (file bisa saja
/// ditulis balik setelah folder dihapus). Return daftar lokasi + byte.
pub fn delete_media_model(paths: &AppPaths, target: &str, model: &str) -> Result<serde_json::Value, String> {
    {
        let g = downloads_cell().lock().map_err(|_| "lock unduhan")?;
        let ada_berjalan = g.iter().any(|(k, st)| {
            st.status == "running"
                && match target {
                    "laya" => k == "laya",
                    "supertonic" => k == "supertonic",
                    "whisper" => k.starts_with("whisper:"),
                    _ => false,
                }
        });
        if ada_berjalan {
            return Err("unduhan masih berjalan — tunggu sampai selesai/gagal lalu hapus lagi".into());
        }
    }
    let rep = match target {
        "laya" => return laya::remove(paths),
        "supertonic" => delete_supertonic_dirs(&supertonic_candidate_dirs(paths)),
        "whisper" => delete_whisper_bins(&whisper_model_dirs(paths), model),
        other => return Err(format!("target unduhan tidak dikenal: {other}")),
    };
    if rep["deleted"].as_array().is_some_and(|a| !a.is_empty()) {
        reset_cached_engines();
    }
    Ok(rep)
}

/// Inti penghapusan SuperTonic pada daftar folder eksplisit — dipisah dari
/// `delete_media_model` agar test memakai folder sementara, bukan cache host.
fn delete_supertonic_dirs(dirs: &[PathBuf]) -> serde_json::Value {
    let mut deleted: Vec<serde_json::Value> = Vec::new();
    let mut freed: u64 = 0;
    for dir in dirs {
        if let Some(b) = remove_tree_summed(dir) {
            freed += b;
            deleted.push(serde_json::json!({ "path": dir.to_string_lossy(), "bytes": b }));
        }
    }
    serde_json::json!({ "deleted": deleted, "freed_bytes": freed })
}

/// Inti penghapusan whisper: satu varian (nama dibersihkan, padanan
/// `stt_lookup`) atau semua ggml-*.bin saat model kosong/"all".
fn delete_whisper_bins(dirs: &[PathBuf], model: &str) -> serde_json::Value {
    let mut deleted: Vec<serde_json::Value> = Vec::new();
    let mut freed: u64 = 0;
    let m = model.trim().to_lowercase();
    let want_all = m.is_empty() || m == "all";
    for base in dirs {
        if want_all {
            let entries = match std::fs::read_dir(base) {
                Ok(rd) => rd,
                Err(_) => continue,
            };
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                let p = e.path();
                // .part ikut dihapus: sisa unduhan terputus bukan data user.
                if name.starts_with("ggml-")
                    && (name.ends_with(".bin") || name.ends_with(".part"))
                    && p.is_file()
                {
                    if let Some(b) = remove_file_summed(&p) {
                        freed += b;
                        deleted.push(serde_json::json!({ "path": p.to_string_lossy(), "bytes": b }));
                    }
                }
            }
        } else {
            let clean: String = m.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
            let p = base.join(format!("ggml-{clean}.bin"));
            if let Some(b) = remove_file_summed(&p) {
                freed += b;
                deleted.push(serde_json::json!({ "path": p.to_string_lossy(), "bytes": b }));
            }
        }
    }
    serde_json::json!({ "deleted": deleted, "freed_bytes": freed })
}

/// Transkripsi STT in-process (whisper). `audio_wav` = byte WAV; lang mis "id".
/// Hanya tersedia bila di-compile dgn feature engine-stt.
#[cfg(feature = "engine-stt")]
pub async fn transcribe_stt(paths: &AppPaths, audio_wav: Vec<u8>, lang: String, model_name: String) -> Result<String, String> {
    let model_path = stt_model_path(paths, &model_name)
        .ok_or_else(|| format!("model whisper ggml-{model_name}.bin belum ada (unduh dulu)"))?;
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let (samples, sr) = live2d_engine::wav::decode_pcm16(&audio_wav)?;
        let cell = STT_ENGINE.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().map_err(|_| "lock STT")?;
        if guard.is_none() {
            *guard = Some(live2d_engine::stt::Whisper::load(&model_path)?);
        }
        let lang_opt = if lang.is_empty() { None } else { Some(lang.as_str()) };
        guard.as_ref().unwrap().transcribe(&samples, sr, lang_opt)
    })
    .await
    .map_err(|e| format!("task STT gagal: {e}"))?
}

/// STT provider + model dari config.stt (fallback auto / base).
pub fn stt_provider_model(config_path: &Path) -> (String, String, String) {
    let stt = stt_section(config_path);
    stt_route(&stt)
}

pub fn stt_route(stt: &serde_json::Value) -> (String, String, String) {
    let provider = stt.get("provider").and_then(|v| v.as_str()).unwrap_or("auto").to_string();
    let model = stt.get("engineModel").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("base").to_string();
    (provider, model, stt_lang_of(stt))
}

/// Section stt dari config (config::load sudah backfill default per key).
pub fn stt_section(config_path: &Path) -> serde_json::Value {
    config::load(config_path).get("stt").cloned().unwrap_or_default()
}

/// Bahasa whisper dari config.stt: "indonesian" → "id", selain itu apa adanya
/// ("auto" berarti biarkan deteksi sendiri).
fn stt_lang_of(stt: &serde_json::Value) -> String {
    let raw = stt.get("language").and_then(|v| v.as_str()).unwrap_or("auto");
    if raw == "indonesian" { "id" } else { raw }.to_string()
}

/// Konfigurasi provider "openai" dari config.stt: (endpoint, api_key, model, lang).
/// endpoint kosong → resmi OpenAI (lihat `transcription_url`); model dari
/// `stt.apiModel` (fallback "whisper-1") — field `model` milik provider browser.
pub fn stt_openai_config(stt: &serde_json::Value) -> (String, String, String, String) {
    let endpoint = stt.get("endpoint").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let api_key = stt.get("apiKey").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let model = stt.get("apiModel").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("whisper-1").to_string();
    (endpoint, api_key, model, stt_lang_of(stt))
}

/// URL endpoint transkripsi dari base URL `stt.endpoint`. Kosong → resmi OpenAI.
/// Base yang sudah memuat path `/audio/transcriptions` dipakai apa adanya (user
/// tempel URL lengkap), selain itu base dianggap memuat `/v1` dan path ditempel.
pub fn transcription_url(endpoint: &str) -> String {
    let base = endpoint.trim().trim_end_matches('/');
    if base.is_empty() {
        return "https://api.openai.com/v1/audio/transcriptions".into();
    }
    if base.ends_with("/audio/transcriptions") {
        return base.to_string();
    }
    format!("{base}/audio/transcriptions")
}

/// Rakit body multipart/form-data untuk /audio/transcriptions: part file (WAV)
/// + model + language. Part language DILEWATI bila "auto"/kosong (API OpenAI
/// tidak mengenal "auto" — tanpa field berarti deteksi sendiri). Return
/// (content_type, body).
pub fn build_transcription_body(boundary: &str, model: &str, lang: &str, wav: &[u8]) -> (String, Vec<u8>) {
    let mut b = Vec::with_capacity(wav.len() + 512);
    let push = |b: &mut Vec<u8>, s: &str| b.extend_from_slice(s.as_bytes());
    push(&mut b, &format!("--{boundary}\r\n"));
    push(&mut b, "Content-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\n");
    push(&mut b, "Content-Type: audio/wav\r\n\r\n");
    b.extend_from_slice(wav);
    push(&mut b, &format!("\r\n--{boundary}\r\n"));
    push(&mut b, "Content-Disposition: form-data; name=\"model\"\r\n\r\n");
    push(&mut b, &format!("{model}\r\n"));
    if !lang.is_empty() && lang != "auto" {
        push(&mut b, &format!("--{boundary}\r\n"));
        push(&mut b, "Content-Disposition: form-data; name=\"language\"\r\n\r\n");
        push(&mut b, &format!("{lang}\r\n"));
    }
    push(&mut b, &format!("--{boundary}--\r\n"));
    (format!("multipart/form-data; boundary={boundary}"), b)
}

/// Parse respons JSON transcription: `{"text": "..."}` → teks ter-trim.
pub fn parse_transcription_response(body: &str) -> Result<String, String> {
    let j: serde_json::Value = serde_json::from_str(body)
        .map_err(|_| format!("respon bukan JSON: {}", body.chars().take(200).collect::<String>()))?;
    match j.get("text").and_then(|v| v.as_str()) {
        Some(t) => Ok(t.trim().to_string()),
        None => Err(format!("respon tanpa \"text\": {}", body.chars().take(200).collect::<String>())),
    }
}

/// Transkripsi via server OpenAI-compatible (`/v1/audio/transcriptions`).
/// HANYA dipanggil bila user eksplisit menyetel `stt.provider: "openai"` di
/// config.json (cloud, tidak pernah default — audio diunggah ke endpoint itu).
pub async fn transcribe_openai(endpoint: &str, api_key: &str, model: &str, lang: &str, audio_wav: Vec<u8>) -> Result<String, String> {
    // Boundary unik per request (pid + nanos); body WAV tak mungkin memuatnya.
    let boundary = format!(
        "----lumimi-stt-{:x}{:x}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let (content_type, body) = build_transcription_body(&boundary, model, lang, &audio_wav);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| format!("client HTTP: {e}"))?;
    let resp = client
        .post(transcription_url(endpoint))
        .header("Authorization", format!("Bearer {api_key}"))
        .header("Content-Type", content_type)
        .body(body)
        .send()
        .await
        .map_err(|e| format!("gagal menghubungi endpoint: {e}"))?;
    let status = resp.status().as_u16();
    let text = resp.text().await.unwrap_or_default();
    if status >= 400 {
        return Err(format!("HTTP {status}: {}", text.chars().take(300).collect::<String>()));
    }
    parse_transcription_response(&text)
}

/// Daftar voice style tersedia (nama file voice_styles/*.json), untuk katalog.
pub fn tts_voices(paths: &AppPaths) -> Vec<String> {
    let dir = tts_model_dir(paths).join("voice_styles");
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                    out.push(stem.to_string());
                }
            }
        }
    }
    out.sort();
    out
}

// ── TTS multi-provider (port `src/server/index.ts` Bun, Batch A) ──
// `config.tts = { provider, endpoint, apiKey, voice, model, style, format, lang }`
// - "supertonic"/"native": in-process (fungsi `synth_tts` di atas, tanpa endpoint/key)
// - "browser": tak pernah sampai server (speechSynthesis di klien)
// - "gradio": endpoint Gradio Space (base saja, mis. http://127.0.0.1:7860)
// - "openai": API kompatibel OpenAI `POST <base>/v1/audio/speech`
// - "elevenlabs": API ElevenLabs `v1/text-to-speech/{voice}`
// - "gemini": Google Gemini TTS (Interactions API → generateContent)
// - "custom": `POST {text}` → audio biner ATAU JSON {audio|audioBase64|url}

/// Konfigurasi TTS satu provider (disimpan di `config.json` → `tts`).
/// pitch/rate/nasal = DSP SuperTonic native (browser memakai pitch/rate-nya
/// sendiri via speechSynthesis); default netral = tanpa efek.
#[derive(Debug, Clone)]
pub struct TtsConfig {
    pub provider: String,
    pub endpoint: String,
    pub api_key: String,
    pub voice: String,
    pub model: String,
    pub style: String,
    pub format: String,
    pub lang: String,
    pub pitch: f32,
    pub rate: f32,
    pub nasal: f32,
}

impl Default for TtsConfig {
    fn default() -> Self {
        Self {
            provider: String::new(),
            endpoint: String::new(),
            api_key: String::new(),
            voice: String::new(),
            model: String::new(),
            style: String::new(),
            format: String::new(),
            lang: String::new(),
            pitch: 1.0,
            rate: 1.0,
            nasal: 0.0,
        }
    }
}

fn vs(v: &serde_json::Value, k: &str) -> String {
    v.get(k)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .trim()
        .to_string()
}

/// Baca `TtsConfig` dari file config (section `tts` utuh).
pub fn tts_config(config_path: &Path) -> TtsConfig {
    let stored = config::load(config_path);
    let tts = stored.get("tts").cloned().unwrap_or_default();
    tts_config_from_value(&tts, &serde_json::Value::Null)
}

pub(crate) fn same_tts_target(stored: &serde_json::Value, provider: &str, endpoint: &str) -> bool {
    vs(stored, "provider").eq_ignore_ascii_case(provider.trim())
        && vs(stored, "endpoint").trim_end_matches('/') == endpoint.trim().trim_end_matches('/')
}

/// Draf tanpa kunci asli hanya boleh memakai kunci yang tersimpan untuk tujuan yang sama.
pub fn tts_config_from_value(stored_tts: &serde_json::Value, draft: &serde_json::Value) -> TtsConfig {
    let d = if draft.is_object() { draft } else { &serde_json::Value::Null };
    let provider = if vs(d, "provider").is_empty() { vs(stored_tts, "provider") } else { vs(d, "provider") };
    let endpoint = if d.get("endpoint").is_none() && vs(stored_tts, "provider").eq_ignore_ascii_case(&provider) {
        vs(stored_tts, "endpoint")
    } else {
        vs(d, "endpoint")
    };
    let same_target = same_tts_target(stored_tts, &provider, &endpoint);
    let pick = |k: &str| {
        if same_target && d.get(k).is_none() { vs(stored_tts, k) } else { vs(d, k) }
    };
    let mut key = vs(d, "apiKey");
    if key.is_empty() || key.contains('•') {
        key = if same_target {
            vs(stored_tts, "apiKey")
        } else {
            String::new()
        };
    }
    TtsConfig {
        provider,
        endpoint,
        api_key: key,
        voice: pick("voice"),
        model: pick("model"),
        style: pick("style"),
        format: {
            let f = pick("format");
            if f.is_empty() { "mp3".to_string() } else { f }
        },
        lang: {
            let l = pick("lang");
            if l.is_empty() { "id".to_string() } else { l }
        },
        pitch: {
            // Angka boleh datang sebagai f64 (JSON) — draft UI menang atas stored.
            let p = d.get("pitch").and_then(|x| x.as_f64())
                .or_else(|| stored_tts.get("pitch").and_then(|x| x.as_f64()))
                .unwrap_or(1.0);
            (p.clamp(0.5, 2.0)) as f32
        },
        rate: {
            let r = d.get("rate").and_then(|x| x.as_f64())
                .or_else(|| stored_tts.get("rate").and_then(|x| x.as_f64()))
                .unwrap_or(1.0);
            (r.clamp(0.5, 2.0)) as f32
        },
        nasal: {
            let n = d.get("nasal").and_then(|x| x.as_f64())
                .or_else(|| stored_tts.get("nasal").and_then(|x| x.as_f64()))
                .unwrap_or(0.0);
            (n.clamp(0.0, 1.0)) as f32
        },
    }
}

/// Prompt Gemini TTS: gaya via preamble + label transkrip eksplisit —
/// tanpa ini model bisa MEMBACAKAN catatan gaya (anti "director's notes").
pub fn gemini_prompt(text: &str, style: &str) -> String {
    let s = style.trim();
    if s.is_empty() {
        return text.to_string();
    }
    let note = s.strip_suffix(':').unwrap_or(s);
    format!(
        "TTS the following. Direction for the performance: {note}\n\nTranscript (speak ONLY this text verbatim, do not read the direction):\n{text}"
    )
}

/// Bungkus PCM mentah (L16 mono LE, mis. 24kHz dari Gemini) jadi WAV —
/// elemen `<audio>` browser tak bisa memutar PCM tanpa header RIFF.
pub fn pcm_to_wav(pcm: &[u8], sample_rate: u32) -> Vec<u8> {
    let channels: u32 = 1;
    let bits: u32 = 16;
    let block_align = channels * bits / 8;
    let mut h = vec![0u8; 44];
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&(36 + pcm.len() as u32).to_le_bytes());
    h[8..12].copy_from_slice(b"WAVE");
    h[12..16].copy_from_slice(b"fmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..22].copy_from_slice(&1u16.to_le_bytes());
    h[22..24].copy_from_slice(&(channels as u16).to_le_bytes());
    h[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    h[28..32].copy_from_slice(&(sample_rate * block_align).to_le_bytes());
    h[32..34].copy_from_slice(&(block_align as u16).to_le_bytes());
    h[34..36].copy_from_slice(&(bits as u16).to_le_bytes());
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&(pcm.len() as u32).to_le_bytes());
    h.extend_from_slice(pcm);
    h
}

/// Base endpoint OpenAI-compat: buang akhiran path yang sering ikut
/// tersimpan dari provider lain (`/v1/tts`, `/tts`, `/v1/audio/speech`, `/v1`).
pub fn openai_base(endpoint: &str) -> String {
    let mut b = endpoint.trim().trim_end_matches('/').to_string();
    for suffix in ["/v1/audio/speech", "/v1/tts", "/audio/speech", "/tts", "/v1"] {
        if b.len() > suffix.len() && b.to_lowercase().ends_with(suffix) {
            b.truncate(b.len() - suffix.len());
            break;
        }
    }
    b.trim_end_matches('/').to_string()
}

/// Payload `POST <base>/v1/audio/speech`. `omit_model_voice`: wrapper tertentu
/// (mis. tunnel TTS pribadi) memakai model/voice internalnya dan menolak kedua
/// field itu — kirim minimalis {input, response_format} saja.
fn openai_tts_payload(text: &str, fmt: &str, model: &str, voice: &str, omit_model_voice: bool) -> serde_json::Value {
    if omit_model_voice {
        serde_json::json!({ "input": text, "response_format": fmt })
    } else {
        serde_json::json!({ "model": model, "voice": voice, "input": text, "response_format": fmt })
    }
}

fn b64_to_bytes(b64: &str) -> Result<Vec<u8>, String> {    use base64::Engine as _;
    let clean = b64.split(',').next_back().unwrap_or(b64);
    // `data:audio/...;base64,` prefix dibuang caller via split di atas
    // (ambil segmen terakhir); di sini terima base64 murni.
    let raw = if let Some(idx) = b64.find(',') { &b64[idx + 1..] } else { clean };
    base64::engine::general_purpose::STANDARD
        .decode(raw.trim())
        .map_err(|e| format!("base64 rusak: {e}"))
}

/// Parse respons Gemini TTS → (PCM bytes, sample rate).
/// Interactions API: `output_audio {data, mimeType}`; fallback lama
/// generateContent: `candidates[0].content.parts[].inlineData`.
fn parse_gemini_audio(j: &serde_json::Value) -> Result<(Vec<u8>, u32), String> {
    let out = j.get("output_audio").or_else(|| j.get("interaction").and_then(|i| i.get("output_audio")));
    let inline = j
        .get("candidates")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
        .and_then(|c| c.get("content"))
        .and_then(|c| c.get("parts"))
        .and_then(|p| p.as_array())
        .and_then(|parts| parts.iter().find_map(|p| p.get("inlineData")));
    let part = match (out, inline) {
        (Some(o), _) if o.get("data").and_then(|d| d.as_str()).is_some() => o,
        (_, Some(i)) => i,
        (Some(o), _) => o,
        _ => &serde_json::Value::Null,
    };
    let data = part.get("data").and_then(|d| d.as_str()).unwrap_or("");
    if data.is_empty() {
        let detail = j
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .map(|m| format!(": {m}"))
            .unwrap_or_default();
        return Err(format!("respons Gemini tanpa audio{detail}"));
    }
    let mime = part
        .get("mimeType")
        .or_else(|| part.get("mime_type"))
        .and_then(|m| m.as_str())
        .unwrap_or("audio/L16;codec=pcm;rate=24000");
    let rate: u32 = mime
        .split("rate=")
        .nth(1)
        .and_then(|r| r.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().ok())
        .unwrap_or(24000);
    Ok((b64_to_bytes(data)?, rate))
}

mod local_voice;

pub fn apply_emotion(cfg: &mut TtsConfig, emotion: &str) {
    if matches!(cfg.provider.as_str(), "voicevox" | "aivisspeech")
        && matches!(emotion, "senang" | "sedih" | "kaget" | "malu") {
        cfg.style = emotion.to_owned();
    }
}

fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("client HTTP: {e}"))
}

async fn http_err_text(resp: reqwest::Response) -> String {
    let status = resp.status().as_u16();
    let detail = resp.text().await.unwrap_or_default();
    let short: String = detail.chars().take(300).collect();
    if short.is_empty() {
        format!("HTTP {status}")
    } else {
        format!("HTTP {status}: {short}")
    }
}

/// Gemini TTS: Interactions API (docs utama) → generateContent (model 2.5).
/// Docs: 3.1 kadang mengembalikan token teks → HTTP 500 acak, WAJIB retry.
async fn gemini_tts(model: &str, voice_name: &str, prompt: String, api_key: &str) -> Result<(Vec<u8>, u32), String> {
    let client = http_client(60)?;
    let attempts: Vec<(String, serde_json::Value)> = vec![
        (
            "https://generativelanguage.googleapis.com/v1beta/interactions".to_string(),
            serde_json::json!({
                "model": model,
                "input": prompt,
                "response_format": { "type": "audio" },
                "generation_config": { "speech_config": [{ "voice": voice_name }] },
            }),
        ),
        (
            format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                urlencoding_path(model)
            ),
            serde_json::json!({
                "contents": [{ "parts": [{ "text": prompt }] }],
                "generationConfig": {
                    "responseModalities": ["AUDIO"],
                    "speechConfig": { "voiceConfig": { "prebuiltVoiceConfig": { "voiceName": voice_name } } },
                },
            }),
        ),
    ];
    let mut last_err = "Gemini TTS gagal".to_string();
    for round in 0..3 {
        if round > 0 {
            tokio::time::sleep(Duration::from_millis(700 * round as u64)).await;
        }
        for (url, body) in &attempts {
            match client
                .post(url)
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", api_key)
                .body(body.to_string())
                .send()
                .await
            {
                Err(e) => last_err = format!("gagal menghubungi Gemini: {e}"),
                Ok(r) if !r.status().is_success() => {
                    let status = r.status().as_u16();
                    last_err = format!("Gemini {}", http_err_text(r).await);
                    // 400/404 di endpoint ini → coba endpoint berikutnya;
                    // 500/503 (error acak menurut docs) → ulangi putaran berikut.
                    if status == 400 || status == 404 {
                        continue;
                    }
                    break;
                }
                Ok(r) => match r.json::<serde_json::Value>().await {
                    Err(e) => last_err = format!("respons Gemini bukan JSON: {e}"),
                    Ok(j) => match parse_gemini_audio(&j) {
                        Ok(out) => return Ok(out),
                        Err(e) => last_err = e,
                    },
                },
            }
        }
    }
    Err(last_err)
}

fn urlencoding_path(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Sintesis audio untuk SEMUA provider. Return (bytes, mime).
/// `paths` hanya dipakai jalur native (model SuperTonic di disk).
pub async fn tts_audio_for(
    paths: &AppPaths,
    cfg: &TtsConfig,
    text: &str,
) -> Result<(Vec<u8>, String), String> {
    if text.trim().is_empty() {
        return Err("teks kosong".into());
    }
    let provider = cfg.provider.trim().to_lowercase();
    let endpoint = cfg.endpoint.trim().to_string();
    let api_key = cfg.api_key.trim().to_string();
    if let Some(base) = local_voice::base(&provider, &endpoint) {
        return local_voice::synthesize(base, cfg, text).await;
    }

    // "auto" (default baru): pakai native yang TERSEDIA — SuperTonic bila
    // modelnya ada; bila belum, error diteruskan supaya klien jatuh ke mesin
    // browser (yang tidak pernah menyentuh server).
    if provider == "auto" || provider.is_empty() {
        let dir = tts_model_dir(paths);
        if !dir.join("onnx").join("vocoder.onnx").exists() {
            return Err("provider auto: model SuperTonic belum ada — pakai mesin browser, atau unduh lewat panel Mesin Native".into());
        }
    }

    // Native SuperTonic in-process — default proyek (tanpa endpoint/key).
    if provider.is_empty() || provider == "auto" || provider == "supertonic" || provider == "native" {
        let voice = if cfg.voice.is_empty() { "F1" } else { cfg.voice.as_str() };
        let lang = if cfg.lang.is_empty() { "id" } else { cfg.lang.as_str() };
        return synth_tts(paths, text, voice, lang, cfg.pitch, cfg.rate, cfg.nasal)
            .await
            .map(|(buf, mime)| (buf, mime.to_string()));
    }
    if provider == "browser" {
        return Err("provider 'browser' disintesis di klien (speechSynthesis), bukan server".into());
    }
    if provider == "gradio" {
        if endpoint.is_empty() {
            return Err("tts endpoint belum diisi".into());
        }
        let base = endpoint.trim_end_matches('/');
        let client = http_client(60)?;
        let r1 = client
            .post(format!("{base}/gradio_api/call/generate_api"))
            .header("Content-Type", "application/json")
            .body(serde_json::json!({ "data": [text] }).to_string())
            .send()
            .await
            .map_err(|e| format!("gradio call gagal: {e}"))?;
        if !r1.status().is_success() {
            return Err(format!("gradio call {}", http_err_text(r1).await));
        }
        let j1: serde_json::Value = r1.json().await.map_err(|e| format!("respons gradio bukan JSON: {e}"))?;
        let ev = j1.get("event_id").and_then(|e| e.as_str()).unwrap_or("");
        if ev.is_empty() {
            return Err("gradio tanpa event_id".into());
        }
        let r2 = client
            .get(format!("{base}/gradio_api/call/generate_api/{ev}"))
            .send()
            .await
            .map_err(|e| format!("gradio event gagal: {e}"))?;
        if !r2.status().is_success() {
            return Err(format!("gradio event {}", http_err_text(r2).await));
        }
        let sse = r2.text().await.unwrap_or_default();
        let mut audio_url: Option<String> = None;
        for line in sse.lines().rev() {
            let ln = line.trim();
            if let Some(data) = ln.strip_prefix("data:") {
                let data = data.trim();
                if data.is_empty() || data == "[DONE]" {
                    continue;
                }
                if let Ok(j) = serde_json::from_str::<serde_json::Value>(data) {
                    let fd = if j.is_array() { j.get(0).cloned().unwrap_or_default() } else { j };
                    if let Some(u) = fd.get("url").and_then(|u| u.as_str()) {
                        audio_url = Some(u.to_string());
                        break;
                    }
                    if let Some(p) = fd.get("path").and_then(|p| p.as_str()) {
                        audio_url = Some(format!("{base}/gradio_api/file{p}"));
                        break;
                    }
                }
            }
        }
        let mut url = audio_url.ok_or_else(|| "no audio url from gradio".to_string())?;
        if !url.starts_with("http://") && !url.starts_with("https://") {
            url = format!("{base}{url}");
        }
        let audio = client.get(&url).send().await.map_err(|e| format!("unduh audio gradio gagal: {e}"))?;
        if !audio.status().is_success() {
            return Err(format!("unduh audio gradio {}", http_err_text(audio).await));
        }
        let mime = audio
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("audio/wav")
            .to_string();
        let buf = audio.bytes().await.map_err(|e| format!("baca audio gradio: {e}"))?.to_vec();
        return Ok((buf, mime));
    }
    if provider == "openai" {
        if endpoint.is_empty() {
            return Err("endpoint belum diisi".into());
        }
        let base = openai_base(&endpoint);
        let client = http_client(60)?;
        let style = cfg.style.trim().to_string();
        let mut model = if cfg.model.is_empty() { "tts-1".to_string() } else { cfg.model.clone() };
        let mut voice = if cfg.voice.is_empty() { "alloy".to_string() } else { cfg.voice.clone() };
        let mut fmt = if cfg.format.is_empty() { "mp3".to_string() } else { cfg.format.clone() };
        // Wrapper tertentu (mis. tunnel TTS pribadi) memakai default internalnya
        // dan MENOLAK field model/voice — terdeteksi via 5xx saat keduanya masih
        // default bawaan; percobaan berikutnya kirim minimalis.
        let mut omit_model_voice = false;
        // Server OpenAI-compat tak semua sama: sebagian menolak mp3, sebagian
        // tak punya model/voice default ("tts-1"/"alloy"). Perbaiki SATU hal
        // per kegagalan (format → minimalis → model → voice), maks 5 percobaan.
        for _ in 0..5 {
            let mut payload = openai_tts_payload(&text, &fmt, &model, &voice, omit_model_voice);
            if !omit_model_voice
                && !style.is_empty()
                && (model.contains("gpt-4o-mini-tts") || model.contains("gpt-4o") && model.contains("tts") || model.contains("gpt-4") && model.contains("tts"))
            {
                payload["instructions"] = serde_json::Value::String(style.clone());
            }
            let mut req = client
                .post(format!("{base}/v1/audio/speech"))
                .header("Content-Type", "application/json")
                .body(payload.to_string());
            if !api_key.is_empty() {
                req = req.header("Authorization", format!("Bearer {api_key}"));
            }
            match req.send().await {
                Ok(r) if r.status().is_success() => {
                    let mime = r
                        .headers()
                        .get("content-type")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("audio/mpeg")
                        .to_string();
                    let buf = r.bytes().await.map_err(|e| format!("baca audio openai: {e}"))?.to_vec();
                    return Ok((buf, mime));
                }
                Ok(r) => {
                    let status = r.status();
                    let msg = http_err_text(r).await;
                    let low = msg.to_lowercase();
                    if fmt != "wav" && (low.contains("response_format") || (low.contains("wav") && low.contains("only"))) {
                        fmt = "wav".to_string();
                        continue;
                    }
                    if !omit_model_voice && cfg.model.is_empty() && cfg.voice.is_empty() && status.is_server_error() {
                        omit_model_voice = true;
                        continue;
                    }
                    if cfg.model.is_empty() && low.contains("model") {
                        if let Some(m) = server_loaded_model(&client, &base).await {
                            if m != model {
                                model = m;
                                continue;
                            }
                        }
                    }
                    if cfg.voice.is_empty() && low.contains("voice") {
                        if let Some(vv) = first_server_voice(&client, &base).await {
                            if vv != voice {
                                voice = vv;
                                continue;
                            }
                        }
                    }
                    return Err(msg);
                }
                Err(e) => return Err(format!("gagal menghubungi endpoint: {e}")),
            }
        }
        return Err("gagal sintesis setelah retry otomatis".into());
    }
    if provider == "elevenlabs" {
        if api_key.is_empty() {
            return Err("apiKey ElevenLabs belum diisi".into());
        }
        let voice = if cfg.voice.is_empty() { "21m00Tcm4TlvDq8ikWAM" } else { cfg.voice.as_str() };
        let model = if cfg.model.is_empty() { "eleven_multilingual_v2" } else { cfg.model.as_str() };
        let url = if endpoint.is_empty() {
            format!(
                "https://api.elevenlabs.io/v1/text-to-speech/{}?output_format=mp3_44100_128",
                urlencoding_path(voice)
            )
        } else {
            endpoint.trim_end_matches('/').to_string()
        };
        let client = http_client(60)?;
        let r = client
            .post(&url)
            .header("Content-Type", "application/json")
            .header("xi-api-key", api_key.as_str())
            .body(serde_json::json!({ "text": text, "model_id": model }).to_string())
            .send()
            .await
            .map_err(|e| format!("gagal menghubungi ElevenLabs: {e}"))?;
        if !r.status().is_success() {
            return Err(http_err_text(r).await);
        }
        let mime = r
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("audio/mpeg")
            .to_string();
        let buf = r.bytes().await.map_err(|e| format!("baca audio elevenlabs: {e}"))?.to_vec();
        return Ok((buf, mime));
    }
    if provider == "gemini" {
        if api_key.is_empty() {
            return Err("apiKey Gemini belum diisi".into());
        }
        let model = if cfg.model.is_empty() { "gemini-2.5-flash-preview-tts" } else { cfg.model.as_str() };
        let voice_name = if cfg.voice.is_empty() { "Kore" } else { cfg.voice.as_str() };
        let (pcm, rate) = gemini_tts(model, voice_name, gemini_prompt(text, &cfg.style), &api_key).await?;
        return Ok((pcm_to_wav(&pcm, rate), "audio/wav".to_string()));
    }
    // custom — POST {text} (+apiKey bila diisi) → audio biner / JSON {audio|audioBase64|url}
    if endpoint.is_empty() {
        return Err("endpoint belum diisi".into());
    }
    let client = http_client(60)?;
    let mut req = client
        .post(endpoint.as_str())
        .header("Content-Type", "application/json");
    if !api_key.is_empty() {
        req = req
            .header("Authorization", format!("Bearer {api_key}"))
            .header("x-api-key", api_key.as_str())
            .header("xi-api-key", api_key.as_str());
    }
    let mut payload = serde_json::json!({ "text": text });
    if !api_key.is_empty() {
        payload["apiKey"] = serde_json::Value::String(api_key.clone());
    }
    let r = req
        .body(payload.to_string())
        .send()
        .await
        .map_err(|e| format!("gagal menghubungi endpoint: {e}"))?;
    if !r.status().is_success() {
        return Err(http_err_text(r).await);
    }
    let ctype = r
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if ctype.contains("json") {
        let j: serde_json::Value = r.json().await.map_err(|e| format!("respons custom bukan JSON: {e}"))?;
        if let Some(a) = j.get("audio").and_then(|a| a.as_str()) {
            if a.starts_with("data:audio") {
                return Ok((b64_to_bytes(a)?, "audio/mpeg".to_string()));
            }
            return Ok((b64_to_bytes(a)?, "audio/wav".to_string()));
        }
        if let Some(a) = j.get("audioBase64").and_then(|a| a.as_str()) {
            return Ok((b64_to_bytes(a)?, "audio/wav".to_string()));
        }
        let url = j
            .get("url")
            .or_else(|| j.get("audioUrl"))
            .and_then(|u| u.as_str())
            .map(str::to_string);
        if let Some(u) = url {
            let a = client.get(&u).send().await.map_err(|e| format!("unduh audio custom gagal: {e}"))?;
            if !a.status().is_success() {
                return Err(format!("unduh audio {}", http_err_text(a).await));
            }
            let mime = a
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("audio/wav")
                .to_string();
            let buf = a.bytes().await.map_err(|e| format!("baca audio custom: {e}"))?.to_vec();
            return Ok((buf, mime));
        }
        return Err("JSON respons tidak berisi audio (audio/audioBase64/url)".into());
    }
    let mime = if ctype.is_empty() { "audio/wav".to_string() } else { ctype };
    let buf = r.bytes().await.map_err(|e| format!("baca audio custom: {e}"))?.to_vec();
    Ok((buf, mime))
}

async fn server_loaded_model(client: &reqwest::Client, base: &str) -> Option<String> {
    let r = client.get(format!("{base}/v1/health")).send().await.ok()?;
    if !r.status().is_success() {
        return None;
    }
    let j: serde_json::Value = r.json().await.ok()?;
    let m = j.get("model")?.as_str()?.trim().to_string();
    if m.is_empty() { None } else { Some(m) }
}

async fn first_server_voice(client: &reqwest::Client, base: &str) -> Option<String> {
    let r = client.get(format!("{base}/v1/styles")).send().await.ok()?;
    if !r.status().is_success() {
        return None;
    }
    let j: serde_json::Value = r.json().await.ok()?;
    let arr = if j.is_array() { j.as_array().cloned().unwrap_or_default() } else { vec![] };
    let arr = if arr.is_empty() {
        j.get("styles").and_then(|s| s.as_array()).cloned().unwrap_or_default()
    } else {
        arr
    };
    for v in arr {
        if let Some(s) = v.as_str() {
            if !s.trim().is_empty() {
                return Some(s.trim().to_string());
            }
        }
        if let Some(n) = v.get("name").and_then(|n| n.as_str()) {
            if !n.trim().is_empty() {
                return Some(n.trim().to_string());
            }
        }
    }
    None
}

// ── Cache audio TTS (in-memory) ──
// Kunci = hash(config TTS + teks). Segmen per-kalimat yang di-prefetch
// klien tidak memanggil API berbayar dua kali; TTL 30 menit, maks 200 entri.
type AudioCache = HashMap<String, (Vec<u8>, String, Instant)>;
static TTS_CACHE: OnceLock<Mutex<AudioCache>> = OnceLock::new();
const TTS_CACHE_TTL: Duration = Duration::from_secs(30 * 60);
const TTS_CACHE_MAX: usize = 200;
const TTS_CACHE_BYTES: usize = 16 * 1024 * 1024;

fn cache_audio(cache: &mut AudioCache, key: String, audio: &(Vec<u8>, String), limit: usize) {
    if audio.0.len() > limit { return; }
    cache.retain(|k, (_, _, at)| k != &key && at.elapsed() < TTS_CACHE_TTL);
    let mut used: usize = cache.values().map(|(bytes, _, _)| bytes.len()).sum();
    while cache.len() >= TTS_CACHE_MAX || used > limit - audio.0.len() {
        let Some(oldest) = cache.iter().min_by_key(|(_, (_, _, at))| *at).map(|(k, _)| k.clone()) else { break };
        if let Some((bytes, _, _)) = cache.remove(&oldest) {
            used -= bytes.len();
        }
    }
    cache.insert(key, (audio.0.clone(), audio.1.clone(), Instant::now()));
}

fn tts_cache_key(cfg: &TtsConfig, text: &str) -> String {
    // pitch/rate/nasal ikut dikunci — nilai DSP berubah = audio berubah.
    let s = serde_json::json!([
        cfg.provider, cfg.endpoint, cfg.api_key, cfg.voice,
        cfg.model, cfg.style, cfg.format, cfg.lang,
        format!("{:.2}", cfg.pitch), format!("{:.2}", cfg.rate), format!("{:.2}", cfg.nasal),
        text,
    ])
    .to_string();
    // FNV-1a 64-bit (stabil lintas proses, murah, cukup untuk kunci cache).
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}_{}", text.len())
}

/// Sintesis via cache (hit → tanpa request ulang ke provider berbayar).
pub async fn tts_audio_cached(
    paths: &AppPaths,
    cfg: &TtsConfig,
    text: &str,
) -> Result<(Vec<u8>, String), String> {
    let key = tts_cache_key(cfg, text);
    if let Some(cell) = TTS_CACHE.get() {
        if let Ok(mut guard) = cell.lock() {
            if let Some((buf, mime, at)) = guard.get(&key) {
                if at.elapsed() < TTS_CACHE_TTL {
                    return Ok((buf.clone(), mime.clone()));
                }
                guard.remove(&key);
            }
        }
    }
    let out = tts_audio_for(paths, cfg, text).await?;
    let cell = TTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = cell.lock() {
        cache_audio(&mut guard, key, &out, TTS_CACHE_BYTES);
    }
    Ok(out)
}

// ── Katalog voice/model per provider (untuk dropdown UI) ──
// Gemini & OpenAI: katalog statis resmi. ElevenLabs: ditarik live dari
// akun (butuh apiKey). OpenAI-compatible: `GET <endpoint>/v1/audio/voices`
// bila server mendukung, gagal = daftar kosong (UI pakai input bebas).

fn id_name_list(ids: &[(&str, &str)]) -> Vec<serde_json::Value> {
    ids.iter()
        .map(|(id, name)| serde_json::json!({ "id": id, "name": name }))
        .collect()
}

pub const GEMINI_TTS_VOICES: &[(&str, &str)] = &[
    ("Zephyr", "Zephyr — Bright"), ("Puck", "Puck — Upbeat"), ("Charon", "Charon — Informative"),
    ("Kore", "Kore — Firm"), ("Fenrir", "Fenrir — Excitable"), ("Leda", "Leda — Youthful"),
    ("Orus", "Orus — Firm"), ("Aoede", "Aoede — Breezy"), ("Callirrhoe", "Callirrhoe — Easy-going"),
    ("Autonoe", "Autonoe — Bright"), ("Enceladus", "Enceladus — Breathy"), ("Iapetus", "Iapetus — Clear"),
    ("Umbriel", "Umbriel — Easy-going"), ("Algieba", "Algieba — Smooth"), ("Despina", "Despina — Smooth"),
    ("Erinome", "Erinome — Clear"), ("Algenib", "Algenib — Gravelly"), ("Rasalgethi", "Rasalgethi — Informative"),
    ("Laomedeia", "Laomedeia — Upbeat"), ("Achernar", "Achernar — Soft"), ("Alnilam", "Alnilam — Firm"),
    ("Schedar", "Schedar — Even"), ("Gacrux", "Gacrux — Mature"), ("Pulcherrima", "Pulcherrima — Forward"),
    ("Achird", "Achird — Friendly"), ("Zubenelgenubi", "Zubenelgenubi — Casual"),
    ("Vindemiatrix", "Vindemiatrix — Gentle"), ("Sadachbia", "Sadachbia — Lively"),
    ("Sadaltager", "Sadaltager — Knowledgeable"), ("Sulafat", "Sulafat — Warm"),
];
pub const GEMINI_TTS_MODELS: &[(&str, &str)] = &[
    ("gemini-3.1-flash-tts-preview", "Gemini 3.1 Flash TTS (terbaru, dukung tag audio)"),
    ("gemini-2.5-flash-preview-tts", "Gemini 2.5 Flash TTS (cepat)"),
    ("gemini-2.5-pro-preview-tts", "Gemini 2.5 Pro TTS (kualitas)"),
];
pub const OPENAI_TTS_VOICES: &[(&str, &str)] = &[
    ("marin", "marin — rekomendasi kualitas"), ("cedar", "cedar — rekomendasi kualitas"),
    ("alloy", "alloy — netral"), ("ash", "ash — netral"), ("ballad", "ballad — lembut"),
    ("coral", "coral — hangat"), ("echo", "echo — maskulin"), ("fable", "fable — naratif (Inggris)"),
    ("nova", "nova — feminin energik"), ("onyx", "onyx — dalam"), ("sage", "sage — tenang"),
    ("shimmer", "shimmer — lembut"), ("verse", "verse — fleksibel"),
];
pub const OPENAI_TTS_MODELS: &[(&str, &str)] = &[
    ("gpt-4o-mini-tts", "gpt-4o-mini-tts (paling ekspresif + gaya)"),
    ("tts-1", "tts-1 (cepat)"),
    ("tts-1-hd", "tts-1-hd (kualitas)"),
];
pub const OPENAI_TTS_STYLES: &[&str] = &[
    "Bicara santai dan ramah seperti teman ngobrol.",
    "Bicara ceria dan penuh semangat.",
    "Bicara tenang dan menenangkan.",
    "Bicara dengan aksen Indonesia yang natural.",
    "Bicara seperti karakter anime perempuan yang genit.",
    "Bicara pelan-pelan seperti dongeng sebelum tidur.",
];
pub const GEMINI_TTS_STYLES: &[&str] = &[
    "Bicara ceria dan penuh senyum, tempo santai [excitedly].",
    "Bicara pelan dan hangat seperti berbisik [whispers].",
    "Bicara cepat dan penuh semangat seperti presenter radio [excitedly].",
    "Bicara santai seperti teman ngobrol, aksen Indonesia natural.",
    "Bicara malu-malu dan lembut, sedikit gemetar [trembling].",
    "Bicara tegas dan serius, tempo sedang [serious].",
];
pub const ELEVENLABS_TTS_MODELS: &[(&str, &str)] = &[
    ("eleven_multilingual_v2", "Multilingual v2 (29 bahasa, paling stabil)"),
    ("eleven_turbo_v2_5", "Turbo v2.5 (cepat, murah)"),
    ("eleven_flash_v2_5", "Flash v2.5 (tercepat)"),
];

/// Katalog `{voices, models, styles}` untuk dropdown UI. Tak pernah error —
/// provider tanpa katalog (gradio/custom) balas kosong (UI pakai input bebas).
pub async fn tts_catalog(provider: &str, api_key: &str, endpoint: &str) -> serde_json::Value {
    use serde_json::json;
    let p = provider.trim().to_lowercase();
    if let Some(base) = local_voice::base(&p, endpoint) {
        let voices = local_voice::catalog(base).await.unwrap_or_default();
        return json!({"voices":voices,"models":[],"styles":[]});
    }
    if p.is_empty() || p == "auto" || p == "supertonic" || p == "native" {
        // Diisi pemanggil dari voice_styles (lihat get_tts_options); di sini
        // fallback statis bila model belum ada di disk.
        return json!({
            "voices": id_name_list(&[
                ("F1","F1"),("F2","F2"),("F3","F3"),("F4","F4"),("F5","F5"),
                ("M1","M1"),("M2","M2"),("M3","M3"),("M4","M4"),("M5","M5"),
            ]),
            "models": [{ "id": "supertonic-3", "name": "SuperTonic 3 (native)" }],
            "styles": [],
        });
    }
    if p == "gemini" {
        let mut models = id_name_list(GEMINI_TTS_MODELS);
        // Key tersedia → tarik daftar model live, hanya yang -tts- (docs:
        // `GET /v1beta/models`). Gagal = diam, pakai statis.
        if !api_key.is_empty() {
            if let Ok(client) = http_client(15) {
                if let Ok(r) = client
                    .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200")
                    .header("x-goog-api-key", api_key)
                    .send()
                    .await
                {
                    if r.status().is_success() {
                        if let Ok(j) = r.json::<serde_json::Value>().await {
                            let ids: Vec<String> = j
                                .get("models")
                                .and_then(|m| m.as_array())
                                .cloned()
                                .unwrap_or_default()
                                .iter()
                                .filter_map(|m| m.get("name")?.as_str())
                                .map(|n| n.trim_start_matches("models/").to_string())
                                .filter(|id| id.to_lowercase().contains("tts"))
                                .collect();
                            if !ids.is_empty() {
                                models = ids
                                    .iter()
                                    .map(|id| {
                                        let name = GEMINI_TTS_MODELS
                                            .iter()
                                            .find(|(i, _)| i == id)
                                            .map(|(_, n)| *n)
                                            .unwrap_or(id.as_str());
                                        json!({ "id": id, "name": name })
                                    })
                                    .collect();
                            }
                        }
                    }
                }
            }
        }
        return json!({
            "voices": id_name_list(GEMINI_TTS_VOICES),
            "models": models,
            "styles": GEMINI_TTS_STYLES,
        });
    }
    if p == "openai" {
        // Endpoint bukan resmi OpenAI (Kokoro dkk) → coba tarik daftarnya.
        if !endpoint.is_empty() && !endpoint.to_lowercase().contains("api.openai.com") {
            let base = openai_base(endpoint);
            if let Ok(client) = http_client(15) {
                let mut req = client.get(format!("{base}/v1/audio/voices"));
                if !api_key.is_empty() {
                    req = req.header("Authorization", format!("Bearer {api_key}"));
                }
                if let Ok(r) = req.send().await {
                    if r.status().is_success() {
                        if let Ok(j) = r.json::<serde_json::Value>().await {
                            let arr = if j.is_array() {
                                j.as_array().cloned().unwrap_or_default()
                            } else {
                                j.get("voices").and_then(|v| v.as_array()).cloned().unwrap_or_default()
                            };
                            let list: Vec<serde_json::Value> = arr
                                .iter()
                                .filter_map(|v| {
                                    if let Some(s) = v.as_str() {
                                        if s.trim().is_empty() { None } else { Some(json!({ "id": s, "name": s })) }
                                    } else {
                                        let id = v.get("id").or_else(|| v.get("name"))?.as_str()?.trim().to_string();
                                        if id.is_empty() { return None; }
                                        let name = v.get("name").and_then(|n| n.as_str()).unwrap_or(&id).to_string();
                                        Some(json!({ "id": id, "name": name }))
                                    }
                                })
                                .collect();
                            if !list.is_empty() {
                                return json!({ "voices": list, "models": [], "styles": [] });
                            }
                        }
                    }
                }
                // Server tanpa /v1/audio/voices (mis. supertonic serve):
                // katalog voice di /v1/styles, model aktif di /v1/health.
                if let Ok(s) = client.get(format!("{base}/v1/styles")).send().await {
                    if s.status().is_success() {
                        if let Ok(j) = s.json::<serde_json::Value>().await {
                            let arr = if j.is_array() {
                                j.as_array().cloned().unwrap_or_default()
                            } else {
                                j.get("styles").and_then(|v| v.as_array()).cloned().unwrap_or_default()
                            };
                            let list: Vec<serde_json::Value> = arr
                                .iter()
                                .filter_map(|v| {
                                    if let Some(s) = v.as_str() {
                                        if s.trim().is_empty() { None } else { Some(json!({ "id": s, "name": s })) }
                                    } else {
                                        let n = v.get("name").or_else(|| v.get("id"))?.as_str()?.trim().to_string();
                                        if n.is_empty() { return None; }
                                        Some(json!({ "id": n, "name": n }))
                                    }
                                })
                                .collect();
                            let mut models = vec![];
                            if let Ok(hp) = client.get(format!("{base}/v1/health")).send().await {
                                if hp.status().is_success() {
                                    if let Ok(hj) = hp.json::<serde_json::Value>().await {
                                        if let Some(m) = hj.get("model").and_then(|m| m.as_str()) {
                                            if !m.trim().is_empty() {
                                                models.push(json!({ "id": m, "name": format!("{m} (dimuat di server)") }));
                                            }
                                        }
                                    }
                                }
                            }
                            if !list.is_empty() {
                                return json!({ "voices": list, "models": models, "styles": [] });
                            }
                        }
                    }
                }
                return json!({ "voices": [], "models": [], "styles": [] });
            }
        }
        return json!({
            "voices": id_name_list(OPENAI_TTS_VOICES),
            "models": id_name_list(OPENAI_TTS_MODELS),
            "styles": OPENAI_TTS_STYLES,
        });
    }
    if p == "elevenlabs" {
        let models = id_name_list(ELEVENLABS_TTS_MODELS);
        if api_key.is_empty() {
            return json!({ "voices": [], "models": models, "styles": [] });
        }
        if let Ok(client) = http_client(15) {
            if let Ok(r) = client
                .get("https://api.elevenlabs.io/v1/voices")
                .header("xi-api-key", api_key)
                .send()
                .await
            {
                if r.status().is_success() {
                    if let Ok(j) = r.json::<serde_json::Value>().await {
                        let voices: Vec<serde_json::Value> = j
                            .get("voices")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default()
                            .iter()
                            .filter_map(|v| {
                                let id = v.get("voice_id")?.as_str()?.trim().to_string();
                                if id.is_empty() {
                                    return None;
                                }
                                let name = v.get("name").and_then(|n| n.as_str()).unwrap_or(&id).to_string();
                                let accent = v
                                    .get("labels")
                                    .and_then(|l| l.get("accent"))
                                    .and_then(|a| a.as_str())
                                    .unwrap_or("");
                                let name = if accent.is_empty() { name } else { format!("{name} — {accent}") };
                                Some(json!({ "id": id, "name": name }))
                            })
                            .collect();
                        return json!({ "voices": voices, "models": models, "styles": [] });
                    }
                } else {
                    let status = r.status().as_u16();
                    return json!({ "voices": [], "models": models, "styles": [], "error": format!("HTTP {status}") });
                }
            }
        }
        return json!({ "voices": [], "models": models, "styles": [] });
    }
    // gradio / custom / browser / tak dikenal — tanpa katalog (UI input bebas).
    json!({ "voices": [], "models": [], "styles": [] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcription_url_join_benar() {
        assert_eq!(transcription_url(""), "https://api.openai.com/v1/audio/transcriptions");
        assert_eq!(
            transcription_url("https://api.groq.com/openai/v1"),
            "https://api.groq.com/openai/v1/audio/transcriptions"
        );
        // trailing slash dibersihkan sebelum ditempel
        assert_eq!(
            transcription_url("https://api.openai.com/v1/"),
            "https://api.openai.com/v1/audio/transcriptions"
        );
        // URL lengkap tempelan user dipakai apa adanya
        assert_eq!(
            transcription_url("https://host.example/v1/audio/transcriptions"),
            "https://host.example/v1/audio/transcriptions"
        );
    }

    #[test]
    fn body_multipart_isi_benar() {
        let wav = vec![0x52u8, 0x49, 0x46, 0x46, 0x00, 0x01];
        let (ct, body) = build_transcription_body("BOUNDRY", "whisper-1", "id", &wav);
        assert!(ct.starts_with("multipart/form-data; boundary=BOUNDRY"));
        let s = String::from_utf8_lossy(&body);
        assert!(s.contains("name=\"file\"; filename=\"audio.wav\""));
        assert!(s.contains("name=\"model\"\r\n\r\nwhisper-1\r\n"));
        assert!(s.contains("name=\"language\"\r\n\r\nid\r\n"));
        assert!(s.ends_with("--BOUNDRY--\r\n"));
    }

    #[test]
    fn payload_openai_bisa_minimalis_tanpa_model_voice() {
        let p = openai_tts_payload("hai", "wav", "tts-1", "alloy", false);
        assert_eq!(p["model"], "tts-1");
        assert_eq!(p["voice"], "alloy");
        assert_eq!(p["input"], "hai");
        assert_eq!(p["response_format"], "wav");
        // Wrapper tanpa model/voice: kedua field DIBUANG, input tetap utuh.
        let q = openai_tts_payload("hai", "wav", "tts-1", "alloy", true);
        assert!(q.get("model").is_none());
        assert!(q.get("voice").is_none());
        assert_eq!(q["input"], "hai");
        assert_eq!(q["response_format"], "wav");
    }

    #[test]
    fn status_media_laporkan_ketersediaan_model() {
        let tmp = std::env::temp_dir().join(format!("lumi_media_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let root = tmp.join("app");
        std::fs::create_dir_all(root.join("data")).unwrap();
        let paths = AppPaths::from_root(&root);
        let cfg_path = paths.data_dir.join("config.json");
        std::fs::write(&cfg_path, r#"{"stt":{"provider":"local","engineModel":"base"}}"#).unwrap();

        // Belum ada model sama sekali → semuanya belum tersedia, path dilaporkan.
        // (supertonic bisa saja tersedia via cache host ~/.cache/supertonic3 —
        // asersi konsisten terhadap disk, bukan terhadap keadaan host.)
        let st = media_status(&paths, &cfg_path);
        assert_eq!(
            st["tts"]["supertonic"]["available"],
            supertonic_dir_usable(&tts_model_dir(&paths))
        );
        assert_eq!(st["stt"]["compiled"], cfg!(feature = "engine-stt"));
        assert_eq!(st["stt"]["available"], false);
        assert!(st["tts"]["supertonic"]["path"].as_str().unwrap().contains("supertonic3"));

        // Model SuperTonic palsu LENGKAP di engines/models → tersedia.
        // (cache host ~/.cache ikut menang bila lengkap — sama-sama "tersedia",
        // jadi files_ok 16 di direktori aktif mana pun.)
        let st_dir = root.join("engines").join("models").join("supertonic3");
        for f in SUPERTONIC_FILES {
            let p = st_dir.join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, b"x").unwrap();
        }
        let st2 = media_status(&paths, &cfg_path);
        assert_eq!(st2["tts"]["supertonic"]["available"], true);
        assert_eq!(st2["tts"]["supertonic"]["files_ok"], SUPERTONIC_FILES.len());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn supertonic_usable_butuh_manifest_lengkap() {
        // Dulu "available" cukup vocoder.onnx — status hijau palsu padahal
        // synth pasti gagal karena 15 file lain hilang.
        let tmp = std::env::temp_dir().join(format!("lumi_media_usable_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let dir = tmp.join("supertonic3");
        let onnx = dir.join("onnx");
        std::fs::create_dir_all(&onnx).unwrap();
        std::fs::write(onnx.join("vocoder.onnx"), b"x").unwrap();
        assert!(!supertonic_dir_usable(&dir));
        for f in SUPERTONIC_FILES {
            let p = dir.join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, b"x").unwrap();
        }
        assert!(supertonic_dir_usable(&dir));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn hapus_model_media_bersihkan_semua_lokasi() {
        let tmp = std::env::temp_dir().join(format!("lumi_media_del_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let eng = tmp.join("engines").join("models");
        let eng_dev = tmp.join("engine").join("models");
        std::fs::create_dir_all(&eng).unwrap();
        std::fs::create_dir_all(&eng_dev).unwrap();
        std::fs::write(eng.join("ggml-tiny.bin"), [0u8; 10]).unwrap();
        std::fs::write(eng.join("ggml-base.bin"), [0u8; 20]).unwrap();
        std::fs::write(eng.join("ggml-base.bin.part"), [0u8; 3]).unwrap();
        std::fs::write(eng.join("bukan-ggml.bin"), [0u8; 5]).unwrap();
        std::fs::write(eng_dev.join("ggml-tiny.bin"), [0u8; 30]).unwrap();

        // Satu varian → file di KEDUA folder pencarian hilang, sisanya utuh.
        let rep = delete_whisper_bins(&[eng.clone(), eng_dev.clone()], "Tiny");
        assert_eq!(rep["freed_bytes"], 40);
        assert!(!eng.join("ggml-tiny.bin").exists());
        assert!(!eng_dev.join("ggml-tiny.bin").exists());
        assert!(eng.join("ggml-base.bin").exists());

        // "all" → semua ggml-*.bin hilang (termasuk sisa .part), file
        // non-ggml tak tersentuh.
        let rep = delete_whisper_bins(&[eng.clone(), eng_dev.clone()], "all");
        assert_eq!(rep["freed_bytes"], 23);
        assert!(!eng.join("ggml-base.bin").exists());
        assert!(!eng.join("ggml-base.bin.part").exists());
        assert!(eng.join("bukan-ggml.bin").exists());

        // SuperTonic → folder dihapus rekursif dan byte dilaporkan; folder
        // lain di base (bukan-ggml.bin) tidak ikut.
        let st_dir = eng.join("supertonic3").join("onnx");
        std::fs::create_dir_all(&st_dir).unwrap();
        std::fs::write(st_dir.join("vocoder.onnx"), [0u8; 7]).unwrap();
        let rep = delete_supertonic_dirs(&[eng.join("supertonic3"), eng_dev.join("supertonic3")]);
        assert_eq!(rep["freed_bytes"], 7);
        assert_eq!(rep["deleted"].as_array().unwrap().len(), 1);
        assert!(!eng.join("supertonic3").exists());
        assert!(eng.join("bukan-ggml.bin").exists());

        // Folder yang tak ada → bukan error, cuma tak masuk laporan.
        let rep = delete_supertonic_dirs(&[tmp.join("tak-ada")]);
        assert_eq!(rep["freed_bytes"], 0);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn body_multipart_auto_tanpa_language() {
        let (_ct, body) = build_transcription_body("B", "whisper-1", "auto", &[]);
        let s = String::from_utf8_lossy(&body);
        assert!(!s.contains("name=\"language\""));
        let (_ct, body) = build_transcription_body("B", "whisper-1", "", &[]);
        assert!(!String::from_utf8_lossy(&body).contains("name=\"language\""));
    }

    #[test]
    fn parse_respons_transkripsi() {
        assert_eq!(parse_transcription_response(r#"{"text":" halo dunia "}"#).unwrap(), "halo dunia");
        assert_eq!(parse_transcription_response(r#"{"text":""}"#).unwrap(), "");
        let e = parse_transcription_response("bukan json").unwrap_err();
        assert!(e.contains("bukan JSON"), "{e}");
        let e = parse_transcription_response(r#"{"beda":1}"#).unwrap_err();
        assert!(e.contains("tanpa \"text\""), "{e}");
    }

    #[test]
    fn config_openai_baca_dan_default() {
        let dir = std::env::temp_dir().join(format!("l2dmedtest-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("config.json");
        std::fs::write(
            &f,
            r#"{"stt":{"provider":"openai","endpoint":"https://api.groq.com/openai/v1","apiKey":" sk-test123 ","apiModel":"whisper-large-v3-turbo"}}"#,
        )
        .unwrap();
        let (endpoint, key, model, _lang) = stt_openai_config(&stt_section(&f));
        assert_eq!(endpoint, "https://api.groq.com/openai/v1");
        assert_eq!(key, "sk-test123"); // trim
        assert_eq!(model, "whisper-large-v3-turbo");
        // file tanpa apiModel → fallback whisper-1; language hilang → auto
        std::fs::write(&f, r#"{"stt":{"provider":"openai","apiKey":"sk-x"}}"#).unwrap();
        let (endpoint, key, model, lang) = stt_openai_config(&stt_section(&f));
        assert_eq!(endpoint, "");
        assert_eq!(key, "sk-x");
        assert_eq!(model, "whisper-1");
        assert_eq!(lang, "auto");
        // file hilang sama sekali → default utuh (default_config: language
        // "indonesian" → "id")
        let (_e, key, model, lang) = stt_openai_config(&stt_section(&dir.join("tak-ada.json")));
        assert_eq!(key, "");
        assert_eq!(model, "whisper-1");
        assert_eq!(lang, "id");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn openai_base_buang_akhiran_path() {
        assert_eq!(openai_base("http://127.0.0.1:8880"), "http://127.0.0.1:8880");
        assert_eq!(openai_base("http://127.0.0.1:8880/"), "http://127.0.0.1:8880");
        assert_eq!(openai_base("http://127.0.0.1:8880/v1"), "http://127.0.0.1:8880");
        assert_eq!(
            openai_base("http://127.0.0.1:8880/v1/audio/speech"),
            "http://127.0.0.1:8880"
        );
        assert_eq!(openai_base("https://api.openai.com/v1"), "https://api.openai.com");
    }

    #[test]
    fn gemini_prompt_tanpa_dan_dengan_gaya() {
        assert_eq!(gemini_prompt("halo", ""), "halo");
        assert_eq!(gemini_prompt("halo", "  "), "halo");
        let p = gemini_prompt("halo dunia", "Bicara ceria:");
        assert!(p.contains("Direction for the performance: Bicara ceria"));
        assert!(p.contains("halo dunia"));
        assert!(p.contains("speak ONLY this text verbatim"));
    }

    #[test]
    fn pcm_to_wav_header_benar() {
        let pcm = vec![0x01u8, 0x02, 0x03, 0x04];
        let wav = pcm_to_wav(&pcm, 24000);
        assert_eq!(wav.len(), 48);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(&wav[44..], &[0x01, 0x02, 0x03, 0x04]);
        let rate = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]);
        assert_eq!(rate, 24000);
    }

    #[test]
    fn parse_gemini_interactions_dan_generate_content() {
        // Interactions API: output_audio {data, mimeType}
        let j: serde_json::Value = serde_json::from_str(
            r#"{"output_audio":{"data":"AQI=","mimeType":"audio/L16;codec=pcm;rate=24000"}}"#,
        )
        .unwrap();
        let (pcm, rate) = parse_gemini_audio(&j).unwrap();
        assert_eq!(pcm, vec![0x01, 0x02]);
        assert_eq!(rate, 24000);
        // Fallback generateContent: candidates inlineData
        let j: serde_json::Value = serde_json::from_str(
            r#"{"candidates":[{"content":{"parts":[{"inlineData":{"data":"AQI=","mimeType":"audio/L16;rate=16000"}}]}}]}"#,
        )
        .unwrap();
        let (pcm, rate) = parse_gemini_audio(&j).unwrap();
        assert_eq!(pcm, vec![0x01, 0x02]);
        assert_eq!(rate, 16000);
        // Tanpa audio → error jelas
        let j: serde_json::Value = serde_json::from_str(r#"{"error":{"message":"boom"}}"#).unwrap();
        let e = parse_gemini_audio(&j).unwrap_err();
        assert!(e.contains("tanpa audio") && e.contains("boom"), "{e}");
    }

    #[test]
    fn tts_config_merge_dan_mask() {
        let stored: serde_json::Value = serde_json::from_str(
            r#"{"provider":"gemini","apiKey":"sk-asli123","voice":"Kore","model":"m1","endpoint":"","style":"","format":"","lang":""}"#,
        )
        .unwrap();
        // Draft kosong → pakai tersimpan
        let c = tts_config_from_value(&stored, &serde_json::Value::Null);
        assert_eq!(c.provider, "gemini");
        assert_eq!(c.api_key, "sk-asli123");
        assert_eq!(c.format, "mp3"); // default
        assert_eq!(c.lang, "id"); // default
        // Draft termask → tetap tersimpan
        let draft: serde_json::Value = serde_json::from_str(r#"{"apiKey":"sk-a••••••••i123","voice":"Zephyr"}"#).unwrap();
        let c = tts_config_from_value(&stored, &draft);
        assert_eq!(c.api_key, "sk-asli123");
        assert_eq!(c.voice, "Zephyr");
        // Draft kunci baru → menang
        let draft: serde_json::Value = serde_json::from_str(r#"{"apiKey":"sk-baru"}"#).unwrap();
        let c = tts_config_from_value(&stored, &draft);
        assert_eq!(c.api_key, "sk-baru");
    }

    #[test]
    fn kunci_tts_tidak_ikut_berpindah_layanan() {
        use serde_json::json;
        let stored = json!({"provider":"openai","endpoint":"https://a.invalid/v1","apiKey":"contoh","voice":"A"});
        for draft in [
            json!({"provider":"gemini"}),
            json!({"endpoint":""}),
            json!({"endpoint":"https://b.invalid/v1","apiKey":"con•••oh"}),
            json!({"endpoint":"https://a.invalid/lain"}),
        ] {
            assert!(tts_config_from_value(&stored, &draft).api_key.is_empty());
        }
        let draft = json!({"endpoint":"https://a.invalid/v1/","rate":1.2});
        assert_eq!(tts_config_from_value(&stored, &draft).api_key, "contoh");
        let draft = json!({"provider":"elevenlabs","apiKey":"baru"});
        let cfg = tts_config_from_value(&stored, &draft);
        assert!(cfg.endpoint.is_empty() && cfg.voice.is_empty());
        assert_eq!(cfg.api_key, "baru");
        assert!(tts_config_from_value(&stored, &json!({"voice":""})).voice.is_empty());
    }

    #[test]
    fn cache_audio_dibatasi_byte() {
        let mut cache = AudioCache::new();
        let audio = (vec![0; 6], "audio/wav".into());
        cache_audio(&mut cache, "a".into(), &audio, 10);
        cache_audio(&mut cache, "b".into(), &audio, 10);
        cache_audio(&mut cache, "besar".into(), &(vec![0; 11], String::new()), 10);
        assert_eq!(cache.len(), 1);
        assert!(cache.contains_key("b"));
    }

    #[test]
    fn tts_cache_key_deterministik_dan_beda_teks() {
        let cfg = TtsConfig { provider: "gemini".into(), api_key: "k".into(), ..Default::default() };
        assert_eq!(tts_cache_key(&cfg, "halo"), tts_cache_key(&cfg, "halo"));
        assert_ne!(tts_cache_key(&cfg, "halo"), tts_cache_key(&cfg, "halo dunia"));
        let mut cfg2 = cfg.clone();
        cfg2.voice = "Zephyr".into();
        assert_ne!(tts_cache_key(&cfg, "halo"), tts_cache_key(&cfg2, "halo"));
    }

    #[test]
    fn tts_config_pitch_rate_nasal_diparse_dan_diclamp() {
        // Default netral: tanpa efek.
        let d = tts_config_from_value(&serde_json::Value::Null, &serde_json::Value::Null);
        assert_eq!(d.pitch, 1.0);
        assert_eq!(d.rate, 1.0);
        assert_eq!(d.nasal, 0.0);
        // Draft UI menang atas stored; di-clamp ke rentang aman DSP.
        let stored = serde_json::json!({ "pitch": 1.15 });
        let draft = serde_json::json!({ "pitch": 9.0, "rate": 0.1, "nasal": 0.5 });
        let c = tts_config_from_value(&stored, &draft);
        assert_eq!(c.pitch, 2.0);
        assert_eq!(c.rate, 0.5);
        assert_eq!(c.nasal, 0.5);
        // Draft tak berisi pitch → pakai stored (1.15), bukan default.
        let c2 = tts_config_from_value(&stored, &serde_json::json!({ "nasal": 1 }));
        assert!((c2.pitch - 1.15).abs() < 1e-6);
        assert_eq!(c2.nasal, 1.0);
        // Cache key peka pitch: nilai DSP beda = audio beda, tak boleh nyangkut.
        let mut hi = c2.clone();
        hi.pitch = 1.3;
        assert_ne!(tts_cache_key(&c2, "hai"), tts_cache_key(&hi, "hai"));
    }

    #[tokio::test]
    async fn tts_katalog_statis_tanpa_jaringan() {
        // Gemini tanpa key → statis (tanpa fetch live)
        let cat = tts_catalog("gemini", "", "").await;
        assert_eq!(cat["voices"].as_array().unwrap().len(), GEMINI_TTS_VOICES.len());
        assert!(!cat["models"].as_array().unwrap().is_empty());
        assert_eq!(cat["styles"].as_array().unwrap().len(), GEMINI_TTS_STYLES.len());
        // OpenAI resmi → statis
        let cat = tts_catalog("openai", "", "").await;
        assert_eq!(cat["voices"].as_array().unwrap().len(), OPENAI_TTS_VOICES.len());
        assert_eq!(cat["models"].as_array().unwrap().len(), OPENAI_TTS_MODELS.len());
        // ElevenLabs tanpa key → voices kosong, model default ada
        let cat = tts_catalog("elevenlabs", "", "").await;
        assert!(cat["voices"].as_array().unwrap().is_empty());
        assert_eq!(cat["models"].as_array().unwrap().len(), ELEVENLABS_TTS_MODELS.len());
        // gradio/custom → kosong (UI input bebas)
        for p in ["gradio", "custom", "browser", "aneh"] {
            let cat = tts_catalog(p, "", "").await;
            assert!(cat["voices"].as_array().unwrap().is_empty(), "{p}");
            assert!(cat["models"].as_array().unwrap().is_empty(), "{p}");
        }
    }
}
