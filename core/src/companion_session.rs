//! Sesi per proses. Hanya jendela utama mengubah konteks percakapan.
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};

#[derive(Default)]
struct Session {
    epoch: u64,
    generation: u64,
    active: Option<String>,
    source: String,
    turns: Vec<Value>,
    summary: String,
}

impl Session {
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

pub fn command(cmd: &Value) -> Result<Value, String> {
    static INSTANCE: OnceLock<Mutex<Session>> = OnceLock::new();
    INSTANCE
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| "Sesi terkunci")?
        .apply(cmd)
}

#[cfg(test)]
mod tests {
    use super::*;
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
