//! Tautan tetap dari jendela utama; jangan menerima perintah shell atau URL bebas.
const BOOTH: &str = "https://booth.pm/en/items/7766317";
const VGEN: &str = "https://vgen.co/KAMIYA/product/deepseek-chan-deepseek-free-live2d-model-layered-psd-psd/1c55a71a-2747-4616-819d-2dc0a934089d";

fn allowed(url: &str, port: u16) -> bool {
    url == BOOTH || url == VGEN || url == format!("http://127.0.0.1:{port}/vtuber.html?hud=1") || calendar(url)
}

// Hanya formulir acara, tanpa tujuan pengalihan atau parameter undangan.
fn calendar(raw: &str) -> bool {
    if raw.len() > 4096 || !raw.starts_with("https://calendar.google.com/calendar/render?") { return false; }
    let Ok(url) = tauri::Url::parse(raw) else { return false };
    let fields: Vec<_> = url.query_pairs().collect();
    if fields.len() != 3 || fields[0].0 != "action" || fields[0].1 != "TEMPLATE"
        || fields[1].0 != "text" || fields[1].1.trim().is_empty() || fields[2].0 != "dates"
        || url.fragment().is_some() { return false; }
    let Some((a,b)) = fields[2].1.split_once('/') else { return false };
    [a,b].iter().all(|v| v.len() == 16 && v.bytes().enumerate().all(|(i,c)| match i {
        8 => c == b'T', 15 => c == b'Z', _ => c.is_ascii_digit()
    }))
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
pub(super) fn launch(url: &str) -> bool {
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
pub(super) fn launch(url: &str) -> bool {
    std::process::Command::new("xdg-open")
        .arg(url)
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(not(any(windows, target_os = "linux")))]
pub(super) fn launch(_: &str) -> bool {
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
        let draft = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Rapat&dates=20270101T010000Z%2F20270101T013000Z";
        assert!(allowed(draft,8318));
        assert!(!allowed(&format!("{draft}&add=test@example.org"),8318));
        assert!(!allowed(&draft.replace("google.com","example.com"),8318));
    }
}
