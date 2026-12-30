//! Pembatasan tulis untuk data internal. Hanya kode peringatan statis yang
//! boleh masuk log, tanpa URL, argumen alat, percakapan atau isi konfigurasi.
use std::{fs, io::{self, Write}, path::{Path, PathBuf}, sync::{Mutex, OnceLock}, time::Instant};

pub fn configure_db(db: &rusqlite::Connection) -> rusqlite::Result<()> {
    // Pertahankan mode jurnal yang sudah dipakai. Batas ukuran berlaku setelah
    // reset jurnal, sehingga pembaca lama tetap perlu melepaskan transaksinya.
    db.execute_batch("PRAGMA cache_size=-2048; PRAGMA temp_store=MEMORY;
        PRAGMA journal_size_limit=4194304; PRAGMA wal_autocheckpoint=512;")
}

static DIR: OnceLock<PathBuf> = OnceLock::new();
pub fn init(data: &Path) { let _ = DIR.set(data.join("logs")); }

pub fn warn(code: &'static str) {
    let Some(dir) = DIR.get() else { return };
    static LAST: Mutex<Vec<(&str, Instant)>> = Mutex::new(Vec::new());
    let Ok(mut last) = LAST.lock() else { return };
    last.retain(|(_, at)| at.elapsed().as_secs() < 60);
    if last.iter().any(|(key, _)| *key == code) { return; }
    last.push((code, Instant::now()));
    let line = format!("{} WARN {code}\n", chrono::Utc::now().to_rfc3339());
    let _ = append(dir, line.as_bytes(), 10_000_000);
}

fn append(dir: &Path, line: &[u8], limit: u64) -> io::Result<()> {
    if line.len() as u64 > limit { return Err(io::Error::other("Baris log terlalu panjang")); }
    fs::create_dir_all(dir)?;
    if dir.is_symlink() { return Err(io::Error::other("Folder log tidak sah")); }
    let file = |n: usize| dir.join(format!("lumimi-{n}.log"));
    for n in 0..5 {
        if file(n).is_symlink() { return Err(io::Error::other("Tautan log tidak sah")); }
    }
    if fs::metadata(file(0)).is_ok_and(|m| m.len() + line.len() as u64 > limit) {
        if file(4).try_exists()? { fs::remove_file(file(4))?; }
        for n in (0..4).rev() {
            if file(n).try_exists()? { fs::rename(file(n), file(n+1))?; }
        }
    }
    fs::OpenOptions::new().create(true).append(true).open(file(0))?.write_all(line)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotasi_lima_termasuk_aktif() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..11 { append(d.path(), &[i; 8], 10).unwrap(); }
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 5);
        for i in 0..5 {
            assert_eq!(fs::read(d.path().join(format!("lumimi-{i}.log"))).unwrap(), [10-i; 8]);
        }
    }
    #[test]
    fn pengaturan_tidak_memaksa_wal() {
        let db = rusqlite::Connection::open_in_memory().unwrap();
        configure_db(&db).unwrap();
        for (key, expected) in [("cache_size",-2048), ("journal_size_limit",4194304), ("wal_autocheckpoint",512)] {
            assert_eq!(db.pragma_query_value(None, key, |r| r.get::<_, i32>(0)).unwrap(), expected);
        }
        assert_eq!(db.pragma_query_value(None,"journal_mode", |r| r.get::<_, String>(0)).unwrap(), "memory");
    }
}
