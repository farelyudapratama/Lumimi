//! Kontrak desktop tersedia tanpa Win32, tetapi integrasi desktop tambahan
//! masih tidak didukung. Tidak mengubah preferensi user atau membaca aktivitas.
use serde_json::{json, Value};
use tauri::WebviewWindow;

#[cfg(target_os = "linux")]
fn memory() -> (u64, u64) {
    let raw = std::fs::read_to_string("/proc/meminfo").unwrap_or_default();
    memory_from(&raw)
}
#[cfg(not(target_os = "linux"))]
fn memory() -> (u64, u64) { (0, 0) }

#[cfg(target_os = "linux")]
fn memory_from(raw: &str) -> (u64, u64) {
    let bytes = |key: &str| {
        raw.lines()
            .find_map(|line| line.strip_prefix(key))
            .and_then(|line| {
                let mut fields = line.split_whitespace();
                let value = fields.next()?.parse::<u64>().ok()?;
                (fields.next()? == "kB").then_some(value.saturating_mul(1024))
            })
            .unwrap_or(0)
    };
    (bytes("MemTotal:"), bytes("MemAvailable:"))
}

#[tauri::command]
pub fn desktop_control(window: WebviewWindow, cmd: Value) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("desktop".into());
    }
    match cmd["op"].as_str() {
        Some("get") => {
            let (ram, available) = memory();
            Ok(json!({
                "supported": false,
                "prefs": {"tray": false, "notifications": false, "shortcuts": false},
                "startup": false,
                "ram": ram,
                "available": available,
                "cores": std::thread::available_parallelism().map(usize::from).unwrap_or(1)
            }))
        }
        Some("notify") => Ok(json!(false)),
        _ => Err("desktop unsupported".into()),
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    #[test]
    fn ram_ki_bukan_byte_dan_toleran_format_rusak() {
        assert_eq!(memory_from("MemTotal: 1024 kB\nMemAvailable: 512 kB\n"), (1048576, 524288));
        assert_eq!(memory_from("MemTotal: nope kB\nMemAvailable: 10 MB\n"), (0, 0));
        assert_eq!(memory_from(""), (0, 0));
    }
}
