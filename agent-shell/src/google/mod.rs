//! OAuth aplikasi desktop. Webview tidak menerima token maupun respons mentah OAuth.
mod vault;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tauri::Url;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    time::timeout,
};

type Result<T> = std::result::Result<T, String>;
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const EMAIL: &str = "https://www.googleapis.com/auth/userinfo.email";
const SERVICES: [(&str, &str); 4] = [
    (
        "calendar",
        "https://www.googleapis.com/auth/calendar.events.owned.readonly",
    ),
    ("send", "https://www.googleapis.com/auth/gmail.send"),
    ("inbox", "https://www.googleapis.com/auth/gmail.metadata"),
    ("drive", "https://www.googleapis.com/auth/drive.file"),
];

#[derive(Serialize, Deserialize)]
struct Account {
    email: String,
    id: String,
    secret: String,
    refresh: String,
    grants: Vec<String>,
}
impl Account {
    fn public(&self) -> Value {
        json!({"email":self.email,"grants":self.grants})
    }
}
async fn secure(op: &'static str, data: Vec<u8>) -> Result<Option<Vec<u8>>> {
    tokio::task::spawn_blocking(move || vault::access(op, data))
        .await
        .map_err(|_| "vault")?
}
fn random() -> Result<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|_| "oauth")?;
    Ok(URL_SAFE_NO_PAD.encode(b))
}
fn scopes(cmd: &Value) -> Result<Vec<&'static str>> {
    let items = cmd["grants"].as_array().ok_or("scope")?;
    let mut result = vec![EMAIL];
    for item in items {
        let v = SERVICES.iter().find(|(k, _)| item == *k).ok_or("scope")?.1;
        if !result.contains(&v) {
            result.push(v);
        }
    }
    if result.len() < 2 {
        return Err("scope".into());
    }
    Ok(result)
}
fn granted(wanted: &[&str], actual: &str) -> Vec<String> {
    SERVICES
        .iter()
        .filter(|(_, scope)| {
            wanted.contains(scope) && actual.split_ascii_whitespace().any(|s| s == *scope)
        })
        .map(|(k, _)| k.to_string())
        .collect()
}
fn callback(line: &str, state: &str) -> Result<String> {
    let path = line
        .strip_prefix("GET /?")
        .and_then(|s| s.split_once(" HTTP/1.").map(|a| a.0))
        .ok_or("callback")?;
    let url = Url::parse(&format!("http://127.0.0.1/?{path}")).map_err(|_| "callback")?;
    let one = |key: &str| {
        let mut items = url.query_pairs().filter(|(k, _)| k == key);
        let first = items.next()?.1.into_owned();
        if items.next().is_some() || first.is_empty() {
            None
        } else {
            Some(first)
        }
    };
    if one("state").as_deref() != Some(state) {
        return Err("callback".into());
    }
    if one("error").is_some() {
        return Err("denied".into());
    }
    one("code").ok_or_else(|| "callback".to_owned())
}
async fn receive(server: TcpListener, state: &str) -> Result<String> {
    for _ in 0..6 {
        let (mut stream, _) = server.accept().await.map_err(|_| "callback")?;
        let mut raw = vec![];
        let request = async {
            let mut part = [0u8; 1024];
            while raw.len() < 12288 && !raw.windows(4).any(|s| s == b"\r\n\r\n") {
                let n = stream.read(&mut part).await.ok()?;
                if n == 0 {
                    return None;
                }
                raw.extend_from_slice(&part[..n]);
            }
            Some(())
        };
        if !matches!(timeout(Duration::from_secs(3), request).await, Ok(Some(()))) {
            continue;
        }
        let line = std::str::from_utf8(&raw)
            .unwrap_or("")
            .lines()
            .next()
            .unwrap_or("");
        let result = callback(line, state);
        let bad = matches!(&result,Err(e) if e=="callback");
        let code = if bad { "400 Bad Request" } else { "200 OK" };
        let page=format!("HTTP/1.1 {code}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\nLumimi. Kembali ke aplikasi untuk melihat hasil. Return to the app to check the result.");
        let _ = stream.write_all(page.as_bytes()).await;
        if !bad {
            return result;
        }
    }
    Err("callback".into())
}
async fn response(request: reqwest::RequestBuilder, write: bool) -> Result<Value> {
    let fail = if write { "uncertain" } else { "network" };
    let mut r = request.send().await.map_err(|_| fail)?;
    if !r.status().is_success() {
        return Err(match r.status().as_u16() {
            401 => "expired",
            403 => "denied",
            _ if write => "uncertain",
            _ => "request",
        }
        .into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| fail)? {
        if bytes.len() + chunk.len() > 512 * 1024 {
            return Err(fail.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| fail.to_owned())
}
async fn connect(client: &Client, cmd: &Value) -> Result<Account> {
    let id = cmd["client"].as_str().unwrap_or("").trim();
    let secret = cmd["secret"].as_str().unwrap_or("").trim();
    if !id.ends_with(".apps.googleusercontent.com")
        || id.len() > 240
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
        || secret.is_empty()
        || secret.len() > 256
    {
        return Err("client".into());
    }
    let requested = scopes(cmd)?;
    let server = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "callback")?;
    let redirect = format!("http://{}/", server.local_addr().map_err(|_| "callback")?);
    let state = random()?;
    let verifier = random()?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url =
        Url::parse("https://accounts.google.com/o/oauth2/v2/auth").map_err(|_| "oauth")?;
    url.query_pairs_mut().extend_pairs([
        ("client_id", id),
        ("redirect_uri", &redirect),
        ("response_type", "code"),
        ("state", &state),
        ("code_challenge_method", "S256"),
        ("code_challenge", &challenge),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
        ("scope", &requested.join(" ")),
    ]);
    if !crate::links::launch(url.as_str()) {
        return Err("browser".into());
    }
    let code = timeout(Duration::from_secs(180), receive(server, &state))
        .await
        .map_err(|_| "callback")??;
    let auth = response(
        client.post(TOKEN).form(&[
            ("code", code.as_str()),
            ("client_id", id),
            ("client_secret", secret),
            ("redirect_uri", &redirect),
            ("code_verifier", &verifier),
            ("grant_type", "authorization_code"),
        ]),
        false,
    )
    .await?;
    let access = auth["access_token"].as_str().ok_or("oauth")?;
    let refresh = auth["refresh_token"].as_str().ok_or("oauth")?;
    let grants = granted(&requested, auth["scope"].as_str().unwrap_or(""));
    if grants.is_empty() {
        return Err("denied".into());
    }
    let profile = response(
        client
            .get("https://www.googleapis.com/oauth2/v2/userinfo")
            .bearer_auth(access),
        false,
    )
    .await?;
    let email = profile["email"]
        .as_str()
        .filter(|_| profile["verified_email"] == true)
        .ok_or("denied")?;
    Ok(Account {
        email: email.into(),
        id: id.into(),
        secret: secret.into(),
        refresh: refresh.into(),
        grants,
    })
}

fn message(email: &str, cmd: &Value) -> Result<(String, String)> {
    let to = cmd["to"].as_str().unwrap_or("");
    let subject = cmd["subject"].as_str().unwrap_or("");
    let body = cmd["body"].as_str().unwrap_or("");
    if to.len() > 254
        || !to
            .split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !b.contains('@'))
        || !to
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".+-_@".contains(&b))
        || subject.trim().is_empty()
        || subject.len() > 45
        || subject.chars().any(char::is_control)
        || body.trim().is_empty()
        || body.len() > 1500
        || body
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        || email.chars().any(char::is_control)
    {
        return Err("message".into());
    }
    let title = STANDARD.encode(subject);
    let content = STANDARD
        .encode(body)
        .as_bytes()
        .chunks(76)
        .map(|v| String::from_utf8_lossy(v).into_owned())
        .collect::<Vec<_>>()
        .join("\r\n");
    let raw=format!("From: {email}\r\nTo: {to}\r\nSubject: =?UTF-8?B?{title}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n{content}\r\n");
    Ok((
        URL_SAFE_NO_PAD.encode(raw),
        format!("{email} → {to}\n{subject}\n\n{body}"),
    ))
}

async fn execute(client: &Client, account: &Account, cmd: &Value) -> Result<Value> {
    let op = cmd["op"].as_str().ok_or("scope")?;
    if !account.grants.iter().any(|k| k == op) || cmd["email"] != account.email {
        return Err("scope".into());
    }
    let send = if op == "send" {
        let (payload, preview) = message(&account.email, cmd)?;
        let accepted = tauri::async_runtime::spawn_blocking(move || {
            rfd::MessageDialog::new()
                .set_title("Lumimi • Kirim email / Send email")
                .set_description(preview)
                .set_buttons(rfd::MessageButtons::YesNo)
                .show()
                == rfd::MessageDialogResult::Yes
        })
        .await
        .map_err(|_| "denied")?;
        if !accepted {
            return Err("denied".into());
        }
        Some(payload)
    } else {
        None
    };
    let auth = response(
        client.post(TOKEN).form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", account.refresh.as_str()),
            ("client_id", &account.id),
            ("client_secret", &account.secret),
        ]),
        false,
    )
    .await
    .map_err(|e| if e == "request" { "expired".into() } else { e })?;
    let access = auth["access_token"].as_str().ok_or("expired")?;
    if let Some(scopes) = auth["scope"].as_str() {
        if !SERVICES
            .iter()
            .any(|(key, scope)| op == *key && scopes.split_ascii_whitespace().any(|v| v == *scope))
        {
            return Err("scope".into());
        }
    }
    let get = |url: &str| client.get(url).bearer_auth(access);
    match op {
        "calendar" => {
            let now = chrono::Utc::now().to_rfc3339();
            let result = response(
                get("https://www.googleapis.com/calendar/v3/calendars/primary/events").query(&[
                    ("timeMin", now.as_str()),
                    ("maxResults", "10"),
                    ("singleEvents", "true"),
                    ("orderBy", "startTime"),
                    ("fields", "items(id,summary,start,end)"),
                ]),
                false,
            )
            .await?;
            Ok(json!({"items":result["items"]}))
        }
        "drive" => {
            let result = response(
                get("https://www.googleapis.com/drive/v3/files").query(&[
                    ("q", "trashed=false"),
                    ("pageSize", "10"),
                    ("orderBy", "modifiedTime desc"),
                    ("fields", "files(id,name,modifiedTime)"),
                ]),
                false,
            )
            .await?;
            Ok(json!({"items":result["files"]}))
        }
        "inbox" => {
            let result = response(
                get("https://gmail.googleapis.com/gmail/v1/users/me/messages")
                    .query(&[("labelIds", "INBOX"), ("maxResults", "5")]),
                false,
            )
            .await?;
            let mut rows = vec![];
            for msg in result["messages"].as_array().into_iter().flatten().take(5) {
                let id = msg["id"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric()))
                    .ok_or("request")?;
                let m = response(
                    get(&format!(
                        "https://gmail.googleapis.com/gmail/v1/users/me/messages/{id}"
                    ))
                    .query(&[
                        ("format", "metadata"),
                        ("metadataHeaders", "From"),
                        ("metadataHeaders", "Subject"),
                        ("fields", "payload(headers)"),
                    ]),
                    false,
                )
                .await?;
                rows.push(json!({"headers":m["payload"]["headers"]}));
            }
            Ok(json!({"items":rows}))
        }
        "send" => {
            let raw = send.ok_or("message")?;
            let sent = response(
                client
                    .post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
                    .bearer_auth(access)
                    .json(&json!({"raw":raw})),
                true,
            )
            .await?;
            Ok(json!({"sent":sent["id"].as_str().ok_or("uncertain")?}))
        }
        _ => Err("scope".into()),
    }
}

#[tauri::command]
pub async fn google_workspace(window: tauri::WebviewWindow, cmd: Value) -> Result<Value> {
    if window.label() != "main" {
        return Err("window".into());
    }
    let _guard = LOCK.try_lock().map_err(|_| "busy")?;
    let current: Option<Account> = secure("read", vec![])
        .await
        .map(|v| v.map(|s| serde_json::from_slice(&s).map_err(|_| "vault")))?
        .transpose()?;
    let op = cmd["op"].as_str().unwrap_or("");
    if op == "status" {
        return Ok(current
            .as_ref()
            .map(Account::public)
            .unwrap_or_else(|| json!({})));
    }
    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "network")?;
    if op == "connect" && current.is_none() {
        let account = connect(&client, &cmd).await?;
        if secure("save", serde_json::to_vec(&account).map_err(|_| "vault")?)
            .await
            .is_err()
        {
            let _ = client
                .post("https://oauth2.googleapis.com/revoke")
                .form(&[("token", &account.refresh)])
                .send()
                .await;
            return Err("vault".into());
        }
        return Ok(account.public());
    }
    let account = current.ok_or("expired")?;
    if op == "revoke" && cmd["email"] == account.email {
        secure("delete", vec![]).await?;
        let remote = client
            .post("https://oauth2.googleapis.com/revoke")
            .form(&[("token", &account.refresh)])
            .send()
            .await
            .is_ok_and(|r| r.status().is_success());
        return Ok(json!({"revoked":remote}));
    }
    execute(&client, &account, &cmd).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn callback_state_dan_izin_parsial() {
        assert_eq!(
            callback("GET /?code=a%2Bb&state=x HTTP/1.1", "x").unwrap(),
            "a+b"
        );
        for line in [
            "GET /?code=a HTTP/1.1",
            "GET /?code=a&state=y HTTP/1.1",
            "GET /?state=x&state=y&code=a HTTP/1.1",
            "GET /?state=x&error=access_denied HTTP/1.1",
        ] {
            assert!(callback(line, "x").is_err());
        }
        let wanted = scopes(&json!({"grants":["calendar","send"]})).unwrap();
        assert_eq!(wanted.len(), 3);
        assert_eq!(granted(&wanted,"https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/drive.file"),vec!["send"]);
        assert!(scopes(&json!({"grants":["all"]})).is_err());
        assert_eq!(random().unwrap().len(), 43);
    }
    #[test]
    fn gmail_header_dan_kredensial_privat() {
        let mut cmd = json!({"to":"user@example.invalid","subject":"Informasi","body":"isi"});
        let (raw, _) = message("sender@example.invalid", &cmd).unwrap();
        assert!(String::from_utf8(URL_SAFE_NO_PAD.decode(raw).unwrap())
            .unwrap()
            .contains("\r\nTo: user@example.invalid\r\n"));
        cmd["subject"] = json!("Tanya\r\nBcc: b@example.invalid");
        assert!(message("sender@example.invalid", &cmd).is_err());
        let account = Account {
            email: "user@example.invalid".into(),
            grants: vec!["drive".into()],
            id: "client".into(),
            secret: "private".into(),
            refresh: "token".into(),
        };
        assert_eq!(
            account.public(),
            json!({"email":"user@example.invalid","grants":["drive"]})
        );
    }
}
