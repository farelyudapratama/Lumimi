//! Pemeriksaan server pilihan pengguna. Isi percakapan, memori dan kunci tidak ikut.
use serde_json::{json, Value};
use std::{path::Path, time::Duration};

fn connection(cmd: &Value) -> Result<Value, String> {
    let base = cmd["baseUrl"]
        .as_str()
        .unwrap_or("")
        .trim()
        .trim_end_matches('/');
    let model = cmd["model"].as_str().unwrap_or("").trim();
    let conn = json!({"provider":"openai-compatible","model":model,"baseUrl":base,
        "name":format!("Local · {model}"),"roles":["chat"],"stream":true,"enabled":true});
    if base.len() > 512
        || !crate::llm::local_endpoint(&conn)
        || model.len() > 300
        || (cmd["op"] != "models" && model.is_empty())
    {
        return Err("invalid".into());
    }
    Ok(conn)
}

async fn read(mut response: reqwest::Response) -> Result<String, String> {
    if !response.status().is_success() {
        return Err("http".into());
    }
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "response")? {
        if out.len() + chunk.len() > 1_048_576 {
            return Err("size".into());
        }
        out.extend_from_slice(&chunk);
    }
    String::from_utf8(out).map_err(|_| "response".into())
}

fn models(body: &str) -> Result<Value, String> {
    let data: Value = serde_json::from_str(body).map_err(|_| "response")?;
    let list=data["data"].as_array().ok_or("response")?.iter().filter_map(|item|{
        let id=item["id"].as_str()?.trim();
        if id.is_empty()||id.len()>300{return None}
        Some(json!({"id":id,"context":item["context_length"].as_u64().or_else(||item["max_model_len"].as_u64())}))
    }).take(256).collect::<Vec<_>>();
    Ok(json!(list))
}

fn stream_ok(body: &str) -> bool {
    let mut delta = false;
    let mut done = false;
    for line in body
        .lines()
        .filter_map(|l| l.strip_prefix("data:"))
        .map(str::trim)
    {
        if line == "[DONE]" {
            done = true;
            break;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line) {
            delta |= v["choices"][0]["delta"]["content"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty());
            done |= v["choices"][0]["finish_reason"].is_string();
        }
    }
    delta && done
}

pub async fn inspect(path: &Path, cmd: &Value) -> Result<Value, String> {
    let conn = connection(cmd)?;
    let base = conn["baseUrl"].as_str().unwrap();
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .read_timeout(Duration::from_secs(45))
        .build()
        .map_err(|_| "client")?;
    if cmd["op"] == "models" {
        let res = client
            .get(format!("{base}/models"))
            .send()
            .await
            .map_err(|_| "offline")?;
        return models(&read(res).await?);
    }
    if cmd["op"] != "probe" {
        return Err("invalid".into());
    }
    let endpoint = format!("{base}/chat/completions");
    let start = std::time::Instant::now();
    let req = json!({"model":conn["model"],"stream":true,"max_tokens":64,
        "messages":[{"role":"user","content":"Reply with OK."}]});
    let response = client
        .post(&endpoint)
        .json(&req)
        .send()
        .await
        .map_err(|_| "offline")?;
    let text = read(response).await?;
    let streaming = stream_ok(&text);
    if !streaming
        && !serde_json::from_str::<Value>(&text).ok().is_some_and(|v| {
            v["choices"][0]["message"]["content"]
                .as_str()
                .is_some_and(|s| !s.trim().is_empty())
        })
    {
        return Err("response".into());
    }
    let ms = start.elapsed().as_millis();
    // Hanya periksa format panggilan. Tidak ada tool yang dijalankan.
    let tool = json!({"model":conn["model"],"stream":false,"max_tokens":80,
        "messages":[{"role":"user","content":"Call the ping function."}],
        "tools":[{"type":"function","function":{"name":"ping","parameters":{"type":"object","properties":{}}}}]});
    let tools = match client.post(&endpoint).json(&tool).send().await {
        Ok(r) => read(r)
            .await
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .is_some_and(|v| {
                v["choices"][0]["message"]["tool_calls"][0]["function"]["name"] == "ping"
            }),
        Err(_) => false,
    };
    let id = if cmd["save"] == true {
        Some(crate::config::add_local(path, conn)?)
    } else {
        None
    };
    Ok(json!({"id":id,"ms":ms,"streaming":streaming,"tools":tools}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn batas_probe() {
        for base in [
            "https://example.org",
            "http://127.0.0.1@outside.example",
            "file:///tmp",
            "http://localhost",
            "http://127.0.0.1?q",
        ] {
            assert!(connection(&json!({"baseUrl":base,"op":"models"})).is_err());
        }
        assert!(
            connection(&json!({"baseUrl":"http://[::1]:8080/v1","op":"probe","model":"x"})).is_ok()
        );
        assert!(connection(&json!({"baseUrl":"http://127.0.0.1","op":"probe"})).is_err());
        assert_eq!(
            models(r#"{"data":[{"id":"a","context_length":8192},{"name":"b"}]}"#).unwrap(),
            json!([{"id":"a","context":8192}])
        );
        let line = "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n";
        assert!(!stream_ok(line));
        assert!(stream_ok(&format!("{line}data: [DONE]\n")));
    }
}
