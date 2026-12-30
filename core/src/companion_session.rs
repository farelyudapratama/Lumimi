//! Koordinator privat. Riwayat lokal hanya memuat giliran lengkap dan laporan.
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

#[derive(Default)]
struct Session {
    epoch: u64,
    generation: u64,
    active: Option<String>,
    source: String,
    turns: Vec<Value>,
    summary: String,
    restored: bool,
    pending: Option<(String, String)>,
}

impl Session {
    fn stored(&mut self, dir: &Path, cmd: &Value, remember: bool) -> Result<Value, String> {
        let file = dir.join("conversation.sqlite3");
        let op = cmd["op"].as_str().unwrap_or_default();
        let open = || -> rusqlite::Result<rusqlite::Connection> {
            let db = rusqlite::Connection::open(&file)?;
            crate::storage::configure_db(&db)?;
            db.execute_batch(
                "CREATE TABLE IF NOT EXISTS turns(role TEXT NOT NULL, content TEXT NOT NULL)",
            )?;
            Ok(db)
        };
        let error = |_: rusqlite::Error| "Riwayat percakapan lokal tidak dapat diakses".to_owned();
        if op == "clear" {
            if file.exists() {
                open()
                    .map_err(error)?
                    .execute("DELETE FROM turns", [])
                    .map_err(error)?;
            }
            self.pending = None;
            self.restored = true;
        }
        if !self.restored {
            if file.exists() && remember {
                let db = open().map_err(error)?;
                let mut query=db.prepare("SELECT role,content FROM (SELECT rowid,role,content FROM turns ORDER BY rowid DESC LIMIT 100) ORDER BY rowid").map_err(error)?;
                self.turns=query.query_map([],|row|Ok(json!({"role":row.get::<_,String>(0)?,"content":row.get::<_,String>(1)?}))).map_err(error)?
                    .collect::<rusqlite::Result<_>>().map_err(error)?;
            }
            self.restored = true;
        }
        let id = cmd["requestId"].as_str().unwrap_or_default();
        let text = cmd["text"].as_str().unwrap_or_default().trim();
        let mut result = self.apply(cmd)?;
        if op == "begin" {
            self.pending = remember.then(|| (id.to_owned(), text.chars().take(8192).collect()));
        }
        if matches!(op, "finish" | "report") && !text.is_empty() {
            let user = if self.pending.as_ref().is_some_and(|p| p.0 == id) {
                self.pending.take()
            } else {
                None
            };
            let save = remember && (op == "report" || user.is_some());
            let commit = || -> rusqlite::Result<()> {
                let mut db = open()?;
                let tx = db.transaction()?;
                if let Some((_, input)) = user {
                    tx.execute("INSERT INTO turns VALUES ('user',?1)", [input])?;
                }
                tx.execute(
                    "INSERT INTO turns VALUES ('assistant',?1)",
                    [text.chars().take(8192).collect::<String>()],
                )?;
                tx.execute("DELETE FROM turns WHERE rowid <= (SELECT rowid FROM turns ORDER BY rowid DESC LIMIT 1 OFFSET 100)",[])?;
                tx.commit()
            };
            if save && commit().is_err() {
                result["storageError"] = json!(true);
                crate::storage::warn("conversation-save");
            }
        }
        Ok(result)
    }
    fn apply(&mut self, cmd: &Value) -> Result<Value, String> {
        let op = cmd["op"].as_str().unwrap_or_default();
        let id = cmd["requestId"].as_str().unwrap_or_default();
        let text = cmd["text"].as_str().unwrap_or_default().trim();
        if !matches!(op, "snapshot" | "clear") && cmd["epoch"].as_u64() != Some(self.epoch) {
            return Err("Sesi sudah berubah".into());
        }
        match op {
            "snapshot" => (),
            "clear" => {
                self.epoch += 1;
                self.active = None;
                self.turns.clear();
                self.summary.clear();
            }
            "begin" => {
                let source = cmd["source"].as_str().unwrap_or_default();
                if id.is_empty() || !matches!(source, "chat" | "pet") || text.is_empty() {
                    return Err("Input percakapan tidak valid".into());
                }
                self.generation += 1;
                self.source = source.into();
                self.active = Some(id.into());
                if cmd["retry"] != true {
                    self.push("user", text);
                }
            }
            "finish" | "cancel" => {
                if self.active.as_deref() != Some(id)
                    || cmd["generation"].as_u64() != Some(self.generation)
                {
                    return Err("Respons lama".into());
                }
                if op == "finish" && !text.is_empty() {
                    self.push("assistant", text);
                }
                self.active = None;
            }
            "report" if !id.is_empty() && !text.is_empty() => self.push("assistant", text),
            "summary" => {
                if cmd["generation"].as_u64() != Some(self.generation) {
                    return Err("Ringkasan lama".into());
                }
                self.summary = text.chars().take(1600).collect();
            }
            _ => return Err("Operasi sesi tidak dikenal".into()),
        }
        let mut out = json!({"epoch":self.epoch,"generation":self.generation,"requestId":self.active,"source":self.source});
        if matches!(op, "snapshot" | "begin") {
            out["turns"] = json!(self.turns);
            out["summary"] = json!(self.summary);
        }
        Ok(out)
    }

    fn push(&mut self, role: &str, text: &str) {
        self.turns
            .push(json!({"role":role,"content":text.chars().take(8192).collect::<String>()}));
        if self.turns.len() > 400 {
            self.turns.remove(0);
        }
    }
}

pub fn command(dir: &Path, cmd: &Value) -> Result<Value, String> {
    static INSTANCE: OnceLock<Mutex<Session>> = OnceLock::new();
    INSTANCE
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| "Sesi terkunci")?
        .stored(
            dir,
            cmd,
            crate::config::load(&dir.join("config.json"))["companion"]["pauseMemory"] != true
                && cmd["private"] != true,
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn riwayat_restart_jeda_dan_hapus() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = Session::default();
        for (i, save) in [(1, true), (2, false)] {
            s.stored(dir.path(),&json!({"op":"begin","epoch":0,"source":"pet","requestId":"p","text":format!("tanya {i}")}),save).unwrap();
            s.stored(
                dir.path(),
                &json!({"op":"finish","generation":i,"epoch":0,"requestId":"p","text":"jawab"}),
                save,
            )
            .unwrap();
        }
        let mut next = Session::default();
        next.stored(dir.path(), &json!({"op":"snapshot"}), true)
            .unwrap();
        assert_eq!(next.turns.len(), 2);
        assert_eq!(next.turns[0]["content"], "tanya 1");
        assert!(next.active.is_none());
        next.stored(dir.path(), &json!({"op":"clear"}), false)
            .unwrap();
        let mut last = Session::default();
        last.stored(dir.path(), &json!({"op":"snapshot"}), true)
            .unwrap();
        assert!(last.turns.is_empty());
    }
    #[test]
    fn dua_jendela_retry_dan_clear() {
        let mut s = Session::default();
        let begin = |id, source, retry| json!({"op":"begin","epoch":0,"requestId":id,"source":source,"text":id,"retry":retry});
        let finish = |id, generation| json!({"op":"finish","epoch":0,"requestId":id,"generation":generation,"text":"oke"});
        s.apply(&begin("a", "chat", false)).unwrap();
        let b = s.apply(&begin("b", "pet", false)).unwrap();
        assert_eq!(b["turns"].as_array().unwrap().len(), 2);
        assert!(s.apply(&finish("a", 1)).is_err());
        s.apply(&json!({"op":"cancel","epoch":0,"requestId":"b","generation":2}))
            .unwrap();
        s.apply(&begin("c", "pet", true)).unwrap();
        s.apply(&finish("c", 3)).unwrap();
        assert_eq!(s.turns.len(), 3);
        s.apply(&json!({"op":"clear"})).unwrap();
        assert!(s.apply(&finish("c", 3)).is_err());
        assert!(s.turns.is_empty());
    }
}
