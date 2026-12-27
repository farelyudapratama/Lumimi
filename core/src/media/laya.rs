//! Laya multilingual, Apache-2.0. Ekspor ONNX pihak ketiga dipin per berkas.
use super::{download_one, ensure_ort_runtime, file_size, http_client, AppPaths};
use crate::ort_runtime::verified;
use live2d_engine::laya::Laya;
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};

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
static ENGINE: Mutex<Option<(PathBuf, Laya)>> = Mutex::new(None);
static LOAD: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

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
    *ENGINE.try_lock().map_err(|_| "Laya sedang dipakai")? = None;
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

pub(crate) async fn warm() -> Result<(), String> {
    decide(
        &json!("ping"),
        &json!({"ready":{"type":"noul","instructions":"Sinyal uji koneksi."}}),
    )
    .await
    .map(|_| ())
}

pub(crate) async fn decide(state: &Value, questions: &Value) -> Result<Value, String> {
    let paths = AppPaths::detect().map_err(|e| e.to_string())?;
    let _guard = LOAD.lock().await;
    if !available(&paths) {
        return Err("Unduh model Laya terlebih dahulu".into());
    }
    let root = dir(&paths);
    let state = state.clone();
    let questions = questions.clone();
    tokio::task::spawn_blocking(move || {
        // Pemanggil dapat timeout ketika graf sedang dimuat. Pertahankan
        // serialisasi sampai inferensi benar-benar keluar dari thread.
        let _loading = _guard;
        let mut guard = ENGINE.lock().map_err(|_| "Laya")?;
        if guard.as_ref().map(|v| &v.0) != Some(&root) {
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
            *guard = Some((root, model));
        }
        guard
            .as_mut()
            .ok_or("Laya belum siap")?
            .1
            .decide(&state, &questions)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn hapus_hanya_berkas_model() {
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
