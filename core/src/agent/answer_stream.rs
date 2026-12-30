//! Pratinjau jawaban hanya untuk request panel yang sedang berjalan.
//! Tidak masuk bus lintas sesi, riwayat, atau ucapan karakter.
use crate::llm::LlmError;
use serde_json::{json, Value};

tokio::task_local! {
    pub static PANEL: tokio::sync::mpsc::UnboundedSender<String>;
}

pub fn reset() {
    let _ = PANEL.try_with(|tx| tx.send(json!({"type":"preview","text":""}).to_string()));
}

#[derive(Default)]
struct Answer {
    text: String,
    name: String,
    args: String,
    tool: bool,
    ended: bool,
    shown: usize,
}

fn invalid() -> LlmError {
    LlmError::new(
        502,
        "Aliran Assistant tidak lengkap atau tidak valid".into(),
    )
}

impl Answer {
    fn line(&mut self, line: &str) -> Result<(), LlmError> {
        let Some(payload) = line.trim().strip_prefix("data:").map(str::trim) else {
            return Ok(());
        };
        if payload.is_empty() || self.ended {
            return Ok(());
        }
        if payload == "[DONE]" {
            self.ended = true;
            return Ok(());
        }
        let frame: Value = serde_json::from_str(payload).map_err(|_| invalid())?;
        if frame.get("error").is_some() {
            return Err(invalid());
        }
        let Some(choice) = frame.pointer("/choices/0") else {
            return Ok(());
        };
        let delta = choice.get("delta").unwrap_or(&choice["message"]);
        if let Some(calls) = delta["tool_calls"].as_array() {
            // Protokol loop menerima tepat satu operasi tiap giliran.
            if calls.len() > 1 {
                return Err(invalid());
            }
            if let Some(call) = calls.first() {
                if call["index"].as_u64().unwrap_or(0) != 0 {
                    return Err(invalid());
                }
                self.tool = true;
                let f = &call["function"];
                self.name.push_str(f["name"].as_str().unwrap_or(""));
                match &f["arguments"] {
                    Value::Null => {}
                    Value::String(s) => self.args.push_str(s),
                    v if v.is_object() => self.args.push_str(&v.to_string()),
                    _ => return Err(invalid()),
                }
            }
        }
        if let Some(s) = delta["content"].as_str() {
            self.text.push_str(s);
            // Jangan teruskan reasoning, argumen, maupun protokol tool teks.
            if !self.tool {
                if let Some(body) = self.text.trim_start().strip_prefix("FINAL:") {
                    let body = body.trim_start();
                    if body.len() <= 32768 && body.len() > self.shown {
                        let next = &body[self.shown..];
                        if !next.contains(['<', '{'])
                            && !body.as_bytes()[self.shown.saturating_sub(4)..]
                                .windows(5)
                                .any(|w| w.eq_ignore_ascii_case(b"TOOL:"))
                        {
                            let _ = PANEL.try_with(|tx| {
                                tx.send(json!({"type":"preview","text":next}).to_string())
                            });
                            self.shown = body.len();
                        }
                    }
                }
            }
        }
        if self.text.len() + self.args.len() + self.name.len() > 512 * 1024 {
            return Err(invalid());
        }
        match choice["finish_reason"].as_str() {
            Some("stop" | "tool_calls") => self.ended = true,
            Some(_) => return Err(invalid()),
            None => {}
        }
        Ok(())
    }

    fn finish(self) -> Result<String, LlmError> {
        if !self.ended {
            return Err(invalid());
        }
        if !self.tool {
            return Ok(self.text);
        }
        if self.name.is_empty()
            || !self
                .name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            return Err(invalid());
        }
        let args: Value = serde_json::from_str(&self.args).map_err(|_| invalid())?;
        if !args.is_object() {
            return Err(invalid());
        }
        Ok(format!("TOOL: {} {args}", self.name))
    }
}

pub async fn read(mut response: reqwest::Response) -> Result<String, LlmError> {
    let mut answer = Answer::default();
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| invalid())? {
        buf.extend_from_slice(&chunk);
        if buf.len() > 2 * 1024 * 1024 {
            return Err(invalid());
        }
        let mut used = 0;
        for line in buf.split_inclusive(|b| *b == b'\n') {
            if !line.ends_with(b"\n") {
                break;
            }
            answer.line(std::str::from_utf8(line).map_err(|_| invalid())?)?;
            if answer.ended {
                return answer.finish();
            }
            used += line.len();
        }
        buf.drain(..used);
    }
    answer.line(std::str::from_utf8(&buf).map_err(|_| invalid())?)?;
    answer.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hanya_teks_final_muncul_sebelum_selesai() {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        PANEL.scope(tx, async {
            let mut a = Answer::default();
            for s in ["FI", "NAL: Aku", " cek."] {
                a.line(&format!("data: {}",json!({"choices":[{"delta":{"content":s,"reasoning_content":"privat"}}]}))).unwrap();
            }
            assert_eq!(serde_json::from_str::<Value>(&rx.try_recv().unwrap()).unwrap()["text"],"Aku");
            assert_eq!(serde_json::from_str::<Value>(&rx.try_recv().unwrap()).unwrap()["text"]," cek.");
            assert!(a.finish().is_err());
            let mut a = Answer::default();
            for s in ["{\"path\":", "\"a\"}"] {
                let name = if a.tool { "" } else { "read_file" };
                a.line(&format!("data: {}",json!({"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":name,"arguments":s}}]}}]}))).unwrap();
            }
            a.line("data: [DONE]").unwrap();
            assert_eq!(a.finish().unwrap(),r#"TOOL: read_file {"path":"a"}"#);
            assert!(rx.try_recv().is_err());
        }).await;
    }
}
