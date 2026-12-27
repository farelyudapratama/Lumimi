//! Manifest bersama setup script, lazy download dan packaging. Hanya entri
//! native yang sudah dipin dari paket NuGet resmi ONNX Runtime 1.22.0.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs::File, io::{Read, Write}, path::Path};

#[derive(Debug, Deserialize)]
pub struct Artifact {
    pub description: String,
    pub url: String,
    pub sha256: String,
    pub size: u64,
    pub files: Vec<NativeFile>,
    pub notices: Vec<NativeFile>,
}
#[derive(Debug, Deserialize)]
pub struct NativeFile {
    pub entry: String,
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

pub fn artifact() -> Option<Artifact> {
    let mut all: HashMap<String, Artifact> =
        serde_json::from_str(include_str!("../../scripts/ort-runtime.json")).expect("manifest ORT");
    all.remove(&format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH))
}

pub(crate) fn verified(path: &Path, size: u64, sha: &str) -> bool {
    let Ok(mut f) = File::open(path) else { return false };
    if f.metadata().map(|m| m.len() != size || !m.is_file()).unwrap_or(true) { return false; }
    let mut h = Sha256::new();
    if std::io::copy(&mut f, &mut h).is_err() { return false; }
    format!("{:x}", h.finalize()) == sha
}
pub fn files_present(a: &Artifact, dir: &Path) -> bool {
    a.files.iter().all(|f| std::fs::metadata(dir.join(&f.name)).map(|m| m.is_file() && m.len() == f.size).unwrap_or(false))
}
pub fn files_verified(a: &Artifact, dir: &Path) -> bool {
    a.files.iter().all(|f| verified(&dir.join(&f.name), f.size, &f.sha256))
}

pub fn extract(a: &Artifact, pkg: &Path, dir: &Path) -> Result<(), String> {
    if !verified(pkg, a.size, &a.sha256) { return Err("checksum/ukuran paket ONNX Runtime salah".into()); }
    let mut archive = zip::ZipArchive::new(File::open(pkg).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut files = Vec::new();
    for f in a.files.iter().chain(a.notices.iter()) {
        let mut z = archive.by_name(&f.entry).map_err(|e| e.to_string())?;
        if z.size() != f.size || !z.is_file() { return Err(format!("entri runtime tidak valid: {}", f.entry)); }
        // Tempfile unik, ekstraksi terbatas; semua file diverifikasi sebelum
        // satu pun dipublikasikan. Proses lain hanya melihat konten resmi.
        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        std::io::copy(&mut z.by_ref().take(f.size + 1), &mut tmp).map_err(|e| e.to_string())?;
        tmp.flush().map_err(|e| e.to_string())?;
        if !verified(tmp.path(), f.size, &f.sha256) { return Err(format!("checksum runtime salah: {}", f.name)); }
        files.push((tmp, dir.join(&f.name)));
    }
    // Library utama dipublikasikan terakhir.
    for (temp, dest) in files.into_iter().rev() {
        temp.persist(dest).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "paket resmi NuGet tersedia lokal"]
    fn ekstrak_paket_asli() {
        let pkg = std::env::var_os("LUMIMI_TEST_ORT_PACKAGE").unwrap();
        let a = artifact().unwrap();
        let dir = tempfile::tempdir().unwrap();
        extract(&a, Path::new(&pkg), dir.path()).unwrap();
        assert!(files_verified(&a, dir.path()));
        let f = dir.path().join(&a.files[0].name);
        let mut file = std::fs::OpenOptions::new().write(true).open(f).unwrap();
        file.write_all(b"bad content").unwrap();
        assert!(files_present(&a, dir.path()));
        assert!(!files_verified(&a, dir.path()));
        extract(&a, Path::new(&pkg), dir.path()).unwrap();
        assert!(files_verified(&a, dir.path()));
    }
    #[test]
    fn manifest_dan_korup() {
        let all: HashMap<String, Artifact> = serde_json::from_str(include_str!("../../scripts/ort-runtime.json")).unwrap();
        assert_eq!(all.len(), 3);
        let dir = tempfile::tempdir().unwrap();
        for a in all.values() {
            assert!(a.url.starts_with("https://api.nuget.org/"));
            assert_eq!(a.sha256.len(), 64);
            assert_eq!(a.files.len(), 2);
            assert!(!files_present(a, dir.path()));
            let bad = dir.path().join("bad.zip");
            std::fs::write(&bad, b"corrupt").unwrap();
            assert!(extract(a, &bad, dir.path()).is_err());
            assert!(!files_verified(a, dir.path()));
        }
    }
}
