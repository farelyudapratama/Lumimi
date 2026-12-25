//! X11: koneksi protokol terpisah (tanpa libinput/root), hanya sampel pointer
//! saat Pet aktif. Wayland/XWayland: jendela biasa + pointer DOM, tidak
//! memaksa compositor atau mengklaim sensor global.
//! Overlay/klik-tembus masih opt-in sampai verifikasi compositor native.
use raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle};
use std::sync::{Arc, Mutex, OnceLock, atomic::{AtomicU64, Ordering}};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};
use x11rb::protocol::xproto::{ConnectionExt, KeyButMask};

const TIMEOUT_MS: u64 = 1500;
struct Sensor {
    last_sample: AtomicU64,
    overlay: bool,
}
static ACTIVE: Mutex<Option<Arc<Sensor>>> = Mutex::new(None);

fn now_ms() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64 + 1
}

fn fresh(last: u64, now: u64) -> bool {
    last != 0 && now.saturating_sub(last) <= TIMEOUT_MS
}
fn session_x11(session: Option<&str>, wayland: bool, display: bool) -> bool {
    display && !wayland && session != Some("wayland")
}
fn actual_x11(app: &tauri::AppHandle) -> bool {
    // Raw handle adalah backend GTK yang benar-benar dipilih, bukan sekadar
    // DISPLAY (XWayland pun punya DISPLAY). Wayland session selalu fallback.
    session_x11(
        std::env::var("XDG_SESSION_TYPE").ok().as_deref(),
        std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty()),
        matches!(app.display_handle().map(|h| h.as_raw()), Ok(RawDisplayHandle::Xlib(_) | RawDisplayHandle::Xcb(_))),
    )
}

/// Overlay eksperimental perlu compositor X11; lingkungan tanpa compositor
/// (mis. Xvfb biasa, server minimal) tetap jendela dekorasi normal.
pub fn overlay_supported(app: &tauri::AppHandle) -> bool {
    if !actual_x11(app) || std::env::var("LUMIMI_X11_OVERLAY").as_deref() != Ok("1") {
        return false;
    }
    let Ok((conn, screen)) = x11rb::connect(None) else { return false };
    let selection = format!("_NET_WM_CM_S{screen}");
    let atom = conn.intern_atom(true, selection.as_bytes()).ok().and_then(|cookie| cookie.reply().ok());
    atom.and_then(|a| conn.get_selection_owner(a.atom).ok()).and_then(|c| c.reply().ok())
        .is_some_and(|r| r.owner != 0)
}

pub fn click_through_supported() -> bool {
    ACTIVE.lock().ok().and_then(|g| g.clone())
        .is_some_and(|s| s.overlay && fresh(s.last_sample.load(Ordering::Acquire), now_ms()))
}

fn current(sensor: &Arc<Sensor>) -> bool {
    ACTIVE.lock().ok().and_then(|g| g.clone()).is_some_and(|s| Arc::ptr_eq(sensor, &s))
}
pub fn stop_sensor() {
    if let Ok(mut s) = ACTIVE.lock() { *s = None; }
}
fn recover(app: &tauri::AppHandle, s: &Arc<Sensor>) {
    if !current(s) { return; }
    s.last_sample.store(0, Ordering::Release);
    live2d_core::pet::notify_sensor_lost();
    if let Some(w) = app.get_webview_window("pet") {
        let _ = w.set_ignore_cursor_events(false);
        let _ = w.emit("pet://sensor-lost", ());
    }
}

pub fn ensure_sense_thread(app: tauri::AppHandle, overlay: bool) {
    stop_sensor();
    if !actual_x11(&app) { return; }
    let Some(w) = app.get_webview_window("pet") else { return };
    let xid = match w.window_handle().map(|h| h.as_raw()) {
        Ok(RawWindowHandle::Xlib(h)) => u32::try_from(h.window).ok(),
        Ok(RawWindowHandle::Xcb(h)) => Some(h.window.get()),
        _ => None,
    };
    let Some(xid) = xid else { return };
    let s = Arc::new(Sensor { last_sample: AtomicU64::new(0), overlay });
    *ACTIVE.lock().unwrap() = Some(s.clone());
    let handle = app.clone();
    let sample = s.clone();
    let spawned = std::thread::Builder::new().name("pet-x11-sense".into()).spawn(move || {
        let Ok((conn, _)) = x11rb::connect(None) else { recover(&handle, &sample); return };
        let mut last = None;
        let mut last_emit = 0;
        while current(&sample) && handle.get_webview_window("pet").is_some() {
            let result = conn.query_pointer(xid).ok().and_then(|c| c.reply().ok());
            let Some(r) = result.filter(|r| r.same_screen) else { break };
            if !current(&sample) { break; }
            let now = now_ms();
            sample.last_sample.store(now, Ordering::Release);
            let data = (r.root_x, r.root_y, r.win_x, r.win_y, r.mask.contains(KeyButMask::BUTTON1));
            // Heartbeat juga saat pointer diam: watchdog tidak mengira
            // sensor mati, frontend bisa memulihkan input bila event putus.
            if last != Some(data) || now.saturating_sub(last_emit) >= 400 {
                last = Some(data);
                last_emit = now;
                let _ = handle.emit_to("pet", "pet://cursor", serde_json::json!({
                    "x": data.0, "y": data.1, "localX": data.2, "localY": data.3, "down": data.4,
                    "heartbeat": true
                }));
            }
            std::thread::sleep(Duration::from_millis(40));
        }
        recover(&handle, &sample);
    });
    if spawned.is_err() { recover(&app, &s); return; }
    // Thread koneksi X11 bisa macet ketika server hilang. Watchdog terpisah
    // tetap memulihkan input (tidak menunggu query_pointer selesai).
    let watchdog_app = app.clone();
    let watchdog_sensor = s.clone();
    if std::thread::Builder::new().name("pet-x11-watchdog".into()).spawn(move || {
        while current(&watchdog_sensor) {
            std::thread::sleep(Duration::from_millis(250));
            let last = watchdog_sensor.last_sample.load(Ordering::Acquire);
            if last != 0 && !fresh(last, now_ms()) {
                recover(&watchdog_app, &watchdog_sensor);
                // Matikan sesi sensor ini permanen agar query lama yang
                // bangkit tidak menyalakan klik-tembus tanpa tindakan user.
                if let Ok(mut active) = ACTIVE.lock() {
                    if active.as_ref().is_some_and(|a| Arc::ptr_eq(a, &watchdog_sensor)) { *active = None; }
                }
                break;
            }
        }
    }).is_err() {
        recover(&app, &s);
        stop_sensor();
    }
}

pub fn no_activate(_app: &tauri::AppHandle, _on: bool) -> bool { false }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn display_backend_tidak_menebak_dari_display_env() {
        assert!(session_x11(Some("x11"), false, true));
        assert!(!session_x11(Some("wayland"), false, true));
        assert!(!session_x11(Some("x11"), true, true));
        assert!(!session_x11(None, false, false));
    }
    #[test]
    fn watchdog_rejects_initial_stale_and_expired() {
        assert!(!fresh(0, 1));
        assert!(fresh(1, TIMEOUT_MS + 1));
        assert!(!fresh(1, TIMEOUT_MS + 2));
    }
}
