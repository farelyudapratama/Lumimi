//! Laya multilingual, Apache-2.0. Ekspor ONNX pihak ketiga dipin per berkas.
use super::{download_one, ensure_ort_runtime, file_size, http_client, AppPaths};
use crate::ort_runtime::verified;
use live2d_engine::laya::Laya;
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, sync::Mutex, time::{Duration, Instant}};

const BASE: &str = "https://huggingface.co/onnx-community/laya-multilingual-ONNX/resolve/46b77bbf5642fec5f14e540570228a8cbe8ab81f";
const FILES: [(&str, u64, &str); 3] = [
    (
        "tokenizer.json",
        34363188,
        "609d8f4c067cd3950f88594c5a802616cea245823836ef5848ee4fc40aab5b6f",
    ),
    (
        "model_fp16.onnx_data",
        643817472,
        "3c9eb52f5f795f76d7a681197228131fac7e92c3e5a4c90b68ec4065699ee4cf",
    ),
    (
        "model_fp16.onnx",
        3572287,
        "81f641e21289ddb2cd8ac774c1cddebfdb0fa7e4b183e49ad476d2faee46d98a",
    ),
];
const IDLE: Duration = Duration::from_secs(60);
struct Session<T> {
    root: PathBuf,
    config: PathBuf,
    // Melepas pengirim ikut menghentikan pewaktu sesi ini saat OFF.
    _stop: tokio::sync::oneshot::Sender<()>,
    model: T,
    last_use: Instant,
}
static ENGINE: Mutex<Option<Session<Laya>>> = Mutex::new(None);
static LOAD: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
// Tes yang memegang LOAD harus bergiliran dengan penghapusan yang memakai try_lock.
#[cfg(test)]
pub(crate) static TEST_SESSION: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Dijalankan di thread blocking setelah pengaturan berhasil disimpan.
/// Tunggu pemilik inferensi terakhir, tanpa membongkar runtime bersama TTS.
pub(crate) fn release(path: &Path) {
    let mut engine = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
    if engine.as_ref().is_some_and(|session| session.config == path) {
        *engine = None;
    }
}

fn expire<T>(slot: &mut Option<Session<T>>, now: Instant) -> Option<Duration> {
    let age = now.saturating_duration_since(slot.as_ref()?.last_use);
    if age >= IDLE {
        *slot = None;
        None
    } else {
        Some(IDLE - age)
    }
}

// Satu tugas per pemuatan. LOAD juga dipegang selama inferensi yang
// pemanggilnya sudah timeout. Pelepasan sesi ONNX bisa memblokir thread.
async fn release_idle(mut stop: tokio::sync::oneshot::Receiver<()>) {
    let mut delay = IDLE;
    loop {
        tokio::select! {
            _ = &mut stop => return,
            _ = tokio::time::sleep(delay) => {}
        }
        let loading = LOAD.lock().await;
        let next = tokio::task::spawn_blocking(move || {
            let _loading = loading;
            let mut engine = ENGINE.lock().ok()?;
            expire(&mut engine, Instant::now())
        }).await;
        match next {
            Ok(Some(remaining)) => delay = remaining,
            _ => return,
        }
    }
}

pub(super) fn dir(paths: &AppPaths) -> PathBuf {
    paths.root.join("engines/models/laya-multilingual")
}
pub(super) fn available(paths: &AppPaths) -> bool {
    FILES
        .iter()
        .all(|(name, size, _)| file_size(&dir(paths).join(name)) == Some(*size))
}
pub(super) async fn install(paths: &AppPaths) -> Result<(), String> {
    let _guard = LOAD.lock().await;
    let client = http_client(1200)?;
    let root = dir(paths);
    for (name, size, sha) in FILES {
        let path = root.join(name);
        if path.exists() {
            let existing = path.clone();
            if tokio::task::spawn_blocking(move || verified(&existing, size, sha))
                .await
                .map_err(|e| e.to_string())?
            {
                continue;
            }
            tokio::fs::remove_file(&path)
                .await
                .map_err(|e| e.to_string())?;
        }
        let prefix = if name == "tokenizer.json" {
            ""
        } else {
            "onnx/"
        };
        download_one(
            &client,
            &format!("{BASE}/{prefix}{name}"),
            &path,
            "laya",
            name,
        )
        .await?;
        let check = path.clone();
        if !tokio::task::spawn_blocking(move || verified(&check, size, sha))
            .await
            .map_err(|e| e.to_string())?
        {
            let _ = tokio::fs::remove_file(path).await;
            return Err(format!("Checksum Laya salah: {name}"));
        }
    }
    ensure_ort_runtime(paths).await?;
    Ok(())
}
pub(super) fn remove(paths: &AppPaths) -> Result<Value, String> {
    let _guard = LOAD.try_lock().map_err(|_| "Laya sedang dipakai")?;
    // LOAD sudah eksklusif. Bila OFF sedang melepas sesi, tunggu sampai selesai.
    *ENGINE.lock().map_err(|_| "Sesi Laya rusak")? = None;
    let mut deleted = Vec::new();
    let mut freed = 0;
    for (name, _, _) in FILES {
        for file in [name.to_owned(), format!("{name}.part")] {
            let path = dir(paths).join(file);
            if let Some(bytes) = file_size(&path) {
                std::fs::remove_file(&path).map_err(|e| e.to_string())?;
                deleted.push(json!({"path":path,"bytes":bytes}));
                freed += bytes;
            }
        }
    }
    Ok(json!({"deleted":deleted,"freed_bytes":freed}))
}

pub(crate) async fn warm(path: &Path) -> Result<(), String> {
    decide(
        path, None,
        &json!("ping"),
        &json!({"ready":{"type":"noul","instructions":"Sinyal uji koneksi."}}),
    )
    .await
    .map(|_| ())
}

pub(crate) async fn decide(path: &Path, connection: Option<&str>, state: &Value, questions: &Value) -> Result<Value, String> {
    let paths = AppPaths::detect().map_err(|e| e.to_string())?;
    let _guard = LOAD.lock().await;
    let config = path.to_owned();
    let connection = connection.map(str::to_owned);
    let root = dir(&paths);
    let state = state.clone();
    let questions = questions.clone();
    tokio::task::spawn_blocking(move || {
        // Pemanggil dapat timeout ketika graf sedang dimuat. Pertahankan
        // serialisasi sampai inferensi benar-benar keluar dari thread.
        let _loading = _guard;
        let mut guard = ENGINE.lock().map_err(|_| "Laya")?;
        // Antrean lama dan probe koneksi harus tunduk pada sakelar terbaru.
        let allowed = || crate::decisions::laya_allowed(&crate::config::load(&config), connection.as_deref());
        if !allowed() {
            return Err("Laya nonaktif".into());
        }
        if !available(&paths) {
            return Err("Unduh model Laya terlebih dahulu".into());
        }
        if !guard.as_ref().is_some_and(|v| v.root == root && v.config == config) {
            // Verifikasi juga runtime di thread blocking. Unduhan hanya dari panel
            // instalasi; timeout pemanggil tidak membatalkan pemuatan pertama.
            let artifact = crate::ort_runtime::artifact().ok_or("ONNX Runtime tidak didukung")?;
            let runtime = std::iter::once(super::tts_runtime_dir(&paths))
                .chain(super::bundled_runtime_dir(&paths))
                .find(|dir| crate::ort_runtime::files_verified(&artifact, dir))
                .ok_or("Instal ulang Laya untuk memulihkan ONNX Runtime")?
                .join(&artifact.files[0].name);
            if !FILES
                .iter()
                .all(|(file, size, sha)| verified(&root.join(file), *size, sha))
            {
                return Err("Berkas Laya rusak, unduh ulang model".into());
            }
            live2d_engine::tts::init_runtime(&runtime)?;
            let model = Laya::load(&root)?;
            if !allowed() {
                return Err("Laya nonaktif".into());
            }
            let (tx, rx) = tokio::sync::oneshot::channel();
            *guard = Some(Session { root, config: config.clone(), _stop: tx, model, last_use: Instant::now() });
            tokio::spawn(release_idle(rx));
        }
        let session = guard.as_mut().ok_or("Laya belum siap")?;
        let result = session.model.decide(&state, &questions);
        session.last_use = Instant::now();
        if !allowed() {
            return Err("Laya nonaktif".into());
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn sesi_aktif_dipertahankan_lalu_dilepas() {
    let start = Instant::now();
    let mut slot = Some(Session { root: PathBuf::new(), config: PathBuf::new(),
        _stop: tokio::sync::oneshot::channel().0, model: (), last_use: start });
    slot.as_mut().unwrap().last_use = start + Duration::from_secs(35);
    assert_eq!(expire(&mut slot, start + IDLE), Some(Duration::from_secs(35)));
    assert!(slot.is_some());
    assert_eq!(expire(&mut slot, start + IDLE + Duration::from_secs(35)), None);
    assert!(slot.is_none());
}

#[test]
fn hapus_hanya_berkas_model() {
    let _test = TEST_SESSION.blocking_lock();
    let root = tempfile::tempdir().unwrap();
    let paths = AppPaths::from_root(root.path());
    std::fs::create_dir_all(dir(&paths)).unwrap();
    std::fs::write(dir(&paths).join("tokenizer.json.part"), b"123").unwrap();
    let other = dir(&paths).join("catatan.txt");
    std::fs::write(&other, b"tetap").unwrap();
    assert!(!available(&paths));
    assert_eq!(remove(&paths).unwrap()["freed_bytes"], 3);
    assert!(other.is_file());
}

#[tokio::test]
async fn laya_antrean_sebelum_off_tidak_boleh_memuat_model() {
    let _test = TEST_SESSION.lock().await;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("profil.json");
    std::fs::write(&path, r#"{"decisions":{"mode":"laya"}}"#).unwrap();
    let loading = LOAD.lock().await;
    let pending = warm(&path);
    tokio::pin!(pending);
    tokio::select! {
        biased;
        _ = &mut pending => panic!("Pemuatan seharusnya masih menunggu"),
        _ = tokio::task::yield_now() => {}
    }
    crate::config::save_companion(&path, &json!({"ai":"agenda"})).unwrap();
    drop(loading);
    assert_eq!(pending.await.unwrap_err(), "Laya nonaktif");
}

#[tokio::test]
#[ignore = "Jalankan sendiri dari root dengan model Laya dan runtime lokal terverifikasi"]
async fn laya_off_lepas_model_asli() {
    let _test = TEST_SESSION.lock().await;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("profil.json");
    let local = json!({"id":"lokal","provider":"systemone","baseUrl":"local://laya","enabled":true});
    let toggle = |enabled| {
        let request = json!({"action":"update","id":"lokal","connection":{"enabled":enabled}});
        assert_eq!(crate::config::handle_config_post(&path, &request).0, 200);
    };
    let save = |mode| json!({"kind":"save","mode":mode});
    crate::config::save_connections(&path, vec![local.clone()], json!("lokal")).unwrap();
    crate::decisions::command(&path, &save("laya")).await.unwrap();
    warm(&path).await.unwrap();
    warm(&path).await.unwrap();
    assert!(ENGINE.lock().unwrap().is_some());
    eprintln!("Laya aktif setelah dua keputusan");
    tokio::time::sleep(Duration::from_millis(500)).await;
    let started = Instant::now();
    toggle(false);
    assert!(ENGINE.lock().unwrap().is_none());
    eprintln!("Koneksi OFF, sesi kosong dalam {:?}", started.elapsed());
    assert!(warm(&path).await.is_err());
    assert!(crate::llm::systemone_probe(&path, &local).await.is_err());
    assert!(ENGINE.lock().unwrap().is_none());
    tokio::time::sleep(Duration::from_millis(500)).await;
    toggle(true);
    warm(&path).await.unwrap();
    assert!(ENGINE.lock().unwrap().is_some());
    let started = Instant::now();
    crate::decisions::command(&path, &save("rules")).await.unwrap();
    assert!(ENGINE.lock().unwrap().is_none());
    eprintln!("Aturan saja, sesi kosong dalam {:?}", started.elapsed());
    assert!(warm(&path).await.is_err());
    assert!(available(&AppPaths::detect().unwrap()));
    tokio::time::sleep(Duration::from_millis(500)).await;
}
