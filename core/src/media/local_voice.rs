//! Mesin kompatibel VOICEVOX. ID gaya berasal dari katalog mesin pengguna.
use super::{http_client, TtsConfig};
use serde_json::{json, Value};

pub(super) fn base<'a>(provider: &str, endpoint: &'a str) -> Option<&'a str> {
    let default = match provider {
        "voicevox" => "http://127.0.0.1:50021",
        "aivisspeech" => "http://127.0.0.1:10101",
        _ => return None,
    };
    let url = endpoint.trim().trim_end_matches('/');
    Some(if url.is_empty() { default } else { url })
}

fn voices(speakers: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for speaker in speakers {
        let Some(name) = speaker["name"].as_str() else {
            continue;
        };
        for style in speaker["styles"].as_array().into_iter().flatten() {
            if style["type"].as_str().unwrap_or("talk") != "talk" {
                continue;
            }
            if let (Some(id), Some(label)) = (style["id"].as_u64(), style["name"].as_str()) {
                out.push(json!({"id":id.to_string(),"name":format!("{name} · {label}")}));
            }
        }
    }
    out
}

pub(super) async fn catalog(base: &str) -> Result<Vec<Value>, String> {
    let speakers = http_client(6)?
        .get(format!("{base}/speakers"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Katalog suara tidak tersedia")?
        .json::<Vec<Value>>()
        .await
        .map_err(|_| "Format katalog suara tidak valid")?;
    Ok(voices(&speakers))
}

fn prosody(query: &mut Value, style: &str) {
    let (speed, pitch, tone) = match style {
        "senang" => (1.07, 0.035, 1.15),
        "sedih" => (0.89, -0.04, 0.82),
        "malu" => (0.95, 0.02, 0.93),
        "kaget" => (1.1, 0.055, 1.22),
        _ => return,
    };
    query["speedScale"] = json!(speed);
    query["pitchScale"] = json!(pitch);
    query["intonationScale"] = json!(tone);
}

pub(super) async fn synthesize(
    base: &str,
    cfg: &TtsConfig,
    text: &str,
) -> Result<(Vec<u8>, String), String> {
    let speaker = if cfg.voice.is_empty() {
        catalog(base)
            .await?
            .first()
            .and_then(|v| v["id"].as_str())
            .ok_or("Katalog suara kosong")?
            .to_owned()
    } else {
        cfg.voice
            .parse::<u64>()
            .map_err(|_| "ID gaya suara harus angka")?
            .to_string()
    };
    let client = http_client(45)?;
    // Jangan sertakan URL kueri dalam pesan kesalahan: berisi seluruh ucapan.
    let mut query = client
        .post(format!("{base}/audio_query"))
        .query(&[("speaker", speaker.as_str()), ("text", text)])
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Kueri suara gagal")?
        .json::<Value>()
        .await
        .map_err(|_| "Kueri suara tidak valid")?;
    if !query.is_object() {
        return Err("Kueri suara kosong".into());
    }
    prosody(&mut query, &cfg.style);
    let wav = client
        .post(format!("{base}/synthesis"))
        .query(&[("speaker", speaker)])
        .json(&query)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| "Sintesis suara gagal")?
        .bytes()
        .await
        .map_err(|_| "Gagal membaca audio")?;
    if !wav.starts_with(b"RIFF") || wav.get(8..12) != Some(b"WAVE") {
        return Err("Audio WAV tidak valid".into());
    }
    Ok((wav.to_vec(), "audio/wav".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn katalog_gaya_dan_cache() {
        assert_eq!(base("voicevox", ""), Some("http://127.0.0.1:50021"));
        assert_eq!(base("aivisspeech", ""), Some("http://127.0.0.1:10101"));
        assert_eq!(
            base("voicevox", "http://localhost:123/"),
            Some("http://localhost:123")
        );
        let list = voices(&[
            json!({"name":"A","styles":[{"name":"B","id":0},{"id":1,"type":"sing","name":"C"}]}),
        ]);
        assert_eq!(list, vec![json!({"id":"0","name":"A · B"})]);
        let mut cfg = TtsConfig {
            provider: "voicevox".into(),
            ..Default::default()
        };
        let key = super::super::tts_cache_key(&cfg, "hai");
        super::super::apply_emotion(&mut cfg, "senang");
        assert_ne!(key, super::super::tts_cache_key(&cfg, "hai"));
        let mut query = json!({"accent_phrases":[]});
        prosody(&mut query, &cfg.style);
        assert!(query["speedScale"].as_f64().unwrap() > 1.);
        assert_eq!(query["accent_phrases"], json!([]));
    }
}
