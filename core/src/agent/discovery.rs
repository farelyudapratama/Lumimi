//! Cari nama berkas tanpa memindai isi. Hasil sementara dibatasi ke berkas
//! spesifik, tidak memberi akses ke seluruh direktori induk.
use super::{sessions, tools};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::Instant,
};

type Index = BTreeMap<PathBuf, (PathBuf, Instant)>;
static INDEX: OnceLock<Mutex<Index>> = OnceLock::new();

pub fn reset() {
    if let Some(index) = INDEX.get() {
        if let Ok(mut locked) = index.lock() {
            locked.clear();
        }
    }
}

pub fn selected(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Cari berkas terlebih dahulu dengan find_files".into());
    }
    let index = INDEX
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| "Indeks berkas terkunci")?;
    let (base, when) = index
        .get(path)
        .ok_or("Target belum ditemukan. Gunakan find_files")?;
    // Undo boleh memulihkan entri yang sudah dihapus. Jangan perluas
    // hak baca jika nama itu sekarang menjadi direktori atau tautan.
    let valid = match path.symlink_metadata() {
        Ok(meta) => meta.is_file() && meta.len() <= 4 * 1024 * 1024,
        Err(err) => err.kind() == std::io::ErrorKind::NotFound,
    };
    if !valid || when.elapsed().as_secs() > 1800 || tools::scoped_path(base, &path.to_string_lossy())? != path
    {
        return Err("Target berubah atau hasil pencarian kedaluwarsa. Cari kembali".into());
    }
    Ok(path.to_path_buf())
}

pub fn source(dir: &Path) -> bool {
    dir.join("agent-shell/tauri.conf.json").is_file()
        && dir.join("core/src/agent/assistant.rs").is_file()
}

fn roots(root: &Path, work_dir: &Path) -> BTreeSet<PathBuf> {
    let mut paths = BTreeSet::new();
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    if let Some(home) = home {
        paths.insert(PathBuf::from(home).join("Documents"));
    }
    if let Some(src) = root.ancestors().find(|p| source(p)) {
        paths.insert(src.to_owned());
    }
    if work_dir.is_absolute() {
        paths.insert(work_dir.to_owned());
    }
    for item in sessions::list(&root.join("data"))["sessions"]
        .as_array()
        .into_iter()
        .flatten()
        .take(20)
    {
        if let Some(folder) = item["workDir"].as_str().filter(|s| !s.is_empty()) {
            paths.insert(PathBuf::from(folder));
        }
    }
    paths
}

fn supported(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "csv"
            | "tsv"
            | "json"
            | "toml"
            | "rs"
            | "js"
            | "ts"
            | "tsx"
            | "jsx"
            | "py"
            | "html"
            | "css"
            | "xml"
            | "yml"
            | "yaml"
            | "ini"
            | "sql"
            | "go"
            | "java"
            | "cpp"
            | "c"
            | "h"
    )
}

fn scan(roots: BTreeSet<PathBuf>, raw: &str) -> Result<Value, String> {
    let query = raw.trim().to_lowercase();
    if query.chars().count() < 2 || query.len() > 160 || query.contains(['/', '\\']) {
        return Err("Masukkan minimal dua karakter nama berkas, tanpa path".into());
    }
    let mut files = BTreeMap::new();
    let start = Instant::now();
    let mut truncated = false;
    let mut scanned = 0;
    let mut found_source = false;
    let mut skipped = 0;
    'roots: for candidate in roots {
        if !candidate.is_absolute()
            || candidate.parent().is_none()
            || tools::is_sensitive(&candidate)
            || candidate.to_string_lossy().starts_with(r"\\")
            || !candidate.is_dir()
        {
            continue;
        }
        let Ok(base) = tools::scoped_path(&candidate, ".") else {
            continue;
        };
        let lumimi = source(&base);
        found_source |= lumimi;
        let mut todo = vec![(base.clone(), 0)];
        while let Some((dir, depth)) = todo.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else {
                skipped += 1;
                continue;
            };
            for entry in entries.flatten() {
                scanned += 1;
                if scanned > 12000 || files.len() >= 32 || start.elapsed().as_secs() >= 5 {
                    truncated = true;
                    break 'roots;
                }
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if name.starts_with('.')
                    || tools::is_sensitive(&path)
                    || matches!(
                        name.as_str(),
                        "data"
                            | "node_modules"
                            | "target"
                            | "dist"
                            | "out"
                            | "build"
                            | "vendor"
                            | "engines"
                            | "appdata"
                            | "coverage"
                    )
                {
                    continue;
                }
                let Ok(meta) = path.symlink_metadata() else {
                    continue;
                };
                if meta.is_symlink() {
                    continue;
                }
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if meta.file_attributes() & (0x400 | 0x4 | 0x2 | 0x1000) != 0 {
                        continue;
                    }
                }
                if meta.is_dir() && depth < 8 {
                    todo.push((path, depth + 1));
                } else if meta.is_file()
                    && name.contains(&query)
                    && meta.len() <= 4 * 1024 * 1024
                    && supported(&path)
                    && tools::scoped_path(&base, &path.to_string_lossy())
                        .ok()
                        .as_ref()
                        == Some(&path)
                {
                    files.insert(
                        path.clone(),
                        (
                            base.clone(),
                            json!({"path":path,"bytes":meta.len(),"source":lumimi}),
                        ),
                    );
                }
            }
        }
    }
    let mut index = INDEX
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| "Indeks berkas terkunci")?;
    index.retain(|_, (_, stamp)| stamp.elapsed().as_secs() <= 1800);
    if index.len() + files.len() > 256 {
        index.clear();
    }
    let results: Vec<_> = files
        .into_iter()
        .map(|(path, (base, row))| {
            index.insert(path, (base, Instant::now()));
            row
        })
        .collect();
    Ok(json!({"files":results,"sourceFound":found_source,"truncated":truncated,"skipped":skipped}))
}

pub async fn find(root: &Path, wd: &Path, query: &str) -> Result<Value, String> {
    let root = root.to_owned();
    let wd = wd.to_owned();
    let query = query.to_owned();
    tokio::task::spawn_blocking(move || scan(roots(&root, &wd), &query))
        .await
        .map_err(|_| "Pencarian terhenti")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nama_tidak_membuka_folder_atau_rahasia() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        std::fs::create_dir(root.join(".ssh")).unwrap();
        for name in [
            "laporan.md",
            "laporan-password.txt",
            ".ssh/laporan.txt",
            "lain.txt",
        ] {
            std::fs::write(root.join(name), "dokumen").unwrap();
        }
        let rows = scan([root.to_owned()].into_iter().collect(), "LAPORAN").unwrap();
        assert_eq!(rows["files"].as_array().unwrap().len(), 1);
        let path = rows["files"][0]["path"].as_str().unwrap();
        assert_eq!(selected(Path::new(path)).unwrap(), root.join("laporan.md"));
        assert!(selected(&root.join("lain.txt")).is_err());
        assert!(selected(root).is_err());
        std::fs::remove_file(path).unwrap();
        assert!(selected(Path::new(path)).is_ok());
        std::fs::create_dir(path).unwrap();
        assert!(selected(Path::new(path)).is_err());
        assert!(tools::list_dir(Path::new(""), path).is_err());
        assert!(scan(BTreeSet::new(), "../").is_err());
    }
}
