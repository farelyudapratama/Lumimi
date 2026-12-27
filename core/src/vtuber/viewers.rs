//! Riwayat penonton lokal. Izin hanya selama sesi aplikasi, terpisah dari pemilik.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::Mutex,
};

const DAY: i64 = 86_400_000;
#[derive(Clone, Default, Serialize, Deserialize)]
struct Visit {
    days: u32,
    last: i64,
}
#[derive(Default)]
struct Book {
    file: PathBuf,
    character: String,
    generation: u64,
    visits: BTreeMap<String, Visit>,
}
static BOOK: Mutex<Option<Book>> = Mutex::new(None);

pub fn configure(dir: &Path, character: &str, clear: bool) -> Result<bool, String> {
    let mut lock = BOOK.lock().map_err(|_| "Riwayat terkunci")?;
    let book = lock.get_or_insert_with(Book::default);
    book.generation += 1;
    book.character.clear();
    book.visits.clear();
    book.file = dir.join("viewer-visits.json");
    if clear {
        match std::fs::remove_file(&book.file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => return Ok(false),
        }
    }
    if character.is_empty() {
        return Ok(false);
    }
    if character.len() > 2048 {
        return Err("Karakter tidak valid".into());
    }
    match std::fs::read(&book.file) {
        Ok(bytes) => book.visits = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    book.character = character.into();
    Ok(true)
}
#[derive(Clone, PartialEq)]
pub(super) struct Viewer {
    key: String,
    generation: u64,
}
fn identity(character: &str, platform: &str, id: &str) -> Option<String> {
    if character.is_empty()
        || id.is_empty()
        || id.len() > 128
        || !matches!(platform, "youtube" | "twitch")
    {
        return None;
    }
    Some(format!(
        "{:x}",
        Sha256::digest(format!("{character}\0{platform}\0{id}"))
    ))
}
pub(super) fn identify(platform: &str, id: &str) -> Option<Viewer> {
    let guard = BOOK.lock().ok()?;
    let book = guard.as_ref()?;
    Some(Viewer {
        key: identity(&book.character, platform, id)?,
        generation: book.generation,
    })
}
impl Book {
    fn visit(&mut self, key: &str, now: i64) -> bool {
        self.visits.retain(|_, v| now - v.last < 90 * DAY);
        let v = self.visits.entry(key.into()).or_default();
        if v.days > 0 && now / DAY <= v.last / DAY {
            return false;
        }
        v.days = v.days.saturating_add(1);
        v.last = now;
        if self.visits.len() > 2000 {
            if let Some(old) = self
                .visits
                .iter()
                .min_by_key(|(_, v)| v.last)
                .map(|(k, _)| k.clone())
            {
                self.visits.remove(&old);
            }
        }
        true
    }
}
impl Viewer {
    pub(super) fn hint(&self) -> &'static str {
        let Ok(guard) = BOOK.lock() else { return "" };
        let Some(v) = guard
            .as_ref()
            .filter(|b| b.generation == self.generation)
            .and_then(|b| b.visits.get(&self.key))
        else {
            return "";
        };
        if super::now_ms() - v.last >= 90 * DAY {
            return "";
        }
        if v.days >= 5 {
            "\nPenonton rutin. Sapa akrab bila sesuai, tanpa menyebut statistik atau mengarang riwayat."
        } else {
            "\nPenonton pernah hadir. Boleh menyapa kembali tanpa mengarang detail."
        }
    }
    pub(super) fn record(self) {
        tokio::task::spawn_blocking(move || {
            let Ok(mut guard) = BOOK.lock() else { return };
            let Some(book) = guard.as_mut().filter(|b| b.generation == self.generation) else {
                return;
            };
            if book.visit(&self.key, super::now_ms()) {
                if let Err(e) =
                    crate::sheet::write_json_atomic(&book.file, &serde_json::json!(book.visits))
                {
                    eprintln!("[vtuber] gagal menyimpan riwayat: {e}");
                }
            }
        });
    }
}
#[test]
fn terpisah_per_akun_platform_dan_karakter() {
    let key = identity("a", "youtube", "id1").unwrap();
    assert_ne!(Some(&key), identity("a", "twitch", "id1").as_ref());
    assert_ne!(Some(&key), identity("b", "youtube", "id1").as_ref());
    assert!(identity("a", "youtube", "").is_none());
    let mut b = Book::default();
    assert!(b.visit(&key, DAY));
    assert!(!b.visit(&key, DAY + 1));
    assert!(b.visit(&key, 2 * DAY));
    assert_eq!(b.visits[&key].days, 2);
    b.visit(&key, 100 * DAY);
    assert_eq!(b.visits[&key].days, 1);
}
