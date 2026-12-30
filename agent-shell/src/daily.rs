//! Command privat dua jendela lokal Lumimi.
use serde_json::{json, Value};
use tauri::{Emitter, Manager, WebviewWindow};

fn data(window: &WebviewWindow) -> Result<std::path::PathBuf, String> {
    if !matches!(window.label(), "main" | "pet") {
        return Err("Jendela tidak diizinkan".into());
    }
    Ok(window.state::<live2d_core::paths::AppPaths>().data_dir.clone())
}

#[tauri::command]
pub async fn pet_worker(window:WebviewWindow,action:String,task:String)->Result<bool,String>{
    if window.label()!="pet" || task.is_empty(){return Err("Jendela atau tugas tidak valid".into());}
    if action=="stop" {
        let reply=live2d_core::agent::assistant::cancel_target(Some(&task)).await;
        return Ok(reply["accepted"]==true);
    }
    if action!="review"{return Err("Aksi tidak dikenal".into());}
    let main=window.get_webview_window("main").ok_or("Jendela utama tidak tersedia")?;
    main.show().map_err(|e|e.to_string())?;
    let _=main.unminimize();
    main.set_focus().map_err(|e|e.to_string())?;
    main.emit_to("main","open-assistant",()).map_err(|e|e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn companion_session(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    data(&window)?;
    if window.label() != "main" {
        return Err("Hanya koordinator percakapan".into());
    }
    let result = live2d_core::companion_session::command(&data(&window)?,&cmd)?;
    if cmd["op"] == "clear" {
        live2d_core::companion_memory::invalidate();
    }
    Ok(result)
}

#[tauri::command]
pub async fn agenda_command(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    let path = if window.label() == "capture" && cmd["op"] == "save" && cmd["item"]["revision"] == 0
    {
        window.state::<live2d_core::paths::AppPaths>().data_dir.clone()
    } else {
        data(&window)?
    };
    let changed = !matches!(cmd["op"].as_str(),Some("list"|"claim"|"confirm"));
    if cmd["op"] == "openAgenda" && window.label() == "pet" {
        let main = window.get_webview_window("main").ok_or("Jendela utama tidak tersedia")?;
        main.show().map_err(|e|e.to_string())?;
        let _ = main.unminimize();
        let _ = main.set_focus();
        main.emit_to("main","open-agenda",()).map_err(|e|e.to_string())?;
        return Ok(json!(true));
    }
    if cmd["op"] == "claim" {
        let mode = live2d_core::mode::status();
        let pet = window.get_webview_window("pet").is_some_and(|w|w.is_visible().unwrap_or(false))
            && mode["vtuber"]["running"] != true && mode["active"] != "vtuber";
        if pet != (window.label()=="pet") { return Ok(json!({"accepted":false,"pet":pet})); }
    }
    let result =
        tauri::async_runtime::spawn_blocking(move || live2d_core::agenda::command(&path, &cmd))
            .await
            .map_err(|e| e.to_string())??;
    if changed {
        let _ = window.emit("agenda-changed", ());
    }
    Ok(result)
}

#[tauri::command]
pub async fn companion_settings(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    let path = data(&window)?;
    if cmd["op"] == "decision" {
        if window.label() != "main" && cmd["kind"] != "greet" {
            return Err("Hanya jendela utama".into());
        }
        return live2d_core::decisions::command(&path.join("config.json"), &cmd).await;
    }
    if matches!(cmd["op"].as_str(), Some("models" | "probe")) {
        if window.label() != "main" {
            return Err("desktop".into());
        }
        return live2d_core::local_ai::inspect(&path.join("config.json"), &cmd).await;
    }
    if window.label() != "main" && cmd["op"] != "get" && cmd["op"] != "activity" {
        return Err("Hanya jendela utama".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let file = path.join("config.json");
        match cmd["op"].as_str() {
            Some("get") => Ok(live2d_core::config::api_config_response(&file)),
            Some("viewerVisits") => live2d_core::vtuber::viewers::configure(&path,cmd["character"].as_str().unwrap_or(""),cmd["clear"]==true).map(Value::Bool),
            Some("save") => live2d_core::config::save_companion(&file, &cmd["options"]),
            Some("activity") => {
                if live2d_core::config::load(&file)["companion"]["activity"] == true {
                    Ok(json!(activity()))
                } else {
                    Ok(Value::Null)
                }
            }
            Some("memory") => live2d_core::companion_memory::manage(&path, &cmd["request"]),
            _ => Err("Operasi pengaturan tidak dikenal".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(not(windows))]
fn activity() -> &'static str {
    "unknown"
}

#[cfg(windows)]
fn activity() -> &'static str {
    // Hanya proses terdepan. Path tidak disimpan, dicatat atau dikirim ke WebView.
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, pid: *mut u32) -> u32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, id: u32) -> isize;
        fn QueryFullProcessImageNameW(
            handle: isize,
            flags: u32,
            path: *mut u16,
            len: *mut u32,
        ) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        if pid == 0 {
            return "unknown";
        }
        let handle = OpenProcess(0x1000, 0, pid);
        if handle == 0 {
            return "unknown";
        }
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);
        if ok == 0 {
            return "unknown";
        }
    }
    let path = String::from_utf16_lossy(&buf[..len as usize]);
    let name = std::path::Path::new(&path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    match name.as_str() {
        "zoom.exe" | "teams.exe" | "ms-teams.exe" | "powerpnt.exe" | "obs64.exe" => "presentation",
        "code.exe" | "idea64.exe" | "devenv.exe" | "winword.exe" | "excel.exe" => "work",
        "chrome.exe" | "firefox.exe" | "msedge.exe" => "browser",
        _ => "other",
    }
}
