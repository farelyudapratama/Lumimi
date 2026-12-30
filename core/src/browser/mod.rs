//! browser/ — Control plane browser agent (Edge/Chrome via CDP). Meluncurkan
//! browser dengan remote-debugging,
//! menghubungkan CDP, dan menyediakan open/navigate/inspect/click/type/
//! screenshot dengan kebijakan URL (policy) + snapshot AX ber-ref.
//!
//! Satu instance global (single browser terkontrol). Verifikasi butuh browser
//! sungguhan — lihat manual-test checklist.

pub mod cdp;
pub mod policy;
pub mod snapshot;

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use base64::Engine;
use serde_json::{json, Value};
use tokio::sync::Mutex;

use cdp::CdpClient;
use policy::{inspect_browser_url, OriginGrants, UrlDecision};
use snapshot::{format_inspect, normalize_ax_tree, RefErr, SnapshotStore};

// ── Discovery (Windows Edge/Chrome) ─────────────────────────────────────────
#[cfg(windows)]
fn edge_candidates() -> Vec<String> {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let mut c = Vec::new();
    if !local.is_empty() {
        c.push(format!("{local}\\Microsoft\\Edge\\Application\\msedge.exe"));
    }
    c.push("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe".into());
    c.push("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe".into());
    c
}

#[cfg(windows)]
fn chrome_candidates() -> Vec<String> {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let mut c = Vec::new();
    if !local.is_empty() {
        c.push(format!("{local}\\Google\\Chrome\\Application\\chrome.exe"));
    }
    c.push("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe".into());
    c.push("C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe".into());
    c
}

/// Deteksi browser default Windows (ProgId di registry, dibaca via reg.exe —
/// tanpa dep baru). Some("chrome"/"edge") bila default-nya Chromium yang bisa
/// dikendalikan CDP; None bila lain (Firefox/dst) atau reg gagal (non-Windows).
#[cfg(windows)]
fn windows_default_chromium() -> Option<&'static str> {
    let out = std::process::Command::new("reg")
        .args(["query", r"HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice", "/v", "Progid"])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
    if text.contains("chromehtml") {
        Some("chrome")
    } else if text.contains("msedgehtm") {
        Some("edge")
    } else {
        None
    }
}

/// Kandidat exe sesuai pref ("auto"|"edge"|"chrome"). "auto" menaruh browser
/// default Windows di depan bila Edge/Chrome, selain itu urutan lama
/// Edge → Chrome (Edge praktis selalu ada di Windows).
#[cfg(windows)]
fn chromium_candidates(pref: &str) -> Vec<String> {
    let (edge, chrome) = (edge_candidates(), chrome_candidates());
    match pref {
        "edge" => edge,
        "chrome" => chrome,
        _ if windows_default_chromium() == Some("chrome") => {
            let mut c = chrome;
            c.extend(edge);
            c
        }
        _ => {
            let mut c = edge;
            c.extend(chrome);
            c
        }
    }
}

#[cfg(not(windows))]
fn chromium_candidates(pref: &str) -> Vec<String> {
    let names: &[&str] = match pref {
        "edge" => &["microsoft-edge-stable", "microsoft-edge"],
        "chrome" => &["google-chrome-stable", "google-chrome"],
        "chromium" => &["chromium", "chromium-browser"],
        _ => &["chromium", "chromium-browser", "google-chrome-stable", "google-chrome", "microsoft-edge-stable", "microsoft-edge"],
    };
    names.iter().map(|n| n.to_string()).collect()
}

#[cfg(unix)]
fn executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.is_absolute() && path.metadata().map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0).unwrap_or(false)
}

#[cfg(unix)]
fn resolve_unix(pref: &str, override_path: Option<PathBuf>, dirs: &[PathBuf]) -> Option<String> {
    // Override eksplisit tidak pernah dieksekusi sebagai command shell; tolak
    // Firefox dan nama engine yang tidak dikenal. Override salah tidak fallback
    // diam-diam ke browser lain.
    if let Some(p) = override_path {
        let value = p.to_str()?.to_string();
        let kind = engine_of(&Some(value.clone()))?;
        return (executable(&p) && (pref == "auto" || pref == kind)).then_some(value);
    }
    chromium_candidates(pref).iter()
        .flat_map(|n| dirs.iter().filter(|d| d.is_absolute()).map(move |d| d.join(n)))
        .find(|p| executable(p)).and_then(|p| p.into_os_string().into_string().ok())
}

pub fn find_chromium(pref: &str) -> Option<String> {
    #[cfg(windows)]
    {
        if pref == "chromium" { return None; }
        chromium_candidates(pref).into_iter().find(|f| Path::new(f).is_file())
    }
    #[cfg(unix)]
    {
        let dirs = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default();
        let dirs = dirs.into_iter().chain(["/usr/bin", "/usr/local/bin", "/opt/google/chrome", "/opt/microsoft/msedge", "/snap/bin"].into_iter().map(PathBuf::from)).collect::<Vec<_>>();
        resolve_unix(pref, std::env::var_os("LUMIMI_BROWSER_EXECUTABLE").map(PathBuf::from), &dirs)
    }
    #[cfg(not(any(windows, unix)))]
    None
}

fn config_path(root: &Path) -> PathBuf {
    root.join("data").join("config.json")
}

/// Pref engine dari config (`browser.engine`); nilai tak dikenal → "auto".
fn engine_pref_from_config(root: &Path) -> String {
    let cfg = crate::config::load(&config_path(root));
    let e = cfg
        .get("browser")
        .and_then(|b| b.get("engine"))
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .trim()
        .to_lowercase();
    if matches!(e.as_str(), "auto" | "edge" | "chrome" | "chromium") { e } else { "auto".to_string() }
}

// ── Deteksi captcha (advisory: berhenti + serahkan ke user, BUKAN dipecahkan) ──
/// Marker pada haystack lowercase (url+title+teks AX) → nama kind.
const CAPTCHA_MARKERS: &[(&str, &str)] = &[
    ("recaptcha", "reCAPTCHA"),
    ("hcaptcha", "hCaptcha"),
    ("challenges.cloudflare.com", "Cloudflare"),
    ("just a moment", "Cloudflare"),
    ("verify you are human", "Cloudflare"),
    ("verify you're human", "Cloudflare"),
    ("checking your browser", "Cloudflare"),
    ("attention required", "Cloudflare"),
];

/// Instruksi untuk agent saat captcha terdeteksi: berhenti & serahkan ke user.
const CAPTCHA_HINT: &str = "Captcha terdeteksi di halaman ini. JANGAN mencoba menyelesaikannya (klik/otomasi tidak akan lolos dan melanggar aturan situs). Berhenti, beri tahu user untuk menyelesaikan captcha secara manual di jendela browser yang terbuka, lalu tunggu konfirmasi user sebelum melanjutkan.";

/// Instruksi saat halaman login terdeteksi: kredensial HANYA boleh diisi user.
const LOGIN_HINT: &str = "Halaman login terdeteksi. JANGAN mencoba mengisi password/OTP/kode verifikasi (tool type menolak field rahasia, dan kredensial hanya boleh diisi user). Minta user mengisi kredensial LANGSUNG di jendela browser yang terbuka; tugas akan dijeda sampai user menekan lanjut, lalu periksa ulang halaman dan lanjutkan dari state sekarang. Bila tugas tidak butuh login, lanjutkan tanpa login.";

/// Google MENOLAK login dari browser terkontrol otomatis ("This browser or
/// app may not be secure") — kebijakan keamanan Google, BUKAN bug di sini.
/// Jelaskan jujur; JANGAN mengulang klik sign-in atau mengakali deteksi.
const GOOGLE_BLOCKED_HINT: &str = "Google memblokir sign-in dari browser yang dikendalikan otomatis (halaman 'Couldn't sign you in / This browser or app may not be secure'). Ini kebijakan keamanan Google, bukan kesalahan konfigurasi. JANGAN mengulang klik sign-in dan JANGAN mencoba mengakali deteksi. Alternatif yang jujur: (1) lanjutkan bagian tugas yang tidak butuh login, (2) sarankan user memakai akun/situs lain, atau (3) laporkan keterbatasan ini dengan jelas ke user.";

/// Deteksi captcha dari sinyal halaman yang nyata: URL (host widget/challenge),
/// judul, dan nama node widget (iframe/checkbox/tombol). Kata "captcha" di
/// teks biasa (mis. "protected by reCAPTCHA" di footer form login) TIDAK
/// dihitung. Advisory: hanya jeda untuk user, tidak pernah dipecahkan.
pub fn detect_captcha(url: &str, title: &str, widgets: &[String]) -> Option<&'static str> {
    let u = url.to_lowercase();
    let t = title.to_lowercase();
    for (m, kind) in [
        ("google.com/recaptcha", "reCAPTCHA"),
        ("hcaptcha.com", "hCaptcha"),
        ("challenges.cloudflare.com", "Cloudflare"),
    ] {
        if u.contains(m) {
            return Some(kind);
        }
    }
    for (m, kind) in [
        ("just a moment", "Cloudflare"),
        ("attention required", "Cloudflare"),
        ("verify you are human", "Cloudflare"),
        ("verify you're human", "Cloudflare"),
    ] {
        if t.contains(m) {
            return Some(kind);
        }
    }
    for w in widgets {
        let w = w.to_lowercase();
        for (m, kind) in CAPTCHA_MARKERS {
            if w.contains(m) {
                return Some(kind);
            }
        }
    }
    None
}

/// Deteksi halaman LOGIN (bukan captcha): URL auth yang kuat, atau field
/// password + sinyal judul/URL. Return "google_blocked" bila halaman adalah
/// penolakan sign-in Google (kebijakan anti-automation), "login" bila
/// halaman autentikasi biasa, None bila bukan. Advisory — pemicu jeda
/// human-in-the-loop, bukan penghalang navigasi.
pub fn detect_login(url: &str, title: &str, has_password_field: bool) -> Option<&'static str> {
    let u = url.to_lowercase();
    let t = title.to_lowercase();
    if u.contains("signin/rejected") || t.contains("couldn't sign you in") || t.contains("may not be secure") {
        return Some("google_blocked");
    }
    let auth_url = [
        "/login", "/signin", "/sign-in", "/signon", "/authenticate", "/auth/",
        "accounts.", "sso.", "login.", "signin.", "account login", "/session/new",
    ].iter().any(|m| u.contains(m));
    let auth_title = ["sign in", "sign-in", "signin", "log in", "login", "masuk"].iter().any(|m| t.contains(m));
    if auth_url || (has_password_field && auth_title) {
        return Some("login");
    }
    None
}

fn engine_of(exe: &Option<String>) -> Option<&'static str> {
    let name = exe.as_deref()?.rsplit(['/', '\\']).next()?.to_lowercase();
    if matches!(name.as_str(), "msedge.exe" | "msedge" | "microsoft-edge" | "microsoft-edge-stable") {
        Some("edge")
    } else if matches!(name.as_str(), "chromium" | "chromium-browser") {
        Some("chromium")
    } else if matches!(name.as_str(), "chrome.exe" | "chrome" | "google-chrome" | "google-chrome-stable") {
        Some("chrome")
    } else {
        None
    }
}

// ── Manager ─────────────────────────────────────────────────────────────────
#[derive(Default)]
pub struct BrowserManager {
    executable: Option<String>,
    engine_pref: Option<String>, // None = belum dimuat dari config
    captcha: Option<String>,     // kind captcha di halaman aktif (advisory)
    login: Option<&'static str>, // "login" | "google_blocked" (advisory, dari inspect)
    profile_dir: Option<PathBuf>,
    root: Option<PathBuf>,       // akar app — disimpan utk re-launch otomatis
    launched: bool,              // pernah diluncurkan & BELUM ditutup sengaja
    client: Option<CdpClient>,
    process: Option<std::process::Child>,
    /// Port DevTools (dari DevToolsActivePort saat launch) — dipakai tab mgmt.
    devtools_port: Option<u32>,
    /// Target CDP aktif (page) — dasar "tab aktif" untuk browser_tabs.
    active_target_id: Option<String>,
    url: String,
    title: String,
    can_back: bool,
    can_forward: bool,
    last_error: Option<String>,
    current_snapshot_id: Option<String>,
    grants: OriginGrants,
    snapshots: SnapshotStore,
}

fn mgr() -> &'static Mutex<BrowserManager> {
    static M: OnceLock<Mutex<BrowserManager>> = OnceLock::new();
    M.get_or_init(|| Mutex::new(BrowserManager::default()))
}

const SPAWN_ARGS: &[&str] = &[
    "--remote-debugging-port=0",
    "--remote-debugging-address=127.0.0.1",
    "--no-first-run",
    "--no-default-browser-check",
    "--disk-cache-size=33554432",
    "--media-cache-size=16777216",
    "--disable-session-crashed-bubble",
    "--new-window",
    "about:blank",
];

impl BrowserManager {
    /// Pastikan engine_pref terisi (dari config, sekali per proses) dan
    /// executable cocok dengannya. Dipanggil dari jalur yang punya root.
    fn resolve_executable(&mut self, root: &Path) {
        self.root = Some(root.to_path_buf());
        if self.engine_pref.is_none() {
            self.engine_pref = Some(engine_pref_from_config(root));
        }
        if self.executable.is_none() {
            let pref = self.engine_pref.clone().unwrap_or_else(|| "auto".into());
            self.executable = find_chromium(&pref);
        }
    }

    fn connected(&self) -> bool {
        self.client.as_ref().map(|c| !c.is_closed()).unwrap_or(false)
    }

    fn origin_granted(&self) -> bool {
        url::Url::parse(&self.url).ok().map(|u| self.grants.has(&u.origin().unicode_serialization())).unwrap_or(false)
    }

    fn status_value(&self) -> Value {
        let mut v = json!({
            "available": self.executable.is_some(),
            "running": self.process.is_some(),
            "connected": self.connected(),
            "engine": engine_of(&self.executable),
            "enginePref": self.engine_pref.clone().unwrap_or_else(|| "auto".into()),
            "captcha": self.captcha,
            "url": self.url,
            "title": self.title,
            "canBack": self.can_back,
            "canForward": self.can_forward,
            "originGranted": self.origin_granted(),
        });
        if let Some(e) = &self.last_error {
            v["error"] = json!(e);
        }
        v
    }

    fn require_client(&self) -> Result<&CdpClient, String> {
        match &self.client {
            Some(c) if !c.is_closed() => Ok(c),
            _ => Err("browser belum terbuka atau CDP terputus".into()),
        }
    }

    fn reset(&mut self, error: Option<String>) {
        if let Some(mut p) = self.process.take() {
            let _ = p.kill();
            let _ = p.wait();
        }
        self.client = None;
        self.devtools_port = None;
        self.active_target_id = None;
        self.url.clear();
        self.title.clear();
        self.can_back = false;
        self.can_forward = false;
        self.current_snapshot_id = None;
        self.captcha = None;
        self.login = None;
        self.snapshots.clear();
        self.last_error = error;
    }

    /// Proses browser sudah exit (jendela ditutup user dari luar)? Bila iya,
    /// bangkainya direap (state direset) dan return true.
    fn reap_if_dead(&mut self) -> bool {
        let dead = matches!(self.process.as_mut().map(|p| p.try_wait()), Some(Ok(Some(_))));
        if dead {
            self.reset(Some("browser ditutup dari luar — dibuka ulang otomatis".into()));
        }
        dead
    }

    /// Pastikan client CDP siap dipakai tool: bila proses mati, LUNCURKAN
    /// ULANG otomatis (pakai root tersimpan) — task agent tidak menggantung
    /// sampai CDP timeout hanya karena user menutup jendela browser.
    async fn ensure_alive(&mut self) -> Result<&CdpClient, String> {
        // Dua bentuk "jendela ditutup dari luar": bangkai proses masih terpasang
        // (reap di sini) atau sudah direap jalur lain (status()/polling) — yang
        // membedakannya dari tutup-SENGAJA (close/set_engine, launched=false)
        // adalah flag `launched`. Tutup sengaja tidak dibuka ulang.
        let reaped = self.reap_if_dead();
        // WebSocket dapat putus tanpa proses Chromium ikut mati. Jangan
        // membiarkan client tertutup menggantung tool atau menyisakan proses
        // lama pada percobaan launch berikutnya.
        let orphaned = !reaped && self.launched && !self.connected();
        if (reaped || orphaned) && self.launched {
            let root = self
                .root
                .clone()
                .ok_or_else(|| "browser ditutup dari luar dan root belum diketahui".to_string())?;
            self.launch(&root).await?;
        }
        match &self.client {
            Some(c) if !c.is_closed() => Ok(c),
            _ => Err("browser belum terbuka atau CDP terputus".into()),
        }
    }

    async fn launch(&mut self, root: &Path) -> Result<(), String> {
        // Hanya proses milik manager ini yang dihentikan/reap. Khusus CDP
        // disconnected tapi proses masih hidup, jangan overwrite Child dan
        // meninggalkan browser/profil lama. Preserve grants dan engine pref.
        self.reset(None);
        let result = self.launch_inner(root).await;
        if let Err(error) = &result {
            self.reset(Some(error.clone()));
            self.launched = false;
        }
        result
    }

    async fn launch_inner(&mut self, root: &Path) -> Result<(), String> {
        self.resolve_executable(root);
        let exe = self.executable.clone().ok_or("Browser Chromium kompatibel tidak ditemukan")?;
        let profile = root.join("data").join("browser").join("profile");
        std::fs::create_dir_all(&profile).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(profile.join("DevToolsActivePort"));
        self.profile_dir = Some(profile.clone());

        let mut args: Vec<String> = vec![format!("--user-data-dir={}", profile.display())];
        args.extend(SPAWN_ARGS.iter().map(|s| s.to_string()));
        let child = std::process::Command::new(&exe)
            .args(&args)
            .spawn()
            .map_err(|e| format!("gagal meluncurkan browser: {e}"))?;
        self.process = Some(child);
        self.launched = true;

        // Tunggu DevToolsActivePort (baris 1 = port).
        let port = match self.wait_devtools_port(&profile).await {
            Ok(p) => p,
            Err(e) => { self.reset(Some(e.clone())); self.launched = false; return Err(e); }
        };
        self.devtools_port = Some(port);
        let list_url = format!("http://127.0.0.1:{port}/json/list");
        let client = reqwest::Client::builder().no_proxy().build().map_err(|e| e.to_string())?;
        let targets: Vec<Value> = match client.get(&list_url).timeout(std::time::Duration::from_secs(5)).send().await {
            Ok(r) => r.json().await.map_err(|e| format!("daftar target CDP gagal: {e}"))?,
            Err(e) => {
                self.reset(Some(format!("daftar target CDP gagal: {e}")));
                return Err(format!("daftar target CDP gagal: {e}"));
            }
        };
        let target = choose_page_target(&targets);
        self.active_target_id = target.and_then(|t| t.get("id").and_then(|v| v.as_str())).map(String::from);
        let ws_url = match target.and_then(|t| t.get("webSocketDebuggerUrl").and_then(|v| v.as_str())) {
            Some(u) => u.to_string(),
            None => {
                self.reset(Some("target page CDP tidak ditemukan".into()));
                return Err("target page CDP tidak ditemukan".into());
            }
        };
        let cdp = match CdpClient::connect(&ws_url).await {
            Ok(c) => c,
            Err(e) => {
                self.reset(Some(e.clone()));
                return Err(e);
            }
        };
        let t_url = target.and_then(|t| t.get("url").and_then(|v| v.as_str())).unwrap_or("");
        self.url = if t_url == "about:blank" { String::new() } else { t_url.to_string() };
        self.title = target.and_then(|t| t.get("title").and_then(|v| v.as_str())).unwrap_or("").to_string();
        for m in ["Page.enable", "Runtime.enable", "Accessibility.enable", "DOM.enable"] {
            let _ = cdp.send(m, json!({}), 10_000).await;
        }
        self.client = Some(cdp);
        self.refresh_history().await;
        self.last_error = None;
        Ok(())
    }

    async fn wait_devtools_port(&mut self, profile: &Path) -> Result<u32, String> {
        let file = profile.join("DevToolsActivePort");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(12);
        while std::time::Instant::now() < deadline {
            if let Some(p) = self.process.as_mut() {
                if let Ok(Some(_)) = p.try_wait() {
                    return Err("proses browser berhenti sebelum CDP siap".into());
                }
            }
            if let Ok(txt) = std::fs::read_to_string(&file) {
                if let Some(line) = txt.lines().next() {
                    if let Ok(port) = line.trim().parse::<u32>() {
                        if port > 0 && port <= 65_535 {
                            return Ok(port);
                        }
                    }
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(75)).await;
        }
        Err("timeout menunggu DevToolsActivePort".into())
    }

    async fn authorize(&self, raw: &str) -> Result<UrlDecision, String> {
        let d = inspect_browser_url(raw).await;
        if !d.ok {
            return Err(d.error.unwrap_or_else(|| "URL tidak diizinkan".into()));
        }
        gate_privat(&d, &self.grants)?;
        Ok(d)
    }

    async fn navigate_authorized(&mut self, normalized: &str) -> Result<(), String> {
        let checked = inspect_browser_url(normalized).await;
        if !checked.ok || checked.url.is_none() {
            return Err(checked.error.unwrap_or_else(|| "URL tidak diizinkan".into()));
        }
        if checked.url.as_deref() != Some(normalized) {
            return Err("URL berubah saat pemeriksaan ulang".into());
        }
        gate_privat(&checked, &self.grants)?;
        let url = checked.url.clone().unwrap();
        let result = self.require_client()?.send("Page.navigate", json!({ "url": url }), 10_000).await?;
        if let Some(err) = result.get("errorText").and_then(|v| v.as_str()) {
            if !err.is_empty() {
                let host = url::Url::parse(&url).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default();
                return Err(jelaskan_error_navigasi(err, &host));
            }
        }
        self.url = url;
        self.title.clear();
        self.current_snapshot_id = None;
        self.captcha = None;
        self.login = None;
        let loader = result["loaderId"].as_str();
        for delay in [100,350,1000] {
            tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
            if let Ok(page) = self.observation().await {
                if loader.map_or(page["url"] == normalized, |id|page["loader"]==id) && page["ready"]==true {
                    return Ok(());
                }
            }
        }
        Err("Perlu diperiksa. Halaman tujuan belum dapat dikonfirmasi, jangan ulangi navigasi otomatis.".into())
    }

    // Dunia terisolasi mencegah getter buatan halaman menggantikan pemeriksaan.
    async fn world(&self) -> Result<(i64,Value),String> {
        let c=self.require_client()?;
        let tree=c.send("Page.getFrameTree",json!({}),3000).await?;
        let frame=&tree["frameTree"]["frame"];
        let w=c.send("Page.createIsolatedWorld",json!({"frameId":frame["id"],"worldName":"lumimi.verify"}),3000).await?;
        Ok((w["executionContextId"].as_i64().ok_or("Konteks verifikasi tidak tersedia")?,frame.clone()))
    }

    async fn observation(&mut self) -> Result<Value,String> {
        self.verify_current_page().await?;
        let (context,frame)=self.world().await?;
        if !frame["url"].as_str().is_some_and(|s|s==self.url && web_origin(s).is_some()) {
            return Err("Halaman berubah saat pemeriksaan".into());
        }
        let r=self.require_client()?.send("Runtime.evaluate",json!({
            "contextId":context,"returnByValue":true,"expression":r#"(()=>{
                const b=document.body;
                if(!b)return null;
                const labels=[...b.querySelectorAll('h1,h2,h3,dialog[open],[role=dialog],[role=alert]')]
                    .filter(e=>e.getClientRects().length).slice(0,32).map(e=>e.innerText?.slice(0,128));
                const state=[...b.querySelectorAll(':checked,[aria-expanded=true],[aria-selected=true],[aria-pressed=true],details[open]')]
                    .slice(0,128).map(e=>[e.id,e.localName,e.getAttribute('aria-label')]);
                return {ready:document.readyState!=='loading' && !!b.childElementCount,hidden:document.hidden,
                    labels,state,content:b.innerText.slice(0,4096)};
            })()"#
        }),3000).await?;
        let mut out=r["result"]["value"].clone();
        if !out.is_object() {return Err("Halaman belum tersedia".into());}
        out["url"]=frame["url"].clone();
        out["loader"]=frame["loaderId"].clone();
        Ok(out)
    }

    async fn check_change(&mut self, before:Value, expected:Option<&str>)->Result<(),String>{
        self.current_snapshot_id=None;
        for delay in [120,350,800] {
            tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
            if let Ok(after)=self.observation().await {
                if verified_effect(&before,&after,expected) {return Ok(());}
            }
        }
        Err("Perlu diperiksa. Aksi telah dikirim tanpa perubahan halaman yang terverifikasi. Jangan ulangi otomatis.".into())
    }

    // Chrome dapat membuang event mouse ketika tab tersembunyi. Tentukan
    // satu metode di awal, jangan pernah menyusulkan klik kedua saat hasil
    // metode pertama tidak diketahui.
    async fn check_node(&self, backend:i64, point:Option<(f64,f64)>, typed:Option<&str>)->Result<NodeCheck,String>{
        let (context,_)=self.world().await?;
        let c=self.require_client()?;
        let resolved=c.send("DOM.resolveNode",json!({"backendNodeId":backend,"executionContextId":context}),3000).await?;
        let object=resolved["object"]["objectId"].as_str().ok_or("Target tidak tersedia")?;
        let call=c.send("Runtime.callFunctionOn",json!({
            "objectId":object,"returnByValue":true,
            "arguments":[{"value":point},{"value":typed}],
            "functionDeclaration":r#"function(point,typed){
                if(!this.isConnected || this.matches(':disabled,[aria-disabled=true]'))return false;
                if(point) {
                    if(!this.contains(document.elementFromPoint(...point)) || this.closest('[inert],[aria-disabled=true]'))return false;
                    if(!document.hidden)return true;
                    if(!this.matches('button,summary,input[type=button],input[type=submit],input[type=checkbox],input[type=radio]'))return "hidden";
                    HTMLElement.prototype.click.call(this);
                    return "activated";
                }
                if(this!==document.activeElement || this.readOnly ||
                    !this.matches('textarea,input:not([type]),input[type=text],input[type=search],input[type=url],input[type=email],[contenteditable=true]'))return false;
                if(/password|one-time-code|passcode|otp|secret|token|cc-|sandi/i.test([this.autocomplete,this.name,this.id,this.placeholder].join(' ')))return false;
                if(typed===null)return true;
                const v=this.value??this.innerText;
                const end=this.selectionEnd??v.length;
                return v.slice(end-typed.length,end)===typed;
            }"#
        }),3000).await;
        let _=c.send("Runtime.releaseObject",json!({"objectId":object}),1000).await;
        let reply=call?;
        let result=&reply["result"]["value"];
        if result=="activated" && point.is_some() {Ok(NodeCheck::Activated)}
        else if result=="hidden" {Err("Tab tersembunyi. Tampilkan tab sebelum mengklik target ini.".into())}
        else if result==true {Ok(NodeCheck::Ready)}
        else if typed.is_some() {Err("Perlu diperiksa. Isi kolom tidak cocok, Enter dibatalkan. Jangan ketik ulang otomatis.".into())}
        else {Err("Target tertutup, sensitif, atau kehilangan fokus. Periksa halaman lagi.".into())}
    }

    async fn verify_current_page(&mut self) -> Result<(), String> {
        let tree = self.require_client()?.send("Page.getFrameTree", json!({}), 10_000).await?;
        let live = tree.get("frameTree").and_then(|f| f.get("frame")).and_then(|f| f.get("url")).and_then(|v| v.as_str()).unwrap_or(&self.url).to_string();
        if live.is_empty() || live == "about:blank" {
            return Ok(());
        }
        // Origin sama sudah diotorisasi saat navigasi. Lewati resolve
        // DNS ulang di setiap inspect/click/type — dulu tiap verifikasi
        // me-resolve ulang, dan DNS yang sempat gagal dilaporkan salah
        // sebagai "origin tidak diizinkan" (false alarm "browser tidak aman").
        if web_origin(&live).is_some_and(|o| Some(o) == web_origin(&self.url)) {
            if live != self.url {
                self.url = live;
                self.current_snapshot_id = None;
                self.captcha = None;
                self.login = None;
            }
            return Ok(());
        }
        if !live.starts_with("http://") && !live.starts_with("https://") {
            // chrome-error://chromewebdata dkk. — bukan halaman web biasa.
            self.current_snapshot_id = None;
            return Err(format!(
                "halaman aktif bukan halaman web normal ({live}) — navigasi kemungkinan gagal, ulangi browser_navigate dengan URL yang benar"
            ));
        }
        let d = inspect_browser_url(&live).await;
        if !d.ok {
            self.current_snapshot_id = None;
            return Err(format!(
                "halaman aktif pindah ke \"{live}\" tapi tidak bisa diverifikasi: {}",
                d.error.unwrap_or_default()
            ));
        }
        if let Err(e) = gate_privat(&d, &self.grants) {
            self.current_snapshot_id = None;
            return Err(e);
        }
        if live != self.url {
            self.url = d.url.unwrap_or(live);
            self.current_snapshot_id = None;
            self.captcha = None;
            self.login = None;
        }
        Ok(())
    }

    async fn refresh_history(&mut self) {
        if self.require_client().is_err() {
            return;
        }
        if let Ok(h) = self.require_client().unwrap().send("Page.getNavigationHistory", json!({}), 10_000).await {
            self.apply_history(&h);
        }
        self.read_title().await;
    }

    fn apply_history(&mut self, h: &Value) {
        let idx = h.get("currentIndex").and_then(|v| v.as_i64()).unwrap_or(-1);
        let entries = h.get("entries").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        self.can_back = idx > 0;
        self.can_forward = idx >= 0 && (idx as usize) < entries.len().saturating_sub(1);
        if idx >= 0 {
            if let Some(cur) = entries.get(idx as usize) {
                if let Some(u) = cur.get("url").and_then(|v| v.as_str()) {
                    if u != "about:blank" {
                        self.url = u.to_string();
                    }
                }
                if let Some(t) = cur.get("title").and_then(|v| v.as_str()) {
                    if !t.is_empty() {
                        self.title = t.to_string();
                    }
                }
            }
        }
    }

    async fn read_title(&mut self) {
        if let Ok(c) = self.require_client() {
            if let Ok(r) = c.send("Runtime.evaluate", json!({ "expression": "document.title", "returnByValue": true, "silent": true }), 10_000).await {
                if let Some(t) = r.get("result").and_then(|v| v.get("value")).and_then(|v| v.as_str()) {
                    self.title = t.to_string();
                }
            }
        }
    }

    async fn dispatch_point(&self, x: f64, y: f64) -> Result<(), String> {
        let c = self.require_client()?;
        c.send("Input.dispatchMouseEvent", json!({ "type": "mouseMoved", "x": x, "y": y }), 10_000).await?;
        c.send("Input.dispatchMouseEvent", json!({ "type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1 }), 10_000).await?;
        c.send("Input.dispatchMouseEvent", json!({ "type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1 }), 10_000).await?;
        Ok(())
    }
}

/// Gerbang origin privat: tanpa grant → error yang menyebut origin DAN
/// langkah berikutnya. Pesan lama ("memerlukan persetujuan user") bikin
/// LLM mengarang "browser tidak aman" tanpa tahu harus apa.
fn gate_privat(d: &UrlDecision, grants: &OriginGrants) -> Result<(), String> {
    if d.private_network {
        if let Some(o) = &d.origin {
            if !grants.has(o) {
                return Err(format!(
                    "origin privat {o} butuh persetujuan user — bila user setuju, panggil browser_grant_private dengan origin \"{o}\"; kalau tidak, pakai URL publik"
                ));
            }
        }
    }
    Ok(())
}

fn web_origin(raw: &str) -> Option<url::Origin> {
    url::Url::parse(raw).ok().filter(|u| matches!(u.scheme(), "http" | "https")).map(|u| u.origin())
}

/// Terjemahkan errorText CDP jadi penyebab yang jujur & singkat. Kode mentah
/// dipertahankan dalam kurung supaya jejak aslinya tak hilang — parafrase
/// kosong dari LLM ("ga ada internet"/"tidak aman") lahir dari pesan error
/// yang tidak menjelaskan apa-apa.
fn jelaskan_error_navigasi(error_text: &str, host: &str) -> String {
    let e = error_text;
    let alasan = if e.contains("ERR_NAME_NOT_RESOLVED") {
        format!("DNS gagal men-resolve \"{host}\" — koneksi internet/DNS kemungkinan sedang gangguan")
    } else if e.contains("ERR_INTERNET_DISCONNECTED") {
        "komputer sedang tidak terhubung ke internet".to_string()
    } else if e.contains("ERR_CONNECTION_TIMED_OUT") || e.contains("ERR_TIMED_OUT") {
        format!("server \"{host}\" tidak merespons (timeout)")
    } else if e.contains("ERR_CONNECTION_REFUSED") {
        format!("server \"{host}\" menolak koneksi")
    } else if e.contains("ERR_CONNECTION_RESET") || e.contains("ERR_CONNECTION_CLOSED") {
        "koneksi direset di tengah jalan".to_string()
    } else if e.contains("ERR_CERT") || e.contains("SSL") || e.contains("TLS") {
        "sertifikat keamanan situs tidak valid — browser menolak membukanya".to_string()
    } else if e.contains("ERR_BLOCKED_BY") {
        "permintaan diblokir (oleh situs atau client)".to_string()
    } else if e.contains("ERR_ABORTED") {
        "navigasi dibatalkan (mungkin oleh redirect atau halaman itu sendiri)".to_string()
    } else {
        "gagal memuat halaman".to_string()
    };
    format!("navigasi gagal: {alasan} [{e}]")
}

fn choose_page_target(targets: &[Value]) -> Option<&Value> {
    let pages: Vec<&Value> = targets.iter().filter(|t| t.get("type").and_then(|v| v.as_str()) == Some("page") && t.get("webSocketDebuggerUrl").and_then(|v| v.as_str()).is_some()).collect();
    pages.iter().find(|t| t.get("url").and_then(|v| v.as_str()) == Some("about:blank")).copied().or_else(|| pages.first().copied())
}

impl BrowserManager {
    /// Hubungkan ulang CDP ke target page tertentu (perpindahan tab aktif).
    async fn connect_target(&mut self, target: &Value) -> Result<(), String> {
        let ws_url = target
            .get("webSocketDebuggerUrl")
            .and_then(|v| v.as_str())
            .ok_or("target tanpa webSocketDebuggerUrl")?
            .to_string();
        if let Some(old) = self.client.take() {
            old.close().await;
        }
        let cdp = CdpClient::connect(&ws_url).await?;
        for m in ["Page.enable", "Runtime.enable", "Accessibility.enable", "DOM.enable"] {
            let _ = cdp.send(m, json!({}), 10_000).await;
        }
        self.active_target_id = target.get("id").and_then(|v| v.as_str()).map(String::from);
        self.url = target.get("url").and_then(|v| v.as_str()).unwrap_or("").trim_start_matches("about:blank").to_string();
        self.title = target.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
        self.current_snapshot_id = None;
        self.captcha = None;
        self.login = None;
        self.client = Some(cdp);
        self.refresh_history().await;
        Ok(())
    }
}

/// Daftar target page (tab) dari endpoint HTTP DevTools.
async fn page_targets(port: u32) -> Result<Vec<Value>, String> {
    let client = reqwest::Client::new();
    let targets: Vec<Value> = client
        .get(format!("http://127.0.0.1:{port}/json/list"))
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| format!("daftar target CDP gagal: {e}"))?
        .json()
        .await
        .map_err(|e| format!("daftar target CDP bukan JSON: {e}"))?;
    Ok(targets
        .into_iter()
        .filter(|t| t.get("type").and_then(|v| v.as_str()) == Some("page") && t.get("webSocketDebuggerUrl").and_then(|v| v.as_str()).is_some())
        .collect())
}

/// browser_tabs {action, index} — kelola tab browser terkontrol (pola
/// Playwright MCP: primitive tab EKSPLISIT; snapshot selalu milik tab aktif).
pub async fn tabs(action: &str, index: Option<usize>) -> Result<Value, String> {
    let mut m = mgr().lock().await;
    let port = m.devtools_port.ok_or("browser belum terbuka")?;
    let mut targets = page_targets(port).await?;
    match action {
        "list" => {
            let active = m.active_target_id.clone();
            let rows: Vec<Value> = targets
                .iter()
                .enumerate()
                .map(|(i, t)| {
                    json!({
                        "index": i,
                        "id": t.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                        "url": t.get("url").and_then(|v| v.as_str()).unwrap_or(""),
                        "title": t.get("title").and_then(|v| v.as_str()).unwrap_or(""),
                        "active": t.get("id").and_then(|v| v.as_str()) == active.as_deref(),
                    })
                })
                .collect();
            Ok(json!({ "ok": true, "tabs": rows, "count": rows.len() }))
        }
        "new" => {
            let client = reqwest::Client::new();
            let t: Value = client
                .put(format!("http://127.0.0.1:{port}/json/new?about:blank"))
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await
                .map_err(|e| format!("gagal membuat tab: {e}"))?
                .json()
                .await
                .map_err(|e| format!("respon buat tab bukan JSON: {e}"))?;
            targets = page_targets(port).await?;
            let created_id = t.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let target = targets.iter().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(created_id.as_str())).cloned().ok_or("tab baru tidak ditemukan di daftar target")?;
            m.connect_target(&target).await?;
            Ok(m.status_value())
        }
        "select" => {
            let idx = index.ok_or("index wajib untuk select")?;
            let target = targets.get(idx).cloned().ok_or_else(|| format!("index tab {idx} di luar jangkauan (0..{})", targets.len()))?;
            m.connect_target(&target).await?;
            Ok(m.status_value())
        }
        "close" => {
            let idx = index.ok_or("index wajib untuk close")?;
            let target = targets.get(idx).cloned().ok_or_else(|| format!("index tab {idx} di luar jangkauan (0..{})", targets.len()))?;
            let id = target.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let was_active = m.active_target_id.as_deref() == Some(id.as_str());
            let client = reqwest::Client::new();
            let txt = client
                .get(format!("http://127.0.0.1:{port}/json/close/{id}"))
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await
                .map_err(|e| format!("gagal menutup tab: {e}"))?
                .text()
                .await
                .unwrap_or_default();
            let t = txt.to_lowercase();
            // Chrome modern menjawab "Target is closing" (HTTP 200) = sukses;
            // lama menjawab "Success is closing the target". Keduanya diterima.
            if !t.contains("success") && !t.contains("target is closing") {
                return Err(format!("gagal menutup tab {idx}: {txt}"));
            }
            if was_active {
                // Tab aktif ditutup → pindah ke tab page tersisa (bila ada).
                targets = page_targets(port).await?;
                if let Some(next) = targets.first().cloned() {
                    m.connect_target(&next).await?;
                } else {
                    m.reset(Some("semua tab ditutup".into()));
                    m.launched = false;
                }
            }
            Ok(m.status_value())
        }
        _ => Err("action harus list, new, select, atau close".into()),
    }
}

// Batas arsip bukti, tanpa menghapus berkas pengguna. Pratinjau tetap di RAM.
fn save_capture(dir: &Path, path: &Path, bytes: &[u8], limit: u64) -> std::io::Result<()> {
    use std::io::Write;
    let mut used = bytes.len() as u64;
    for entry in std::fs::read_dir(dir)? {
        used = used.saturating_add(entry?.metadata()?.len());
    }
    if used > limit {
        return Err(std::io::Error::other("Batas screenshot tercapai. Pindahkan bukti lama dari data/browser/screenshots."));
    }
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(bytes)
}

/// browser_screenshot — tangkap halaman aktif ke file (bukti visual + bahan
/// verifikasi). Return {ok, path, width, height, bytes}.
pub async fn screenshot_tool(root: &Path) -> Result<Value, String> {
    let (bytes, mime, w, h, ts) = screenshot("png", 90).await?;
    let ext = if mime == "image/jpeg" { "jpg" } else { "png" };
    let dir = root.join("data").join("browser").join("screenshots");
    std::fs::create_dir_all(&dir).map_err(|e| format!("gagal membuat folder screenshot: {e}"))?;
    let path = dir.join(format!("s_{ts}.{ext}"));
    static CAPTURE: Mutex<()> = Mutex::const_new(());
    let _guard = CAPTURE.lock().await;
    save_capture(&dir, &path, &bytes, 64 * 1024 * 1024).map_err(|e| format!("gagal menyimpan screenshot: {e}"))?;
    Ok(json!({
        "ok": true,
        "path": path.display().to_string(),
        "width": w,
        "height": h,
        "bytes": bytes.len(),
    }))
}

// ── API publik (dipakai handler lib.rs) ─────────────────────────────────────

pub async fn status(root: &Path) -> Value {
    let mut m = mgr().lock().await;
    // sinkron: bila proses sudah exit, reset.
    let dead = m.process.as_mut().map(|p| matches!(p.try_wait(), Ok(Some(_)))).unwrap_or(false);
    if dead {
        m.reset(Some("browser ditutup".into()));
    }
    m.resolve_executable(root);
    m.status_value()
}

/// Set pref engine (`auto`|`edge`|`chrome`), simpan ke config, lalu tutup
/// browser yang sedang jalan agar buka berikutnya memakai engine baru.
pub async fn set_engine(root: &Path, pref: &str) -> Result<Value, String> {
    let p = pref.trim().to_lowercase();
    if !matches!(p.as_str(), "auto" | "edge" | "chrome" | "chromium") {
        return Err("engine harus auto, edge, chrome, atau chromium".into());
    }
    crate::config::save_browser(&config_path(root), &json!({ "engine": p }))
        .map_err(|e| format!("gagal menyimpan: {e}"))?;
    let mut m = mgr().lock().await;
    m.engine_pref = Some(p.clone());
    m.executable = find_chromium(&p);
    if m.process.is_some() || m.connected() {
        shutdown(&mut m).await;
    }
    Ok(m.status_value())
}

pub async fn grant_private_origin(raw_origin: &str) -> Result<String, String> {
    let u = url::Url::parse(raw_origin).map_err(|_| "origin tidak valid".to_string())?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return Err("origin grant harus http/https".into());
    }
    if !u.username().is_empty() || u.password().is_some() || u.path() != "/" || u.query().is_some() || u.fragment().is_some() {
        return Err("grant harus berupa origin tanpa path/credential".into());
    }
    let d = inspect_browser_url(&u.origin().unicode_serialization()).await;
    if !d.ok || d.origin.is_none() {
        return Err(d.error.unwrap_or_else(|| "origin tidak valid".into()));
    }
    if !d.private_network {
        return Err("grant hanya untuk origin privat".into());
    }
    let origin = d.origin.unwrap();
    mgr().lock().await.grants.grant(&origin);
    Ok(origin)
}

pub async fn open(root: &Path, raw_url: &str, allow_private: bool) -> Result<Value, String> {
    // allowPrivate: grant origin privat dulu bila diminta.
    if allow_private {
        let d = inspect_browser_url(raw_url).await;
        if !d.ok || d.origin.is_none() {
            return Err(d.error.unwrap_or_else(|| "URL tidak valid".into()));
        }
        if !d.private_network {
            return Err("allowPrivate hanya untuk origin privat".into());
        }
        mgr().lock().await.grants.grant(d.origin.as_deref().unwrap());
    }
    let mut m = mgr().lock().await;
    if m.require_client().is_err() {
        m.launch(root).await?;
    }
    // URL kosong = luncurkan browser di halaman kosong bawaan; tujuan tugas
    // datang lewat browser_navigate, bukan tebakan situs.
    if raw_url.trim().is_empty() {
        return Ok(m.status_value());
    }
    let decision = m.authorize(raw_url).await?;
    let url = decision.url.ok_or("URL tidak valid")?;
    m.navigate_authorized(&url).await?;
    Ok(m.status_value())
}

/// Jalur tool browser: pastikan browser hidup sebelum perintah apa pun.
/// Dipanggil dari `agent_exec` — user menutup jendela browser bukan alasan
/// task menggantung; browser dibuka ulang dan tool jalan Normal.
pub async fn ensure_alive(root: &Path) -> Result<(), String> {
    let mut m = mgr().lock().await;
    m.resolve_executable(root);
    m.ensure_alive().await.map(|_| ())
}

pub async fn navigate(raw_url: &str) -> Result<Value, String> {
    let mut m = mgr().lock().await;
    m.ensure_alive().await?;
    m.require_client()?;
    let decision = m.authorize(raw_url).await?;
    let url = decision.url.ok_or("URL tidak valid")?;
    m.navigate_authorized(&url).await?;
    Ok(m.status_value())
}

pub async fn history(action: &str) -> Result<(), String> {
    let mut m = mgr().lock().await;
    match action {
        "back" | "forward" => {
            let h = m.require_client()?.send("Page.getNavigationHistory", json!({}), 10_000).await?;
            m.apply_history(&h);
            let idx = h.get("currentIndex").and_then(|v| v.as_i64()).unwrap_or(-1);
            let entries = h.get("entries").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let target_idx = if action == "back" { idx - 1 } else { idx + 1 };
            let entry = if target_idx >= 0 { entries.get(target_idx as usize) } else { None };
            let eid = entry.and_then(|e| e.get("id")).and_then(|v| v.as_i64()).ok_or_else(|| format!("tidak ada riwayat {action}"))?;
            let raw=entry.and_then(|e|e["url"].as_str()).ok_or("Alamat riwayat tidak tersedia")?;
            m.authorize(raw).await?;
            m.require_client()?.send("Page.navigateToHistoryEntry", json!({ "entryId": eid }), 10_000).await?;
            m.current_snapshot_id = None;
            m.captcha = None;
            for delay in [100,350,1000] {
                tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                if let Ok(page)=m.observation().await {
                    let history=m.require_client()?.send("Page.getNavigationHistory", json!({}),3000).await?;
                    if history["currentIndex"]==target_idx && page["ready"]==true && page["url"]==raw{return Ok(());}
                }
            }
            Err("Perlu diperiksa. Riwayat halaman tidak dapat dikonfirmasi".into())
        }
        "reload" => {
            let before=m.observation().await?;
            m.require_client()?.send("Page.reload", json!({ "ignoreCache": false }), 10_000).await?;
            m.current_snapshot_id = None;
            m.captcha = None;
            for delay in [100,350,1000] {
                tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                if let Ok(page)=m.observation().await{
                    if page["loader"]!=before["loader"] && page["ready"]==true{return Ok(());}
                }
            }
            Err("Perlu diperiksa. Muat ulang tidak dapat dikonfirmasi".into())
        }
        _ => Err("action harus back, forward, atau reload".into()),
    }
}

pub async fn inspect(cursor: usize, max_chars: usize, snapshot_id: Option<&str>) -> Result<Value, String> {
    let mut m = mgr().lock().await;
    if let Some(sid) = snapshot_id {
        let snap = m.snapshots.get(sid).map_err(|e| e.message().to_string())?;
        return Ok(format_inspect(&snap, cursor, max_chars));
    }
    m.require_client()?;
    m.verify_current_page().await?;
    m.read_title().await;
    let (url, title) = (m.url.clone(), m.title.clone());
    let result = m.require_client()?.send("Accessibility.getFullAXTree", json!({ "depth": -1 }), 15_000).await?;
    let nodes = result.get("nodes").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let snap = normalize_ax_tree(&nodes, &url, &title);
    let sid = snap.snapshot_id.clone();
    // Deteksi captcha dari url, judul, dan nama node widget; hasil disimpan
    // utk status & tool.
    let widgets: Vec<String> = snap
        .nodes
        .iter()
        .filter(|n| matches!(n.role.as_str(), "Iframe" | "iframe" | "checkbox"))
        .flat_map(|n| [n.name.clone(), n.description.clone().unwrap_or_default()])
        .collect();
    let kind = detect_captcha(&snap.url, &snap.title, &widgets);
    m.captcha = kind.map(|s| s.to_string());
    // Deteksi halaman login/MFA: field password di AX tree + URL/judul auth.
    let has_password = snap.nodes.iter().any(|n| n.sensitive);
    let lkind = detect_login(&snap.url, &snap.title, has_password);
    m.login = lkind;
    let mut out = format_inspect(&snap, cursor, max_chars);
    if let Some(k) = kind {
        out["captcha"] = json!(k);
        out["captchaHint"] = json!(CAPTCHA_HINT);
    }
    if let Some(lk) = lkind {
        out["login"] = json!(lk);
        out["loginHint"] = json!(if lk == "google_blocked" { GOOGLE_BLOCKED_HINT } else { LOGIN_HINT });
    }
    m.snapshots.put(snap);
    m.current_snapshot_id = Some(sid);
    Ok(out)
}

fn resolve_node(m: &mut BrowserManager, snapshot_id: &str, ref_id: &str) -> Result<snapshot::AxNode, String> {
    let cur = m.current_snapshot_id.clone();
    match &cur {
        None => return Err("inspect halaman sebelum memakai ref".into()),
        Some(c) if c != snapshot_id => return Err("snapshot browser sudah stale setelah navigasi/inspect baru".into()),
        _ => {}
    }
    let url = m.url.clone();
    m.snapshots.resolve(ref_id, Some(snapshot_id), Some(&url)).map_err(|e: RefErr| e.message().to_string())
}

#[derive(Debug,PartialEq)]
enum NodeCheck { Ready, Activated }

fn verified_effect(before:&Value,after:&Value,expected:Option<&str>)->bool{
    if !observed_change(before,after){return false;}
    let Some(text)=expected else{return true;};
    let appears=|page:&Value|page["content"].as_str().is_some_and(|v|v.contains(text))
      || page["labels"].as_array().into_iter().flatten().any(|v|v.as_str().is_some_and(|label|label.contains(text)));
    !text.trim().is_empty() && !appears(before) && appears(after)
}

fn observed_change(before:&Value,after:&Value)->bool {
    after["ready"]==true && ["url","loader","labels","state","content"].iter().any(|&key|before[key]!=after[key])
}

pub async fn click(snapshot_id: &str, ref_id: &str,expected:Option<&str>) -> Result<(), String> {
    if expected.is_some_and(|text|text.trim().is_empty()||text.len()>256){return Err("Teks verifikasi tidak valid".into());}
    let mut m = mgr().lock().await;
    m.require_client()?;
    m.verify_current_page().await?;
    let node = resolve_node(&mut m, snapshot_id, ref_id)?;
    let backend = node.backend_dom_node_id.ok_or("elemen tidak punya target DOM")?;
    m.require_client()?.send("DOM.scrollIntoViewIfNeeded", json!({"backendNodeId":backend}), 10_000).await?;
    let model = m.require_client()?.send("DOM.getBoxModel", json!({ "backendNodeId": backend }), 10_000).await?;
    let quad = model.get("model").and_then(|mm| mm.get("border").or_else(|| mm.get("content"))).and_then(|v| v.as_array()).cloned().unwrap_or_default();
    if quad.len() < 8 {
        return Err("elemen tidak terlihat atau tidak punya box".into());
    }
    let g = |i: usize| quad[i].as_f64().unwrap_or(0.0);
    let x = (g(0) + g(2) + g(4) + g(6)) / 4.0;
    let y = (g(1) + g(3) + g(5) + g(7)) / 4.0;
    let before=m.observation().await?;
    if expected.is_some_and(|s|before["content"].as_str().is_some_and(|v|v.contains(s))){
        return Err("Teks tujuan sudah ada sebelum klik. Periksa halaman dahulu.".into());
    }
    match m.check_node(backend,Some((x,y)),None).await? {
        NodeCheck::Ready => m.dispatch_point(x, y).await?,
        NodeCheck::Activated => {}
    }
    m.check_change(before,expected).await
}

pub async fn click_point(nx: f64, ny: f64) -> Result<(), String> {
    let mut m = mgr().lock().await;
    m.require_client()?;
    m.verify_current_page().await?;
    if !(0.0..=1.0).contains(&nx) || !(0.0..=1.0).contains(&ny) {
        return Err("koordinat preview harus antara 0 dan 1".into());
    }
    let layout = m.require_client()?.send("Page.getLayoutMetrics", json!({}), 10_000).await?;
    let vp = layout.get("cssLayoutViewport");
    let w = vp.and_then(|v| v.get("clientWidth")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let h = vp.and_then(|v| v.get("clientHeight")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    if w <= 0.0 || h <= 0.0 {
        return Err("ukuran viewport browser tidak tersedia".into());
    }
    let before=m.observation().await?;
    if before["hidden"]==true {return Err("Tampilkan tab browser sebelum mengklik koordinat.".into());}
    m.dispatch_point(nx * w, ny * h).await?;
    m.check_change(before,None).await
}

pub async fn type_text(snapshot_id: &str, ref_id: &str, value: &str, press_enter: bool) -> Result<(), String> {
    let mut m = mgr().lock().await;
    m.require_client()?;
    m.verify_current_page().await?;
    let node = resolve_node(&mut m, snapshot_id, ref_id)?;
    if node.sensitive {
        return Err("pengisian password/rahasia tidak diizinkan".into());
    }
    let backend = node.backend_dom_node_id.ok_or("elemen tidak punya target DOM")?;
    let c = m.require_client()?;
    c.send("DOM.focus", json!({ "backendNodeId": backend }), 10_000).await?;
    m.check_node(backend,None,None).await?;
    c.send("Input.insertText", json!({ "text": value }), 10_000).await?;
    m.current_snapshot_id=None;
    m.check_node(backend,None,Some(value)).await?;
    if press_enter {
        let before=m.observation().await?;
        m.check_node(backend,None,Some(value)).await?;
        let c=m.require_client()?;
        c.send("Input.dispatchKeyEvent", json!({ "type": "keyDown", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13 }), 10_000).await?;
        c.send("Input.dispatchKeyEvent", json!({ "type": "keyUp", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13 }), 10_000).await?;
        return m.check_change(before,None).await;
    }
    Ok(())
}

/// Return (bytes, mime, width, height, ts).
pub async fn screenshot(format: &str, quality: u8) -> Result<(Vec<u8>, &'static str, i64, i64, i64), String> {
    let mut m = mgr().lock().await;
    m.require_client()?;
    m.verify_current_page().await?;
    let jpeg = format == "jpeg";
    let mut params = json!({ "format": if jpeg { "jpeg" } else { "png" }, "fromSurface": true });
    if jpeg {
        params["quality"] = json!(quality.min(100));
    }
    let result = m.require_client()?.send("Page.captureScreenshot", params, 15_000).await?;
    let data = result.get("data").and_then(|v| v.as_str()).ok_or("screenshot kosong")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let layout = m.require_client()?.send("Page.getLayoutMetrics", json!({}), 10_000).await.unwrap_or(json!({}));
    let vp = layout.get("cssLayoutViewport");
    let w = vp.and_then(|v| v.get("clientWidth")).and_then(|v| v.as_f64()).unwrap_or(0.0).round() as i64;
    let h = vp.and_then(|v| v.get("clientHeight")).and_then(|v| v.as_f64()).unwrap_or(0.0).round() as i64;
    let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    Ok((bytes, if jpeg { "image/jpeg" } else { "image/png" }, w, h, ts))
}

/// Jalankan ekspresi JS di halaman aktif (Runtime.evaluate, returnByValue +
/// awaitPromise). Return objek `result` CDP (nilai di `.value`); error JS
/// jadi Err. Dipakai jalur motion-vision untuk mengendalikan halaman harness.
pub async fn evaluate(expression: &str) -> Result<Value, String> {
    let m = mgr().lock().await;
    let result = m.require_client()?.send(
        "Runtime.evaluate",
        json!({ "expression": expression, "returnByValue": true, "awaitPromise": true, "silent": true }),
        60_000,
    ).await?;
    if let Some(desc) = result.pointer("/exceptionDetails/exception/description").and_then(|v| v.as_str()) {
        return Err(format!("JS error: {desc}"));
    }
    if let Some(desc) = result.pointer("/exceptionDetails/text").and_then(|v| v.as_str()) {
        return Err(format!("JS error: {desc}"));
    }
    Ok(result.get("result").cloned().unwrap_or(Value::Null))
}

pub async fn focus() -> bool {
    let m = mgr().lock().await;
    let pid = match m.process.as_ref().map(|p| p.id()) {
        Some(pid) => pid,
        None => return false,
    };
    if !cfg!(windows) {
        return false;
    }
    drop(m);
    let cmd = format!(
        "$p=Get-Process -Id {pid} -ErrorAction Stop;Add-Type -Name W -Namespace P -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);';if($p.MainWindowHandle -eq 0){{exit 2}}; if([P.W]::SetForegroundWindow($p.MainWindowHandle)){{exit 0}}else{{exit 3}}"
    );
    std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &cmd])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// Matikan browser terkontrol (CDP + proses + grant sesi).
async fn shutdown(m: &mut BrowserManager) {
    if let Some(c) = m.client.take() {
        c.close().await;
    }
    m.reset(None);
    m.launched = false; // tutup sengaja — jangan di-auto-relaunch
    m.grants.revoke_all();
}

pub async fn close() {
    let mut m = mgr().lock().await;
    shutdown(&mut m).await;
}

/// {captcha, captchaHint} bila captcha masih terdeteksi di halaman aktif,
/// selain itu null — ditempelkan ke hasil tool click/type agar agent tidak
/// mencoba berinteraksi dengan captcha.
pub async fn captcha_note() -> Value {
    let m = mgr().lock().await;
    match &m.captcha {
        Some(k) => json!({ "captcha": k, "captchaHint": CAPTCHA_HINT }),
        None => Value::Null,
    }
}

/// {login, loginHint} bila halaman aktif adalah halaman login (atau penolakan
/// sign-in Google) — pemicu jeda human-in-the-loop di run_loop. Null bila bukan.
pub async fn login_note() -> Value {
    let m = mgr().lock().await;
    match m.login {
        Some("google_blocked") => json!({ "login": "google_blocked", "loginHint": GOOGLE_BLOCKED_HINT }),
        Some(_) => json!({ "login": "login", "loginHint": LOGIN_HINT }),
        None => Value::Null,
    }
}

// ── Jalur tool agent (dipanggil loop assistant) ─────────────────────────────
const DEFAULT_URL: &str = "";
const MAX_INSPECT_CHARS: usize = 3500;

/// Eksekusi tool browser_* dari loop agent. Return JSON string (atau ERROR: …).
pub async fn agent_exec(root: &Path, name: &str, args: &Value) -> String {
    // Browser ditutup user di tengah task → buka ulang otomatis sebelum
    // tool jalan. KHUSUS `browser_open`: justru tugasknya MEMBUKA browser
    // bila belum ada — guard di sini malah menutup pintunya (bug 2026-10-06:
    // "browser CDP terputus" setiap task). status/close juga tak butuh.
    if !matches!(name, "browser_status" | "browser_close" | "browser_open") {
        if let Err(e) = ensure_alive(root).await {
            return format!("ERROR: {e}");
        }
    }
    let sreq = |k: &str| -> Result<String, String> {
        let v = args.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
        if v.is_empty() { Err(format!("{k} wajib diisi")) } else { Ok(v) }
    };
    let out: Result<String, String> = match name {
        "browser_status" => Ok(status(root).await.to_string()),
        "browser_open" => {
            let url = args.get("url").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()).unwrap_or(DEFAULT_URL);
            open(root, url, false).await.map(|v| v.to_string())
        }
        "browser_navigate" => match sreq("url") {
            Ok(u) => navigate(&u).await.map(|v| v.to_string()),
            Err(e) => Err(e),
        },
        "browser_inspect" => {
            let cursor = args.get("cursor").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let max = args.get("maxChars").and_then(|v| v.as_u64()).map(|n| (n as usize).clamp(1, MAX_INSPECT_CHARS)).unwrap_or(MAX_INSPECT_CHARS);
            let sid = args.get("snapshotId").and_then(|v| v.as_str()).filter(|s| !s.is_empty());
            inspect(cursor, max, sid).await.map(|v| v.to_string())
        }
        "browser_click" => match (sreq("snapshotId"), sreq("ref")) {
            (Ok(s), Ok(r)) => {
                let note = captcha_note().await;
                click(&s, &r,args["expectedText"].as_str()).await.map(|_| {
                    let mut v = json!({ "ok": true, "snapshotId": s, "ref": r });
                    if let Some(k) = note.get("captcha") { v["captcha"] = k.clone(); v["captchaHint"] = note["captchaHint"].clone(); }
                    v.to_string()
                })
            }
            (Err(e), _) | (_, Err(e)) => Err(e),
        },
        "browser_type" => match (sreq("snapshotId"), sreq("ref")) {
            (Ok(s), Ok(r)) => {
                let text = args.get("text").and_then(|v| v.as_str()).unwrap_or("");
                let submit = args.get("submit").and_then(|v| v.as_bool()).unwrap_or(false);
                let note = captcha_note().await;
                type_text(&s, &r, text, submit).await.map(|_| {
                    let mut v = json!({ "ok": true, "snapshotId": s, "ref": r, "chars": text.chars().count(), "submit": submit });
                    if let Some(k) = note.get("captcha") { v["captcha"] = k.clone(); v["captchaHint"] = note["captchaHint"].clone(); }
                    v.to_string()
                })
            }
            (Err(e), _) | (_, Err(e)) => Err(e),
        },
        "browser_history" => match sreq("action") {
            Ok(a) => history(&a).await.map(|_| json!({ "ok": true, "action": a }).to_string()),
            Err(e) => Err(e),
        },
        "browser_close" => {
            close().await;
            Ok(json!({ "ok": true }).to_string())
        }
        "browser_screenshot" => screenshot_tool(root).await.map(|v| v.to_string()),
        "browser_tabs" => match sreq("action") {
            Ok(a) => {
                let index = args.get("index").and_then(|v| v.as_u64()).map(|n| n as usize);
                tabs(&a, index).await.map(|v| v.to_string())
            }
            Err(e) => Err(e),
        },
        "browser_grant_private" => match sreq("origin") {
            Ok(o) => grant_private_origin(&o).await.map(|origin| json!({ "ok": true, "origin": origin }).to_string()),
            Err(e) => Err(e),
        },
        other => Err(format!("tool browser tidak dikenal: {other}")),
    };
    match out {
        Ok(s) => s,
        Err(e) => if e.starts_with("ERROR") { e } else { format!("ERROR: {e}") },
    }
}

/// Redaksi arg publik untuk browser_type (jangan bocorkan teks ketikan).
pub fn public_args(name: &str, args: &Value) -> Value {
    if name == "browser_type" {
        return json!({
            "snapshotId": args.get("snapshotId").and_then(|v| v.as_str()).unwrap_or(""),
            "ref": args.get("ref").and_then(|v| v.as_str()).unwrap_or(""),
            "chars": args.get("text").and_then(|v| v.as_str()).map(|s| s.chars().count()).unwrap_or(0),
            "submit": args.get("submit").and_then(|v| v.as_bool()).unwrap_or(false),
        });
    }
    args.clone()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::browser::policy::normalize_browser_url;

    #[test]
    fn verifikasi_tidak_menerima_layar_tetap_atau_belum_siap() {
        let first=json!({"ready":true,"content":"sebelum"});
        assert!(!observed_change(&first,&first));
        let unrelated=json!({"ready":true,"content":"jam berubah 20:01"});
        assert!(!verified_effect(&first,&unrelated,Some("dikirim")));
        assert!(verified_effect(&first,&json!({"ready":true,"content":"pesan dikirim"}),Some("dikirim")));
        assert!(!verified_effect(&first,&json!({"ready":true,"content":"sebelum dan sesudah"}),Some("sebelum")));
        assert!(!observed_change(&first,&json!({"ready":false,"content":"sesudah"})));
        assert!(observed_change(&first,&json!({"ready":true,"content":"sesudah"})));
    }

    #[test]
    fn batas_arsip_tidak_menghapus_bukti() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let first = dir.join("s_1.png");
        save_capture(dir, &first, b"abc", 3).unwrap();
        assert!(save_capture(dir, &dir.join("s_2.png"), b"x", 3).is_err());
        assert!(save_capture(dir, &first, b"x", 10).is_err());
        assert_eq!(std::fs::read(&first).unwrap(), b"abc");
    }

    #[test]
    fn pilih_target_page() {
        let t = |typ: &str, url: &str, ws: bool| json!({
            "type": typ, "url": url,
            "webSocketDebuggerUrl": if ws { json!("ws://x") } else { Value::Null },
        });
        // tanpa kandidat page → None
        assert!(choose_page_target(&[t("other", "x", true)]).is_none());
        // page tanpa webSocketDebuggerUrl diabaikan
        assert!(choose_page_target(&[t("page", "about:blank", false)]).is_none());
        // about:blank menang walau datang belakangan
        let targets = vec![t("page", "https://a.test", true), t("page", "about:blank", true)];
        assert_eq!(choose_page_target(&targets).unwrap()["url"], "about:blank");
        // tanpa about:blank → page pertama
        let targets = vec![t("page", "https://a.test", true), t("page", "https://b.test", true)];
        assert_eq!(choose_page_target(&targets).unwrap()["url"], "https://a.test");
    }

    #[test]
    fn engine_dari_nama_exe() {
        assert_eq!(engine_of(&Some(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe".into())), Some("edge"));
        assert_eq!(engine_of(&Some("google-chrome-stable".into())), Some("chrome"));
        assert_eq!(engine_of(&Some("firefox".into())), None);
        assert_eq!(engine_of(&None), None);
    }

    #[test]
    fn kandidat_engine_sesuai_pref() {
        let edge = chromium_candidates("edge");
        assert!(!edge.is_empty());
        assert!(edge.iter().all(|p| p.to_lowercase().contains("edge")));
        let chrome = chromium_candidates("chrome");
        assert!(!chrome.is_empty());
        assert!(chrome.iter().all(|p| p.to_lowercase().contains("chrome")));
        // auto menyertakan kedua kelompok (urutan tergantung default Windows).
        let auto = chromium_candidates("auto");
        assert!(auto.iter().any(|p| p.to_lowercase().contains("edge")));
        assert!(auto.iter().any(|p| p.to_lowercase().contains("chrome")));
        #[cfg(windows)]
        assert_eq!(auto.len(), edge.len() + chrome.len());
        #[cfg(not(windows))]
        assert_eq!(auto.len(), edge.len() + chrome.len() + chromium_candidates("chromium").len());
        // pref tidak dikenal diperlakukan seperti auto.
        assert_eq!(chromium_candidates("aneh"), auto);
    }

    #[cfg(unix)]
    #[test]
    fn linux_discovery_executable_dan_override() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let chrome = tmp.path().join("google-chrome");
        let chromium = tmp.path().join("chromium");
        std::fs::write(&chrome, "fixture").unwrap();
        std::fs::write(&chromium, "fixture").unwrap();
        std::fs::set_permissions(&chrome, std::fs::Permissions::from_mode(0o700)).unwrap();
        let dirs = vec![tmp.path().to_path_buf()];
        assert_eq!(resolve_unix("auto", None, &dirs).as_deref(), chrome.to_str());
        assert!(resolve_unix("chromium", None, &dirs).is_none());
        std::fs::set_permissions(&chromium, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(resolve_unix("auto", None, &dirs).as_deref(), chromium.to_str());
        assert!(resolve_unix("edge", Some(chrome.clone()), &dirs).is_none());
        assert!(resolve_unix("auto", Some("chromium".into()), &dirs).is_none());
        assert_eq!(resolve_unix("auto", Some(chrome.clone()), &dirs).as_deref(), chrome.to_str());
        assert!(resolve_unix("auto", None, &[".".into()]).is_none());
    }

    #[test]
    fn deteksi_captcha_dari_sinyal_nyata() {
        let none: Vec<String> = vec![];
        // Teks biasa yang menyebut captcha di footer TIDAK dihitung.
        assert_eq!(detect_captcha("https://x.test/login", "Login", &[]), None);
        assert_eq!(detect_captcha("https://www.google.com/recaptcha/api2/anchor", "x", &none), Some("reCAPTCHA"));
        assert_eq!(detect_captcha("https://js.hcaptcha.com/1/api.js", "x", &none), Some("hCaptcha"));
        assert_eq!(detect_captcha("https://site.test/", "Just a moment...", &none), Some("Cloudflare"));
        assert_eq!(detect_captcha("https://site.test/", "x", &["Verify you are human".into()]), Some("Cloudflare"));
        assert_eq!(detect_captcha("https://site.test/", "x", &["reCAPTCHA challenge".into()]), Some("reCAPTCHA"));
    }

    #[test]
    fn deteksi_halaman_login_dan_blokir_google() {
        // URL auth kuat → login, walau tanpa field password terdeteksi.
        assert_eq!(detect_login("https://site.test/login", "Masuk", false), Some("login"));
        assert_eq!(detect_login("https://accounts.google.com/v3/signin/", "Sign in", false), Some("login"));
        // Field password TANPA sinyal URL/judul → bukan halaman login
        // (form ganti-password di halaman settings, dsb. tidak memicu).
        assert_eq!(detect_login("https://site.test/settings", "Pengaturan", true), None);
        // Field password + judul auth → login.
        assert_eq!(detect_login("https://site.test/akun", "Sign in to continue", true), Some("login"));
        // Halaman baru tanpa sinyal → None.
        assert_eq!(detect_login("https://site.test/", "Beranda", false), None);
        // Penolakan sign-in Google → kind khusus (dijelaskan jujur, bukan retry).
        assert_eq!(
            detect_login("https://accounts.google.com/v3/signin/rejected?continue=x", "Couldn't sign you in", false),
            Some("google_blocked")
        );
        assert_eq!(detect_login("https://x.test/", "This browser or app may not be secure", false), Some("google_blocked"));
    }

    #[test]
    fn gate_privat_menyebut_origin_dan_langkah() {
        let g = OriginGrants::default();
        let publik = normalize_browser_url("https://example.com");
        assert!(gate_privat(&publik, &g).is_ok());
        let privat = normalize_browser_url("http://192.168.1.5");
        let e = gate_privat(&privat, &g).unwrap_err();
        assert!(e.contains("192.168.1.5"), "{e}");
        assert!(e.contains("browser_grant_private"), "{e}");
        g.grant(privat.origin.as_deref().unwrap());
        assert!(gate_privat(&privat, &g).is_ok());
    }

    #[test]
    fn origin_harus_sama_termasuk_port_dan_protokol() {
        assert_eq!(web_origin("https://news.google.com/home?hl=id"), web_origin("https://news.google.com/"));
        assert_ne!(web_origin("http://192.168.1.5:8080/x"), web_origin("http://192.168.1.5/"));
        assert_ne!(web_origin("http://localhost/"), web_origin("https://localhost/"));
        assert!(web_origin("chrome-error://chromewebdata").is_none());
        assert!(web_origin("bukan url").is_none());
    }

    #[test]
    fn error_navigasi_diterjemahkan_jujur() {
        let m = jelaskan_error_navigasi("net::ERR_NAME_NOT_RESOLVED", "news.google.com");
        assert!(m.contains("DNS"), "{m}");
        assert!(m.contains("news.google.com"), "{m}");
        assert!(m.contains("[net::ERR_NAME_NOT_RESOLVED]"), "{m}");
        assert!(jelaskan_error_navigasi("net::ERR_INTERNET_DISCONNECTED", "x").contains("tidak terhubung"));
        assert!(jelaskan_error_navigasi("net::ERR_CONNECTION_TIMED_OUT", "x.test").contains("timeout"));
        assert!(jelaskan_error_navigasi("net::ERR_CERT_AUTHORITY_INVALID", "x").contains("sertifikat"));
        assert!(jelaskan_error_navigasi("net::ERR_ANEH_SEKALI", "x").contains("gagal memuat"));
    }

    #[test]
    fn pref_engine_dari_config() {
        let dir = std::env::temp_dir().join(format!("l2dbrpref-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data")).unwrap();
        let cfg = dir.join("data").join("config.json");
        std::fs::write(&cfg, r#"{"browser":{"engine":"chrome"}}"#).unwrap();
        assert_eq!(engine_pref_from_config(&dir), "chrome");
        std::fs::write(&cfg, r#"{"browser":{"engine":"firefox"}}"#).unwrap();
        assert_eq!(engine_pref_from_config(&dir), "auto");
        std::fs::remove_file(&cfg).unwrap();
        assert_eq!(engine_pref_from_config(&dir), "auto");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn arg_publik_meredaksi_teks_ketikan() {
        // kontrak kartu approval: browser_type TIDAK pernah membocorkan teks.
        let red = public_args("browser_type", &json!({ "snapshotId": "s1", "ref": "r2", "text": "rahasia!", "submit": true }));
        assert_eq!(red, json!({ "snapshotId": "s1", "ref": "r2", "chars": 8, "submit": true }));
        assert!(red.get("text").is_none());
        // tool lain lolos utuh
        assert_eq!(public_args("browser_click", &json!({ "ref": "r1" })), json!({ "ref": "r1" }));
    }

    // Bantu: spawn proses pendek yang sudah exit (lintas platform minim).
    fn spawn_exited_child() -> std::process::Child {
        let mut c = if cfg!(windows) {
            std::process::Command::new("cmd").args(["/c", "exit 0"]).spawn().expect("spawn")
        } else {
            std::process::Command::new("true").spawn().expect("spawn")
        };
        let _ = c.wait();
        c
    }

    #[tokio::test]
    async fn proses_mati_direap_state_direset() {
        let mut m = BrowserManager::default();
        m.process = Some(spawn_exited_child());
        assert!(m.reap_if_dead(), "proses exit → direap");
        assert!(m.process.is_none(), "bangkai dibuang");
        assert_eq!(
            m.last_error.as_deref(),
            Some("browser ditutup dari luar — dibuka ulang otomatis")
        );
        // reap kedua: tak ada bangkai → false.
        assert!(!m.reap_if_dead());
    }

    #[tokio::test]
    async fn proses_hidup_tidak_direap() {
        let mut m = BrowserManager::default();
        let child = if cfg!(windows) {
            std::process::Command::new("cmd").args(["/c", "timeout /t 30"]).spawn().expect("spawn")
        } else {
            std::process::Command::new("sleep").arg("30").spawn().expect("spawn")
        };
        m.process = Some(child);
        assert!(!m.reap_if_dead(), "proses hidup → tidak direap");
        assert!(m.process.is_some());
        if let Some(p) = m.process.as_mut() {
            let _ = p.kill();
            let _ = p.wait();
        }
    }

    #[tokio::test]
    async fn ensure_alive_tanpa_browser_tanpa_root_tetap_error_jelas() {
        let mut m = BrowserManager::default();
        let err = match m.ensure_alive().await {
            Err(e) => e,
            Ok(_) => panic!("tanpa browser harusnya error"),
        };
        assert!(err.contains("browser belum terbuka"), "malah: {err}");
    }

    #[tokio::test]
    async fn orphan_sudah_direap_tetap_dicoba_relaunch() {
        // Skenario: status() mereap bangkai lebih dulu (process=None) — flag
        // `launched` membedakannya dari "belum pernah buka". Jangan spawn
        // browser asli di unit test: executable palsu → gagal di spawn dengan
        // pesan "gagal meluncurkan", BUKAN "belum terbuka" (bukti jalur
        // re-launch benar-benar dicoba).
        let root = std::env::temp_dir().join("wb-orphan-test");
        let mut m = BrowserManager::default();
        m.launched = true; // pernah jalan, kini process+client sudah direap
        m.root = Some(root.clone());
        m.executable = Some("Z:/tidak-ada/browser-palsu.exe".into());
        let err = match m.ensure_alive().await {
            Err(e) => e,
            Ok(_) => panic!("exe palsu tidak mungkin berhasil launch"),
        };
        assert!(
            err.contains("gagal meluncurkan"),
            "harusnya sampai tahap spawn — malah: {err}"
        );
        let _ = std::fs::remove_dir_all(root);
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn launch_reaps_live_managed_child_before_failed_reconnect() {
        let root = tempfile::tempdir().unwrap();
        let child = std::process::Command::new("sleep")
            .arg("30")
            .spawn()
            .unwrap();
        let pid = child.id();
        let mut manager = BrowserManager::default();
        manager.process = Some(child);
        manager.launched = true;
        manager.executable = Some(
            root.path().join("missing-chromium").to_string_lossy().into_owned(),
        );
        assert!(manager.launch(root.path()).await.is_err());
        assert!(manager.process.is_none());
        assert!(!manager.launched);
        assert!(
            !std::path::Path::new(&format!("/proc/{pid}")).exists(),
            "the previous managed process must be killed and reaped"
        );
    }

    /// Jalur agent nyata: browser_open lewat agent_exec HARUS bisa membuka
    /// browser dari nol (guard ensure_alive TIDAK boleh menutup pintunya —
    /// bug 2026-10-06). Launch browser sungguhan → tandai #[ignore], jalankan
    /// manual: `cargo test -p live2d-core browser_open_via_agent -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn browser_open_via_agent_exec_dari_nol() {
        let root = std::env::temp_dir().join("wb-agent-open-test");
        std::fs::create_dir_all(&root).unwrap();
        let out = agent_exec(&root, "browser_open", &serde_json::json!({ "url": "http://example.com" })).await;
        assert!(!out.starts_with("ERROR"), "browser_open gagal: {out}");
        assert!(out.contains("\"running\":true"), "browser tidak jalan: {out}");
        let out2 = agent_exec(&root, "browser_close", &serde_json::json!({})).await;
        assert!(out2.contains("\"ok\":true"));
        let _ = std::fs::remove_dir_all(root);
    }

    /// Skenario nyata tool baru: screenshot menyimpan file; tabs new/select/
    /// close pindah koneksi CDP antar target. Jalankan manual:
    /// `cargo test -p live2d-core browser_tabs_screenshot -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn browser_tabs_screenshot_via_agent_exec() {
        // Root UNIK per run: profil browser sisa run sebelumnya membuat
        // Chrome baru langsung exit ("berhenti sebelum CDP siap").
        let root = std::env::temp_dir().join(format!("wb-tabs-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let open = agent_exec(&root, "browser_open", &serde_json::json!({})).await;
        assert!(!open.starts_with("ERROR"), "open: {open}");
        let nav = agent_exec(&root, "browser_navigate", &serde_json::json!({ "url": "https://example.com" })).await;
        assert!(!nav.starts_with("ERROR"), "nav: {nav}");
        tokio::time::sleep(std::time::Duration::from_secs(4)).await;
        // Screenshot → file tersimpan di data/browser/screenshots.
        let shot = agent_exec(&root, "browser_screenshot", &serde_json::json!({})).await;
        assert!(!shot.starts_with("ERROR"), "screenshot: {shot}");
        let v: serde_json::Value = serde_json::from_str(&shot).unwrap();
        assert!(std::path::Path::new(v["path"].as_str().unwrap()).exists(), "file screenshot ada: {shot}");
        assert!((v["bytes"].as_u64().unwrap_or(0)) > 1000, "png tak mungkin <1KB: {shot}");
        // Tabs: new → 2 tab, select 0, close 1 (aktif) → kembali ke sisa.
        let new = agent_exec(&root, "browser_tabs", &serde_json::json!({ "action": "new" })).await;
        assert!(!new.starts_with("ERROR"), "tabs new: {new}");
        let list: serde_json::Value = serde_json::from_str(&agent_exec(&root, "browser_tabs", &serde_json::json!({ "action": "list" })).await).unwrap();
        assert_eq!(list["count"], 2, "{list}");
        let sel = agent_exec(&root, "browser_tabs", &serde_json::json!({ "action": "select", "index": 0 })).await;
        assert!(!sel.starts_with("ERROR"), "select: {sel}");
        let close = agent_exec(&root, "browser_tabs", &serde_json::json!({ "action": "close", "index": 1 })).await;
        assert!(!close.starts_with("ERROR"), "close: {close}");
        let list2: serde_json::Value = serde_json::from_str(&agent_exec(&root, "browser_tabs", &serde_json::json!({ "action": "list" })).await).unwrap();
        assert_eq!(list2["count"], 1, "{list2}");
        let cl = agent_exec(&root, "browser_close", &serde_json::json!({})).await;
        assert!(cl.contains("\"ok\":true"));
        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn tutup_sengaja_tidak_autorelaunch() {
        // close()/set_engine (shutdown) menandai launched=false — navigate
        // setelahnya harus error "belum terbuka", bukan membuka ulang.
        let mut m = BrowserManager::default();
        m.launched = false;
        m.root = Some(std::env::temp_dir().join("wb-orphan-test"));
        let err = match m.ensure_alive().await {
            Err(e) => e,
            Ok(_) => panic!("tutup sengaja tidak boleh di-auto-relaunch"),
        };
        assert!(err.contains("belum terbuka"), "malah: {err}");
    }
}
