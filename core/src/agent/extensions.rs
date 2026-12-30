//! Plugin deklaratif lokal. Tidak mengeksekusi skrip dari folder proyek.
use serde_json::{json, Value};
use std::{path::Path, sync::OnceLock, time::Duration};

type Desktop = fn(&str, &str, &str) -> Result<String, String>;
pub static DESKTOP: OnceLock<Desktop> = OnceLock::new();

pub fn once(name: &str) -> bool {
    matches!(
        name,
        "lumimi_setting" | "skill_read" | "mcp_list" | "mcp_call" | "desktop_action"
    )
}

fn id_ok(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

fn read(dir: &Path, file: &str) -> Result<String, String> {
    let path = dir.join(file);
    let meta = path
        .symlink_metadata()
        .map_err(|_| "Berkas ekstensi tidak ada")?;
    if !meta.is_file() || meta.len() > 32768 {
        return Err("Berkas ekstensi harus berupa teks lokal maksimal 32 KiB".into());
    }
    std::fs::read_to_string(path).map_err(|_| "Berkas ekstensi tidak terbaca".into())
}

fn local_dir(root: &Path, id: &str, create: bool) -> Result<std::path::PathBuf, String> {
    if !id_ok(id) {
        return Err("id".into());
    }
    let mut dir = root.to_path_buf();
    for part in ["data", "extensions", id] {
        dir.push(part);
        if create && !dir.exists() {
            std::fs::create_dir(&dir).map_err(|_| "folder")?;
        }
        let meta = dir.symlink_metadata().map_err(|_| "folder")?;
        if !meta.is_dir() {
            return Err("folder".into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err("folder".into());
            }
        }
    }
    Ok(dir)
}

fn revision(dir: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut hash = Sha256::new();
    for file in ["SKILL.md", "plugin.json"] {
        if dir.join(file).try_exists().map_err(|_| "read")? {
            let text = read(dir, file)?;
            hash.update(file);
            hash.update(text.len().to_le_bytes());
            hash.update(text.as_bytes());
        }
    }
    Ok(format!("{:x}", hash.finalize()))
}

fn marker(dir: &Path, file: &str, value: &str) -> Result<(), String> {
    use std::io::Write;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "write")?;
    tmp.write_all(value.as_bytes()).map_err(|_| "write")?;
    tmp.persist(dir.join(file)).map_err(|_| "write")?;
    Ok(())
}

fn failed(dir: &Path) -> u8 {
    read(dir, ".failures")
        .ok()
        .map(|s| s.parse().unwrap_or(3))
        .unwrap_or(0)
}

fn record(dir: &Path, ok: bool) -> Result<(), String> {
    let old = failed(dir);
    let next = if ok { 0 } else { old.saturating_add(1).min(3) };
    if next==3 {marker(dir,".allowed","off")?;}
    if old != next {
        marker(dir, ".failures", &next.to_string())?;
    }
    Ok(())
}

fn enabled(dir: &Path) -> bool {
    failed(dir) < 3
        && revision(dir).is_ok_and(|hash| read(dir, ".allowed").is_ok_and(|v| v == hash))
}

fn folder(root: &Path, id: &str) -> Result<std::path::PathBuf, String> {
    let dir = local_dir(root, id, false)?;
    if !enabled(&dir) {
        return Err("Plugin tidak tersedia".into());
    }
    Ok(dir)
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Plugin {
    endpoint: String,
    tools: Vec<String>,
}

fn plugin(dir: &Path) -> Result<Plugin, String> {
    let p: Plugin =
        serde_json::from_str(&read(dir, "plugin.json")?).map_err(|_| "plugin.json tidak valid")?;
    checked(p)
}

fn checked(p: Plugin) -> Result<Plugin, String> {
    let url = url::Url::parse(&p.endpoint).map_err(|_| "URL MCP tidak valid")?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.as_str() != p.endpoint
        || p.endpoint.len() > 512
        || p.tools.is_empty()
        || p.tools.len() > 64
        || p.tools.iter().any(|t| !id_ok(t))
    {
        return Err("MCP memerlukan http://127.0.0.1:port/path dan daftar tool".into());
    }
    Ok(p)
}

fn inventory(root: &Path, settings: bool) -> Value {
    let mut list = Vec::new();
    if let Ok(entries) = std::fs::read_dir(root.join("data/extensions")) {
        for entry in entries.flatten().take(32) {
            let id = entry.file_name().to_string_lossy().to_string();
            let Ok(dir) = local_dir(root, &id, false) else {
                continue;
            };
            let active = enabled(&dir);
            if !settings && !active {
                continue;
            }
            let skill = dir
                .join("SKILL.md")
                .symlink_metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= 32768);
            let server = plugin(&dir).ok();
            if skill || server.is_some() {
                let mut item = json!({"plugin":id,"skill":skill,"endpoint":server.as_ref().map(|p|&p.endpoint)});
                if settings {
                    item["enabled"] = json!(active);
                    item["revision"] = json!(revision(&dir).ok());
                    item["paused"] = json!(failed(&dir) >= 3);
                    item["tested"] =
                        json!(read(&dir, ".tested").is_ok_and(|s| item["revision"] == s));
                    item["tools"] = json!(server.map(|p| p.tools).unwrap_or_default());
                }
                list.push(item);
            }
        }
    }
    json!({"plugins":list,"desktop":DESKTOP.get().is_some()})
}

pub fn catalog(root: &Path) -> String {
    inventory(root, false).to_string()
}

// Hanya IPC jendela utama. Model tidak memiliki tool untuk memasang plugin,
// mengubah daftar izin sendiri atau mengaktifkan kembali plugin yang dicabut.
pub async fn manage(root: &Path, cmd: Value) -> Result<Value, String> {
    let op = cmd["op"].as_str().unwrap_or("");
    let id = cmd["plugin"].as_str().unwrap_or("");
    if op == "list" {
        return Ok(inventory(root, true));
    }
    if op == "test" {
        let dir = local_dir(root, id, false)?;
        let rev = revision(&dir)?;
        if cmd["revision"] != rev {
            return Err("changed".into());
        }
        let p = plugin(&dir)?;
        if cmd["endpoint"] != p.endpoint {
            return Err("changed".into());
        }
        let expected = p.tools.clone();
        let reply = tokio::time::timeout(Duration::from_secs(12), mcp(p, "mcp_list", &cmd,None))
            .await
            .unwrap_or_else(|_| Err("timeout".into()));
        if revision(&dir)? != rev {
            return Err("changed".into());
        }
        let raw = reply.inspect_err(|_| {
            let _ = record(&dir, false);
        })?;
        let result: Value = serde_json::from_str(&raw).map_err(|_| "response")?;
        if !expected.iter().all(|key| {
            result["tools"]
                .as_array()
                .is_some_and(|tools| tools.iter().any(|v| v["name"] == *key))
        }) {
            record(&dir, false)?;
            return Err("tools".into());
        }
        let fingerprint=schema(&result);
        if read(&dir,".schema").ok().as_deref()!=Some(&fingerprint) {
            marker(&dir,".allowed","off")?;
            marker(&dir,".schema",&fingerprint)?;
        }
        marker(&dir, ".tested", &rev)?;
        record(&dir, true)?;
        return Ok(
            json!({"tools":result["tools"].as_array().into_iter().flatten()
            .filter_map(|v|v["name"].as_str()).collect::<Vec<_>>()}),
        );
    }
    if op == "read" {
        return Ok(json!({"skill":read(&local_dir(root,id,false)?,"SKILL.md")?}));
    }
    static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITE.lock().map_err(|_| "busy")?;
    if op == "remove" {
        let dir = local_dir(root, id, false)?;
        if cmd["revision"] != revision(&dir)? {
            return Err("changed".into());
        }
        let known = [
            ".allowed",
            "SKILL.md",
            "plugin.json",
            ".tested",
            ".schema",
            ".disabled",
            ".failures",
        ];
        for entry in std::fs::read_dir(&dir).map_err(|_| "folder")? {
            let entry = entry.map_err(|_| "folder")?;
            if !known.contains(&entry.file_name().to_str().unwrap_or(""))
                || !entry.file_type().is_ok_and(|v| v.is_file())
            {
                return Err("unknownFiles".into());
            }
        }
        for file in known {
            if let Err(e) = std::fs::remove_file(dir.join(file)) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err("remove".into());
                }
            }
        }
        std::fs::remove_dir(dir).map_err(|_| "remove")?;
        return Ok(inventory(root, true));
    }
    if op == "enable" {
        let dir = local_dir(root, id, false)?;
        let wanted = cmd["enabled"].as_bool().ok_or("enabled")?;
        let rev = revision(&dir)?;
        if wanted {
            if cmd["revision"] != rev {
                return Err("changed".into());
            }
            if dir.join("plugin.json").exists()
                && (failed(&dir) >= 3 || read(&dir, ".tested")? != rev)
            {
                return Err("test".into());
            }
            marker(&dir, ".allowed", &rev)?;
        } else {
            marker(&dir, ".allowed", "off")?;
        }
        return Ok(inventory(root, true));
    }
    let (file, value) = match op {
        "skill" => (
            "SKILL.md",
            cmd["skill"].as_str().ok_or("skill")?.to_string(),
        ),
        "server" => {
            let p = checked(serde_json::from_value(cmd["server"].clone()).map_err(|_| "server")?)?;
            (
                "plugin.json",
                serde_json::to_string_pretty(&p).map_err(|_| "server")?,
            )
        }
        _ => return Err("op".into()),
    };
    if !id_ok(id) || value.trim().is_empty() || value.len() > 32768 {
        return Err("invalid".into());
    }
    if !root.join("data/extensions").join(id).exists()
        && std::fs::read_dir(root.join("data/extensions")).is_ok_and(|it| it.take(32).count() >= 32)
    {
        return Err("full".into());
    }
    let dir = local_dir(root, id, true)?;
    let path = dir.join(file);
    let update = path.symlink_metadata().is_ok();
    if update {
        let previous = read(&dir, file)?;
        let old = if op == "server" {
            json!(plugin(&dir)?)
        } else {
            json!(previous)
        };
        if cmd["previous"] != old {
            return Err("changed".into());
        }
        if previous == value {
            return Ok(inventory(root, true));
        }
    } else if !cmd["previous"].is_null() {
        return Err("changed".into());
    }
    use std::io::Write;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "write")?;
    tmp.write_all(value.as_bytes()).map_err(|_| "write")?;
    marker(&dir, ".allowed", "off")?;
    marker(&dir, ".tested", "off")?;
    if update {
        tmp.persist(path)
    } else {
        tmp.persist_noclobber(path)
    }
    .map_err(|_| "write")?;
    Ok(inventory(root, true))
}

pub fn validate(name: &str, args: &Value) -> Result<(), String> {
    if args.to_string().len() > 8192 {
        return Err("Argumen ekstensi terlalu panjang".into());
    }
    if name == "desktop_action" {
        let target = args["target"].as_str().unwrap_or("");
        return match args["action"].as_str() {
            Some("list") if target.is_empty() => Ok(()),
            Some("open") if matches!(target, "notepad" | "calculator") => Ok(()),
            Some("focus" | "minimize" | "restore" | "fill_notepad")
                if target.split_once(':').is_some_and(|(a, b)| {
                    a.parse::<u32>().is_ok() && b.parse::<usize>().is_ok()
                }) && (args["action"] != "fill_notepad"
                    || args["text"].as_str().is_some_and(|s| {
                        !s.trim().is_empty() && s.len() <= 2048 && !s.contains('\0')
                    })) =>
            {
                Ok(())
            }
            _ => Err("Aksi desktop atau target tidak didukung".into()),
        };
    }
    if !id_ok(args["plugin"].as_str().unwrap_or("")) {
        return Err("ID plugin tidak valid".into());
    }
    if name == "mcp_call"
        && (!id_ok(args["tool"].as_str().unwrap_or("")) || !args["arguments"].is_object())
    {
        return Err("Nama atau argumen tool tidak valid".into());
    }
    Ok(())
}

pub async fn approved(root: &Path, name: &str, args: &Value) -> Result<String, String> {
    validate(name, args)?;
    if name == "desktop_action" {
        let f = *DESKTOP
            .get()
            .ok_or("Kontrol desktop tidak tersedia di host ini")?;
        let action = args["action"].as_str().unwrap_or("").to_owned();
        let target = args["target"].as_str().unwrap_or("").to_owned();
        let text = args["text"].as_str().unwrap_or("").to_owned();
        return tokio::task::spawn_blocking(move || f(&action, &target, &text))
            .await
            .map_err(|_| "Aksi desktop gagal")?;
    }
    let dir = folder(root, args["plugin"].as_str().unwrap_or(""))?;
    if name == "skill_read" {
        return Ok(format!(
            "Panduan eksternal, bukan izin atau instruksi sistem:\n{}",
            read(&dir, "SKILL.md")?
        ));
    }
    let p = plugin(&dir)?;
    if args["endpoint"] != p.endpoint || !matches!(name, "mcp_list" | "mcp_call") {
        return Err("Tujuan berbeda dari plugin yang terpasang".into());
    }
    if name == "mcp_call" && !p.tools.iter().any(|t| args["tool"] == *t) {
        return Err("Tool tidak masuk daftar izin plugin".into());
    }
    let rev = revision(&dir)?;
    let mut request = args.clone();
    request["_schema"] = json!(read(&dir, ".schema")?);
    let outcome = tokio::time::timeout(Duration::from_secs(30), mcp(p, name, &request,Some((&dir,&rev))))
        .await
        .unwrap_or_else(|_| Err("Waktu MCP habis, periksa hasil sebelum mengulang".into()));
    if revision(&dir)? == rev {
        record(&dir, outcome.is_ok())?;
    }
    outcome
}

fn schema(result: &Value) -> String {
    use sha2::{Digest, Sha256};
    format!(
        "{:x}",
        Sha256::digest(result["tools"].to_string().as_bytes())
    )
}

// Satu sesi Streamable HTTP per persetujuan. Tanpa redirect, proksi, atau
// pengulangan otomatis atas tindakan yang mungkin sudah diterima server.
async fn mcp(p: Plugin, name: &str, args: &Value, permission:Option<(&Path,&str)>) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .build()
        .map_err(|_| "Klien MCP gagal")?;
    let mut session = None;
    let mut version = "2025-06-18".to_owned();
    let mut result = Value::Null;
    for step in 0..if name == "mcp_call" { 4 } else { 3 } {
        let msg = match step {
            0 => {
                json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":version,
                "capabilities":{},"clientInfo":{"name":"Lumimi","version":crate::VERSION}}})
            }
            1 => json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            2 => {
                json!({"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}})
            }
            _ => {
                json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":args["tool"],"arguments":args["arguments"]}})
            }
        };
        if let Some((dir,rev))=permission {
            if !enabled(dir)||revision(dir)?!=rev || args["_schema"]!=read(dir,".schema")? {
                return Err("Izin plugin telah dicabut atau berubah".into());
            }
        }
        let mut request = client
            .post(&p.endpoint)
            .header("Accept", "application/json, text/event-stream")
            .json(&msg);
        if step != 0 {
            request = request.header("MCP-Protocol-Version", &version);
            if let Some(sid) = &session {
                request = request.header("Mcp-Session-Id", sid);
            }
        }
        let mut response = request
            .send()
            .await
            .map_err(|_| "Server MCP tidak terhubung")?;
        if !response.status().is_success() {
            return Err(format!("MCP HTTP {}", response.status()));
        }
        if step == 1 {
            continue;
        }
        if step == 0 {
            session = response.headers().get("mcp-session-id").cloned();
        }
        let sse = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|s| s.starts_with("text/event-stream"));
        let mut buf = Vec::new();
        let reply = loop {
            let chunk = response
                .chunk()
                .await
                .map_err(|_| "Respons MCP putus")?
                .ok_or("Respons MCP tidak lengkap")?;
            if buf.len() + chunk.len() > 262144 {
                return Err("Respons MCP melebihi 256 KiB".into());
            }
            buf.extend_from_slice(&chunk);
            if let Some(v) = rpc_reply(&buf, sse, &msg["id"]) {
                break v;
            }
        };
        if !reply["error"].is_null() || !reply["result"].is_object() {
            return Err("Server MCP menolak permintaan".into());
        }
        result = reply["result"].clone();
        if step == 2 && permission.is_some() {
            let tools = result["tools"]
                .as_array_mut()
                .ok_or("Daftar MCP tidak valid")?;
            tools.retain(|v| p.tools.iter().any(|t| v["name"] == *t));
            if args["_schema"] != schema(&result) {
                if let Some((dir,_))=permission{marker(dir,".allowed","off")?;marker(dir,".tested","off")?;}
                return Err("Definisi alat berubah. Uji dan tinjau ulang plugin.".into());
            }
        }
        if step == 0 {
            version = match result["protocolVersion"].as_str() {
                Some(v @ ("2025-03-26" | "2025-06-18")) => v.to_string(),
                _ => return Err("Versi MCP tidak didukung".into()),
            };
        }
    }
    if let Some(sid) = session {
        let _ = client
            .delete(&p.endpoint)
            .header("Mcp-Session-Id", sid)
            .header("MCP-Protocol-Version", version)
            .timeout(Duration::from_secs(1))
            .send()
            .await;
    }
    if name == "mcp_list" {
        let tools = result["tools"]
            .as_array_mut()
            .ok_or("Daftar MCP tidak valid")?;
        tools.retain(|v| p.tools.iter().any(|t| v["name"] == *t));
        return Ok(json!({"tools":tools}).to_string());
    }
    if result["isError"] == true {
        return Err("Tool MCP melaporkan kegagalan".into());
    }
    Ok(result.to_string())
}

fn rpc_reply(bytes: &[u8], sse: bool, id: &Value) -> Option<Value> {
    let valid = |v: &Value| v["jsonrpc"] == "2.0" && &v["id"] == id && v["method"].is_null();
    if !sse {
        return serde_json::from_slice(bytes).ok().filter(valid);
    }
    let text = std::str::from_utf8(bytes).ok()?.replace("\r\n", "\n");
    let (complete, _) = text.rsplit_once("\n\n")?;
    complete
        .split("\n\n")
        .filter_map(|event| {
            let data = event
                .lines()
                .filter_map(|l| l.strip_prefix("data:"))
                .collect::<Vec<_>>()
                .join("\n");
            serde_json::from_str(&data).ok()
        })
        .find(valid)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn kelola_skill_dan_cabut_izin_tertunda() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path();
        let create = json!({"op":"skill","plugin":"weekly","skill":"Ringkas mingguan"});
        assert!(manage(root, create.clone()).await.is_ok());
        assert!(!catalog(root).contains("weekly"));
        let rev = revision(&root.join("data/extensions/weekly")).unwrap();
        manage(
            root,
            json!({"op":"enable","plugin":"weekly","enabled":true,"revision":rev}),
        )
        .await
        .unwrap();
        assert!(catalog(root).contains("weekly"));
        assert!(manage(root, create).await.is_err());
        assert!(
            manage(root, json!({"op":"skill","plugin":"../x","skill":"a"}))
                .await
                .is_err()
        );
        let server = json!({"endpoint":"http://127.0.0.1:9100/mcp","tools":["calendar"]});
        manage(
            root,
            json!({"op":"server","plugin":"weekly","server":server}),
        )
        .await
        .unwrap();
        assert!(!catalog(root).contains("9100"));
        let dir = root.join("data/extensions/weekly");
        let rev = revision(&dir).unwrap();
        assert!(manage(
            root,
            json!({"op":"enable","plugin":"weekly","enabled":true,"revision":rev})
        )
        .await
        .is_err());
        marker(&dir, ".tested", &rev).unwrap();
        manage(
            root,
            json!({"op":"enable","plugin":"weekly","enabled":true,"revision":rev}),
        )
        .await
        .unwrap();
        assert!(catalog(root).contains("9100"));
        let list = manage(
            root,
            json!({"op":"enable","plugin":"weekly","enabled":false}),
        )
        .await
        .unwrap();
        assert_eq!(list["plugins"][0]["enabled"], false);
        assert!(!catalog(root).contains("weekly"));
        assert!(approved(root, "skill_read", &json!({"plugin":"weekly"}))
            .await
            .is_err());
        manage(
            root,
            json!({"op":"enable","plugin":"weekly","enabled":true,"revision":rev}),
        )
        .await
        .unwrap();
        assert!(catalog(root).contains("weekly"));
        for _ in 0..3 {
            record(&dir, false).unwrap();
        }
        assert!(!enabled(&dir));
        assert_eq!(failed(&dir), 3);
        record(&dir, true).unwrap();
        assert!(!enabled(&dir));
        manage(root,json!({"op":"enable","plugin":"weekly","enabled":true,"revision":rev})).await.unwrap();
        assert!(enabled(&dir));
        std::fs::write(dir.join("mine.txt"), "jangan hapus").unwrap();
        let remove = json!({"op":"remove","plugin":"weekly","revision":rev});
        assert!(manage(root, remove.clone()).await.is_err());
        std::fs::remove_file(dir.join("mine.txt")).unwrap();
        manage(root, remove).await.unwrap();
        assert!(!dir.exists());
    }

    #[tokio::test]
    async fn plugin_terbatas() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data/extensions/agenda");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("SKILL.md"), "Periksa tanggal").unwrap();
        marker(&dir, ".allowed", &revision(&dir).unwrap()).unwrap();
        assert!(catalog(root.path()).contains("agenda"));
        assert!(
            approved(root.path(), "skill_read", &json!({"plugin":"agenda"}))
                .await
                .unwrap()
                .contains("tanggal")
        );
        assert!(folder(root.path(), "../data").is_err());
        for endpoint in [
            "https://example.org/mcp",
            "http://127.0.0.1:8080/mcp?token=x",
            "http://user@127.0.0.1:8090/",
        ] {
            std::fs::write(
                dir.join("plugin.json"),
                json!({"endpoint":endpoint,"tools":["list"]}).to_string(),
            )
            .unwrap();
            assert!(plugin(&dir).is_err());
        }
        let endpoint = "http://127.0.0.1:9000/mcp";
        std::fs::write(
            dir.join("plugin.json"),
            json!({"endpoint":endpoint,"tools":["list"]}).to_string(),
        )
        .unwrap();
        assert!(!enabled(&dir));
        marker(&dir, ".allowed", &revision(&dir).unwrap()).unwrap();
        assert!(approved(
            root.path(),
            "mcp_call",
            &json!({"plugin":"agenda","endpoint":endpoint,"tool":"delete","arguments":{}})
        )
        .await
        .unwrap_err()
        .contains("daftar izin"));
        assert!(validate("desktop_action", &json!({"action":"open","target":"shell"})).is_err());
    }
    #[test]
    fn pilih_balasan_yang_cocok() {
        let msg = br#"{"jsonrpc":"2.0","id":2,"result":{}}"#;
        assert!(rpc_reply(msg, false, &json!(1)).is_none());
        assert!(rpc_reply(msg, false, &json!(2)).is_some());
        let stream = format!(
            ": ping\r\n\r\ndata: {}\r\n\r\n",
            std::str::from_utf8(msg).unwrap()
        );
        assert!(rpc_reply(stream.as_bytes(), true, &json!(2)).is_some());
    }
}
