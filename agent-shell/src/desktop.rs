//! Integrasi khusus jendela utama. Preferensi ini tidak dapat diubah lewat HTTP.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    ptr::null_mut,
    sync::{Mutex, OnceLock},
};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
    UI::{Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
};
use winreg::{enums::*, RegKey};

const TRAY_EVENT: u32 = WM_APP + 304;
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const CHAT: i32 = 1131;
const NOTE: i32 = 1132;
static APP: OnceLock<AppHandle> = OnceLock::new();
static TASKBAR: OnceLock<u32> = OnceLock::new();
static SETTINGS: Mutex<Prefs> = Mutex::new(Prefs {
    tray: false,
    shortcuts: false,
    notifications: false,
});
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
#[serde(default)]
struct Prefs {
    tray: bool,
    shortcuts: bool,
    notifications: bool,
}

fn file(window: &WebviewWindow) -> PathBuf {
    window.state::<live2d_core::paths::AppPaths>()
        .data_dir
        .join("desktop.json")
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
fn fill(buf: &mut [u16], s: &str) {
    for (slot, ch) in buf.iter_mut().zip(s.encode_utf16()) {
        *slot = ch;
    }
    if let Some(last) = buf.last_mut() {
        *last = 0;
    }
}
fn startup_command() -> std::io::Result<String> {
    Ok(format!("\"{}\"", std::env::current_exe()?.display()))
}
fn startup() -> bool {
    let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(RUN) else {
        return false;
    };
    matches!((key.get_value::<String,_>("Lumimi"),startup_command()),(Ok(a),Ok(b)) if a==b)
}
fn set_startup(on: bool) -> Result<(), String> {
    if on == startup() {
        return Ok(());
    }
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(RUN)
        .map_err(|_| "startup")?;
    if on {
        let command = startup_command().map_err(|_| "startup")?;
        if key.get_raw_value("Lumimi").is_ok() {
            return Err("startup".into());
        }
        key.set_value("Lumimi", &command)
    } else {
        key.delete_value("Lumimi")
    }
    .map_err(|_| "startup".into())
}

fn icon(hwnd: HWND, action: u32, message: Option<&str>) -> bool {
    let mut data = NOTIFYICONDATAW::default();
    data.cbSize = std::mem::size_of_val(&data) as u32;
    data.hWnd = hwnd;
    data.uID = 1;
    data.uCallbackMessage = TRAY_EVENT;
    data.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
    fill(&mut data.szTip, "Lumimi");
    unsafe {
        data.hIcon = SendMessageW(hwnd, WM_GETICON, ICON_SMALL as usize, 0) as _;
        if data.hIcon.is_null() {
            data.hIcon = LoadIconW(null_mut(), IDI_APPLICATION);
        }
        if let Some(text) = message {
            data.uFlags = NIF_INFO;
            data.dwInfoFlags = NIIF_INFO;
            fill(&mut data.szInfoTitle, "Lumimi");
            fill(&mut data.szInfo, text);
        }
        Shell_NotifyIconW(action, &data) != 0
    }
}
fn keys(hwnd: HWND, on: bool) -> bool {
    unsafe {
        if on {
            let modifiers = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
            if RegisterHotKey(hwnd, CHAT, modifiers, b'L' as u32) == 0 {
                return false;
            }
            if RegisterHotKey(hwnd, NOTE, modifiers, b'N' as u32) != 0 {
                return true;
            }
            UnregisterHotKey(hwnd, CHAT);
            return false;
        }
        UnregisterHotKey(hwnd, CHAT);
        UnregisterHotKey(hwnd, NOTE);
        true
    }
}
fn apply(hwnd: HWND, old: Prefs, next: Prefs) -> Result<(), String> {
    if next.shortcuts != old.shortcuts && !keys(hwnd, next.shortcuts) {
        return Err("shortcuts".into());
    }
    if next.tray != old.tray
        && !icon(hwnd, if next.tray { NIM_ADD } else { NIM_DELETE }, None)
        && next.tray
    {
        if next.shortcuts != old.shortcuts {
            keys(hwnd, old.shortcuts);
        }
        return Err("tray".into());
    }
    Ok(())
}
fn show(app: &AppHandle, chat: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if chat {
            let _ = w.emit("desktop-chat", ());
        }
    }
}
fn capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    if WebviewWindowBuilder::new(app, "capture", WebviewUrl::App("capture.html".into()))
        .title("Lumimi")
        .inner_size(460., 178.)
        .min_inner_size(350., 160.)
        .center()
        .always_on_top(true)
        .build()
        .is_err()
    {
        show(app, true);
    }
}

// Hanya pesan milik Lumimi yang ditangani. Serahkan pesan lain kembali ke Tauri.
unsafe extern "system" fn handler(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    if let Some(app) = APP.get() {
        if msg == WM_HOTKEY && (w == CHAT as usize || w == NOTE as usize) {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                if w == NOTE as usize {
                    capture(&handle)
                } else {
                    show(&handle, true)
                }
            });
            return 0;
        }
        if msg == TRAY_EVENT {
            match l as u32 {
                WM_LBUTTONUP | NIN_BALLOONUSERCLICK => show(app, false),
                WM_RBUTTONUP => {
                    let _ = app.emit_to("main", "desktop-menu", ());
                    show(app, false);
                }
                _ => {}
            }
            return 0;
        }
        if msg == WM_TIMECHANGE || (msg == WM_POWERBROADCAST && matches!(w, 7 | 18)) {
            let _ = app.emit("agenda-changed", ());
        }
        if TASKBAR.get() == Some(&msg)
            && msg != 0
            && SETTINGS.try_lock().is_ok_and(|s| s.tray)
            && !icon(hwnd, NIM_ADD, None)
        {
            if let Ok(mut s) = SETTINGS.try_lock() {
                s.tray = false;
            }
            show(app, false);
        }
        if msg == WM_NCDESTROY {
            icon(hwnd, NIM_DELETE, None);
            keys(hwnd, false);
            RemoveWindowSubclass(hwnd, Some(handler), id);
        }
    }
    DefSubclassProc(hwnd, msg, w, l)
}

pub fn install(main: &WebviewWindow) {
    let Ok(hwnd) = main.hwnd() else { return };
    let _ = APP.set(main.app_handle().clone());
    unsafe {
        if SetWindowSubclass(hwnd.0, Some(handler), 1, 0) == 0 {
            return;
        }
        let _ = TASKBAR.set(RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()));
    }
    let mut prefs: Prefs = std::fs::read(file(main))
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default();
    if prefs.shortcuts && !keys(hwnd.0, true) {
        prefs.shortcuts = false;
    }
    if prefs.tray && !icon(hwnd.0, NIM_ADD, None) {
        prefs.tray = false;
    }
    *SETTINGS.lock().unwrap() = prefs;
}
pub fn hide_on_close(app: &AppHandle) -> bool {
    let tray = SETTINGS.lock().is_ok_and(|p| p.tray);
    if !tray {
        app.exit(0);
        return false;
    }
    app.get_webview_window("main")
        .is_some_and(|w| w.hide().is_ok())
}

#[tauri::command]
pub fn desktop_control(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    if window.label() != "main" || TASKBAR.get().is_none() {
        return Err("desktop".into());
    }
    let hwnd = window.hwnd().map_err(|_| "desktop")?.0;
    match cmd["op"].as_str() {
        Some("save") => {
            let mut next: Prefs =
                serde_json::from_value(cmd["prefs"].clone()).map_err(|_| "desktop")?;
            next.notifications &= next.tray;
            let old = *SETTINGS.lock().unwrap();
            let previous = startup();
            apply(hwnd, old, next)?;
            let result = set_startup(cmd["startup"] == true).and_then(|_| {
                let path = file(&window);
                std::fs::create_dir_all(path.parent().unwrap())
                    .and_then(|_| live2d_core::sheet::write_json_atomic(&path, &json!(next)))
                    .map_err(|_| "desktop".to_string())
            });
            if let Err(e) = result {
                let _ = set_startup(previous);
                let _ = apply(hwnd, next, old);
                return Err(e);
            }
            *SETTINGS.lock().unwrap() = next;
        }
        Some("notify") => {
            let prefs = *SETTINGS.lock().unwrap();
            if prefs.tray && prefs.notifications {
                return Ok(json!(icon(hwnd, NIM_MODIFY, cmd["text"].as_str())));
            }
            return Ok(json!(false));
        }
        Some("capture") => {
            let app = window.app_handle().clone();
            tauri::async_runtime::spawn(async move { capture(&app) });
            return Ok(Value::Null);
        }
        Some("exit") => {
            window.app_handle().exit(0);
            return Ok(Value::Null);
        }
        Some("get") => {}
        _ => return Err("desktop".into()),
    }
    let mut ram = MEMORYSTATUSEX::default();
    ram.dwLength = std::mem::size_of_val(&ram) as u32;
    unsafe {
        GlobalMemoryStatusEx(&mut ram);
    }
    Ok(
        json!({"prefs":*SETTINGS.lock().unwrap(),"startup":startup(),"ram":ram.ullTotalPhys,"available":ram.ullAvailPhys,
        "cores":std::thread::available_parallelism().map(usize::from).unwrap_or(1)}),
    )
}
