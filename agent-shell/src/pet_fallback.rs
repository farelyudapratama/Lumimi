//! Backend konservatif: pointer DOM dan jendela biasa di platform yang
//! belum mempunyai sensor kursor global. Jangan aktifkan klik-tembus,
//! karena jendela tidak akan dapat menerima kembali input secara otomatis.
pub const CLICK_THROUGH_SUPPORTED: bool = false;
pub fn ensure_sense_thread(_app: tauri::AppHandle) {}
pub fn no_activate(_app: &tauri::AppHandle, _on: bool) -> bool { false }
