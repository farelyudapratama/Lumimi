//! Tautan tetap dari jendela utama; jangan menerima perintah shell atau URL bebas.
const BOOTH: &str = "https://booth.pm/en/items/7766317";
const VGEN: &str = "https://vgen.co/KAMIYA/product/deepseek-chan-deepseek-free-live2d-model-layered-psd-psd/1c55a71a-2747-4616-819d-2dc0a934089d";

fn allowed(url: &str, port: u16) -> bool {
    url == BOOTH || url == VGEN || url == format!("http://127.0.0.1:{port}/vtuber.html?hud=1")
}

#[tauri::command]
pub async fn open_link(
    window: tauri::WebviewWindow,
    port: tauri::State<'_, u16>,
    url: String,
) -> Result<bool, String> {
    if window.label() != "main" || !allowed(&url, *port) {
        return Ok(false);
    }
    tauri::async_runtime::spawn_blocking(move || launch(&url))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn launch(url: &str) -> bool {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let wide: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // URL yang lolos daftar izin tetap hidup sampai ShellExecuteW selesai.
    let result = unsafe {
        ShellExecuteW(null_mut(), null(), wide.as_ptr(), null(), null(), SW_SHOWNORMAL)
    };
    result as isize > 32
}

#[cfg(target_os = "linux")]
fn launch(url: &str) -> bool {
    std::process::Command::new("xdg-open")
        .arg(url)
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn launch(_: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tujuan_sesuai_kartu_dan_port_sendiri() {
        let html = include_str!("../../static/index.html");
        for url in [BOOTH, VGEN] {
            assert!(html.contains(&format!("href=\"{url}\"")));
            assert!(allowed(url, 8318));
            assert!(!allowed(&format!("{url}?next=lain"), 8318));
        }
        assert!(allowed("http://127.0.0.1:8318/vtuber.html?hud=1", 8318));
        assert!(!allowed("http://127.0.0.1:8319/vtuber.html?hud=1", 8318));
        assert!(!allowed("file:///tmp/app", 8318));
    }
}
