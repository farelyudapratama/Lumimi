//! Integrasi Linux opt-in. Tidak menyembunyikan main ke tray yang belum
//! terverifikasi; tidak meminta akses global input/foreground activity.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{io::Write, path::{Path, PathBuf}, sync::Mutex, time::{Duration, Instant}};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use tauri::{Manager, WebviewWindow, WebviewUrl, WebviewWindowBuilder};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(default)]
struct Prefs { notifications: bool }
static SAVE: Mutex<()> = Mutex::new(());

fn config_home(xdg: Option<PathBuf>, home: Option<PathBuf>) -> Option<PathBuf> {
    xdg.filter(|v| v.is_absolute()).or_else(|| home.filter(|v| v.is_absolute()).map(|p| p.join(".config")))
}

// Desktop Entry Exec memakai dua lapis escape (nilai string, lalu argumen).
// Tidak ada shell; persen literal harus digandakan sebelum ekspansi field code.
fn quote_arg(s: &str) -> Option<String> {
    if s.chars().any(char::is_control) { return None; }
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\\\\\"),
            '"' | '`' | '$' => { out.push_str("\\\\"); out.push(c); }
            '%' => out.push_str("%%"),
            _ => out.push(c),
        }
    }
    out.push('"');
    Some(out)
}

struct Startup { file: PathBuf, body: String }
impl Startup {
    fn new(base: &Path, paths: &live2d_core::paths::AppPaths, exe: &Path, appimage: bool) -> Option<Self> {
        let root = paths.root.to_str()?;
        let assets = paths.static_dir.to_str()?;
        let mut argv = vec!["LUMIMI_LAYOUT=installed".to_string(), format!("LUMIMI_APP_ROOT={root}")];
        // AppImage AppRun menghitung resource mount baru sendiri.
        if !appimage { argv.push(format!("LUMIMI_STATIC_DIR={assets}")); }
        argv.push(exe.to_str()?.to_string());
        let args = argv.iter().map(|s| quote_arg(s)).collect::<Option<Vec<_>>>()?.join(" ");
        let id = live2d_core::instance_token(paths);
        Some(Self {
            file: base.join("autostart").join(format!("{id}.desktop")),
            body: format!("[Desktop Entry]\nType=Application\nName=Lumimi\nExec=/usr/bin/env {args}\nTerminal=false\nX-Lumimi-Instance={id}\n"),
        })
    }
    fn owned(&self) -> bool {
        std::fs::symlink_metadata(&self.file).is_ok_and(|m| m.file_type().is_file())
          && std::fs::read_to_string(&self.file).is_ok_and(|s| s == self.body)
    }
    fn set(&self, on: bool) -> Result<(), String> {
        if on {
            if self.owned() { return Ok(()); }
            std::fs::create_dir_all(self.file.parent().ok_or("startup")?).map_err(|_| "startup")?;
            // Never overwrite another app, another installation, or symlink.
            let mut file = std::fs::OpenOptions::new().create_new(true).write(true).mode(0o600)
                .open(&self.file).map_err(|_| "startup")?;
            if file.write_all(self.body.as_bytes()).and_then(|_| file.sync_all()).is_err() {
                drop(file);
                let _ = std::fs::remove_file(&self.file);
                return Err("startup".into());
            }
        } else if self.owned() {
            std::fs::remove_file(&self.file).map_err(|_| "startup")?;
        } else if std::fs::symlink_metadata(&self.file).is_ok() {
            return Err("startup".into());
        }
        Ok(())
    }
}
fn startup(window: &WebviewWindow) -> Option<Startup> {
    let base = config_home(std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from), std::env::var_os("HOME").map(PathBuf::from))?;
    let image = std::env::var_os("APPIMAGE").map(PathBuf::from);
    let appimage = image.is_some();
    let exe = if let Some(p) = image {
        if !p.is_absolute() || !p.is_file() { return None; }
        p
    } else { std::env::current_exe().ok()? };
    Startup::new(&base, window.state::<live2d_core::paths::AppPaths>().inner(), &exe, appimage)
}
fn preferences(window: &WebviewWindow) -> PathBuf {
    window.state::<live2d_core::paths::AppPaths>().data_dir.join("desktop.json")
}
fn load(path: &Path) -> Prefs {
    std::fs::read(path).ok().and_then(|v| serde_json::from_slice(&v).ok()).unwrap_or_default()
}
fn memory_from(raw: &str) -> (u64, u64) {
    let bytes = |key: &str| raw.lines().find_map(|line| line.strip_prefix(key))
        .and_then(|line| {
            let mut fields = line.split_whitespace();
            let value = fields.next()?.parse::<u64>().ok()?;
            (fields.next()? == "kB").then_some(value.saturating_mul(1024))
        }).unwrap_or(0);
    (bytes("MemTotal:"), bytes("MemAvailable:"))
}
fn notification_exe() -> Option<PathBuf> {
    // No session bus: no claim that desktop notifications work.
    if std::env::var_os("DBUS_SESSION_BUS_ADDRESS").map_or(true, |v| v.is_empty()) { return None; }
    let dirs = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default();
    dirs.into_iter().chain([PathBuf::from("/usr/bin")]).filter(|p| p.is_absolute())
      .map(|p| p.join("notify-send"))
      .find(|p| p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0))
}
fn send_notification(exe: &Path, text: &str) -> bool {
    let Ok(mut p) = std::process::Command::new(exe)
        .args(["--app-name=Lumimi", "--", "Lumimi", text])
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null()).spawn() else { return false };
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        match p.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => break,
        }
    }
    let _ = p.kill();
    let _ = p.wait();
    false
}
fn capture(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("capture") {
        w.show()?;
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(app, "capture", WebviewUrl::App("capture.html".into()))
        .title("Lumimi").inner_size(460., 178.).min_inner_size(350., 160.)
        .center().build()?;
    Ok(())
}

#[tauri::command]
pub async fn desktop_control(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    if window.label() != "main" { return Err("desktop".into()); }
    let path = preferences(&window);
    let start = startup(&window);
    let notify_exe = notification_exe();
    match cmd["op"].as_str() {
        Some("save") => {
            let _lock = SAVE.lock().map_err(|_| "desktop")?;
            if cmd["prefs"]["tray"] == true || cmd["prefs"]["shortcuts"] == true {
                return Err("desktop unsupported".into());
            }
            let requested_notify = cmd["prefs"]["notifications"] == true;
            if requested_notify && notify_exe.is_none() { return Err("desktop unsupported".into()); }
            // Sesi tanpa bus tidak boleh menghapus preferensi yang sengaja
            // dipilih user di sesi desktop sebelumnya.
            let next = Prefs { notifications: if notify_exe.is_some() { requested_notify } else { load(&path).notifications } };
            let before = start.as_ref().is_some_and(Startup::owned);
            let requested = cmd["startup"] == true;
            if requested != before {
                start.as_ref().ok_or("startup")?.set(requested)?;
            }
            if let Err(e) = live2d_core::sheet::write_json_atomic(&path, &json!(next)) {
                if requested != before {
                    if let Some(s) = &start { let _ = s.set(before); }
                }
                return Err(e.to_string());
            }
        }
        Some("notify") => {
            if !load(&path).notifications { return Ok(json!(false)); }
            let Some(exe) = notify_exe else { return Ok(json!(false)); };
            let text = cmd["text"].as_str().unwrap_or("").chars().take(256).collect::<String>();
            let sent = tauri::async_runtime::spawn_blocking(move || send_notification(&exe, &text))
                .await.unwrap_or(false);
            return Ok(json!(sent));
        }
        Some("capture") => {
            capture(window.app_handle()).map_err(|e| e.to_string())?;
            return Ok(Value::Null);
        }
        Some("exit") => { window.app_handle().exit(0); return Ok(Value::Null); }
        Some("get") => {}
        _ => return Err("desktop".into()),
    }
    let (ram, available) = memory_from(&std::fs::read_to_string("/proc/meminfo").unwrap_or_default());
    Ok(json!({
        "supported": true, "platform": "linux",
        "capabilities": {"startup": start.is_some(), "tray": false, "shortcuts": false, "notifications": notify_exe.is_some()},
        "prefs": {"tray": false, "shortcuts": false, "notifications": load(&path).notifications && notify_exe.is_some()},
        "startup": start.as_ref().is_some_and(Startup::owned),
        "ram": ram, "available": available,
        "cores": std::thread::available_parallelism().map(usize::from).unwrap_or(1)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn memory_kb_dan_format_rusak() {
        assert_eq!(memory_from("MemTotal: 1024 kB\nMemAvailable: 512 kB\n"), (1048576,524288));
        assert_eq!(memory_from("MemTotal: nope kB\nMemAvailable: 10 MB\n"), (0,0));
    }
    #[test]
    fn xdg_dan_exec_escaping() {
        assert_eq!(config_home(Some("relative".into()), Some("/home/test".into())), Some("/home/test/.config".into()));
        assert_eq!(config_home(Some("/custom".into()), None), Some("/custom".into()));
        assert!(quote_arg("a\nb").is_none());
        assert_eq!(quote_arg("a b%").unwrap(), "\"a b%%\"");
        assert_eq!(quote_arg("a$b").unwrap(), "\"a\\\\$b\"");
    }
    #[test]
    fn notifikasi_process_gagal_aman_dan_timeout() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!send_notification(&dir.path().join("missing"), "fixture"));
        let exe = dir.path().join("notify-send");
        std::fs::write(&exe, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert!(!send_notification(&exe, "fixture"));
        std::fs::write(&exe, "#!/bin/sh\nexec /bin/sleep 10\n").unwrap();
        let start = Instant::now();
        assert!(!send_notification(&exe, "fixture"));
        assert!(start.elapsed() < Duration::from_secs(6));
    }
    #[test]
    fn appimage_autostart_tidak_menyimpan_mount_temporer() {
        let dir=tempfile::tempdir().unwrap();
        let paths=live2d_core::paths::AppPaths::from_roots("/home/test/data", "/tmp/.mount_Lumimi/static");
        let s=Startup::new(dir.path(), &paths, Path::new("/home/test/Lumimi.AppImage"), true).unwrap();
        assert!(s.body.contains("Lumimi.AppImage") && s.body.contains("LUMIMI_APP_ROOT"));
        assert!(!s.body.contains(".mount_Lumimi") && !s.body.contains("LUMIMI_STATIC_DIR"));
    }
    #[test]
    fn startup_hanya_entri_milik_instalasi_sendiri() {
        let dir = tempfile::tempdir().unwrap();
        let paths = live2d_core::paths::AppPaths::from_root(dir.path().join("app with space"));
        let s = Startup::new(dir.path(), &paths, Path::new("/opt/Lumimi"), false).unwrap();
        s.set(true).unwrap();
        assert!(s.owned());
        assert_eq!(std::fs::metadata(&s.file).unwrap().permissions().mode() & 0o777, 0o600);
        s.set(true).unwrap();
        s.set(false).unwrap();
        assert!(!s.file.exists());
        std::fs::write(&s.file, "other app").unwrap();
        assert!(s.set(true).is_err() && s.set(false).is_err());
        assert_eq!(std::fs::read_to_string(&s.file).unwrap(), "other app");
        std::fs::remove_file(&s.file).unwrap();
        std::os::unix::fs::symlink(dir.path().join("missing"), &s.file).unwrap();
        assert!(s.set(true).is_err() && s.set(false).is_err());
    }
}
