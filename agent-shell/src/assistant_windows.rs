//! Aksi jendela terpilih. Tidak mengirim ketikan global atau menerima perintah shell.
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM},
    UI::{Input::KeyboardAndMouse::IsWindowEnabled, WindowsAndMessaging::*},
};

unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> i32 {
    // EnumWindows memanggil callback sinkron selama vektor pemilik masih hidup.
    let out = &mut *(data as *mut Vec<(String, String)>);
    let mut pid = 0;
    if IsWindowVisible(hwnd) != 0
        && GetWindowThreadProcessId(hwnd, &mut pid) != 0
        && pid != std::process::id()
        && GetWindow(hwnd, GW_OWNER).is_null()
    {
        let mut title = [0_u16; 129];
        let n = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
        if n > 0 {
            out.push((
                format!("{pid}:{}", hwnd as usize),
                String::from_utf16_lossy(&title[..n as usize]),
            ));
        }
    }
    (out.len() < 32) as i32
}

fn windows() -> Vec<(String, String)> {
    let mut out = Vec::new();
    unsafe {
        EnumWindows(Some(collect), &mut out as *mut _ as LPARAM);
    }
    out
}

fn image_path(pid: u32) -> Option<std::path::PathBuf> {
    use windows_sys::Win32::{Foundation::CloseHandle, System::Threading::*};
    let mut buf = [0_u16; 1024];
    let mut len = buf.len() as u32;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(process, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 {
            return None;
        }
    }
    Some(
        String::from_utf16_lossy(&buf[..len as usize])
            .to_lowercase()
            .into(),
    )
}

fn trusted_app(pid: u32, app: &str) -> bool {
    let Some(path) = image_path(pid) else {
        return false;
    };
    let mut buf = [0u16; 512];
    let n = unsafe {
        windows_sys::Win32::System::SystemInformation::GetWindowsDirectoryW(
            buf.as_mut_ptr(),
            buf.len() as u32,
        )
    } as usize;
    if n == 0 || n >= buf.len() {
        return false;
    }
    let win = std::path::PathBuf::from(String::from_utf16_lossy(&buf[..n]).to_lowercase());
    if win.join("system32").join(app) == path || (app == "notepad.exe" && win.join(app) == path) {
        return true;
    }
    let Some(drive) = win.parent() else {
        return false;
    };
    let packages = drive.join("program files").join("windowsapps");
    let Ok(relative) = path.strip_prefix(&packages) else {
        return false;
    };
    let package = relative.iter().next().unwrap_or_default().to_string_lossy();
    let file = path.file_name().unwrap_or_default().to_string_lossy();
    package.ends_with("__8wekyb3d8bbwe")
        && match app {
            "notepad.exe" => {
                package.starts_with("microsoft.windowsnotepad_") && file == "notepad.exe"
            }
            "calc.exe" => {
                package.starts_with("microsoft.windowscalculator_")
                    && matches!(file.as_ref(), "calculatorapp.exe" | "calculator.exe")
            }
            _ => false,
        }
}

unsafe extern "system" fn edit_control(hwnd: HWND, param: LPARAM) -> i32 {
    let mut class = [0u16; 64];
    let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
    if n > 0
        && IsWindowVisible(hwnd) != 0
        && IsWindowEnabled(hwnd) != 0
        && matches!(
            String::from_utf16_lossy(&class[..n as usize]).as_str(),
            "Edit" | "RichEditD2DPT"
        )
    {
        (*(param as *mut Vec<HWND>)).push(hwnd);
    }
    1
}

fn fill_notepad(hwnd: HWND, pid: u32, text: &str) -> Result<String, String> {
    if !trusted_app(pid, "notepad.exe")
        || text.trim().is_empty()
        || text.len() > 2048
        || text.contains('\0')
    {
        return Err("Hanya Notepad Windows dan teks biasa pendek yang diizinkan".into());
    }
    let wide: Vec<u16> = text.encode_utf16().chain([0]).collect();
    unsafe {
        SetForegroundWindow(hwnd);
        let mut controls: Vec<HWND> = Vec::new();
        EnumChildWindows(hwnd, Some(edit_control), &mut controls as *mut _ as LPARAM);
        let [edit] = controls.as_slice() else {
            return Err("Perlu satu editor Notepad yang terlihat".into());
        };
        let mut owner = 0;
        let current = || GetForegroundWindow() == hwnd && IsChild(hwnd, *edit) != 0;
        if !current() || GetWindowThreadProcessId(*edit, &mut owner) == 0 || owner != pid {
            return Err("Fokus atau pemilik editor berubah".into());
        }
        let send = |msg, wp, lp| {
            let mut result = 0usize;
            if SendMessageTimeoutW(
                *edit,
                msg,
                wp,
                lp,
                SMTO_ABORTIFHUNG | SMTO_BLOCK,
                1000,
                &mut result,
            ) == 0
            {
                Err("Notepad tidak merespons. Periksa hasil sebelum mencoba lagi".to_owned())
            } else {
                Ok(result)
            }
        };
        // EM_GETPASSWORDCHAR dan EM_REPLACESEL. Jangan mengganti dokumen pengguna.
        if send(0x00D2, 0, 0)? != 0 || send(WM_GETTEXTLENGTH, 0, 0)? != 0 || !current() {
            return Err("Pilih tab Notepad kosong dan aktif".into());
        }
        send(0x00C2, 1, wide.as_ptr() as LPARAM)?;
        let mut check = [0u16; 4098];
        let n = send(WM_GETTEXT, check.len(), check.as_mut_ptr() as LPARAM)?;
        if n >= check.len()
            || !current()
            || String::from_utf16_lossy(&check[..n]).replace("\r\n", "\n")
                != text.replace("\r\n", "\n")
        {
            return Err("Perlu diperiksa. Teks Notepad tidak bisa dikonfirmasi".into());
        }
    }
    Ok(format!(
        "Notepad PID {pid} terverifikasi, {} karakter",
        text.chars().count()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "memerlukan jendela Lumimi pada profil uji lokal yang terpisah"]
    fn minimalkan_dan_pulihkan_jendela_uji() {
        let pid = std::env::var("LUMIMI_TEST_WINDOW_PID")
            .unwrap()
            .parse::<u32>()
            .unwrap();
        let exe = image_path(pid).expect("PID tidak ditemukan");
        let root = std::path::PathBuf::from(std::env::var_os("LUMIMI_TEST_ROOT").unwrap());
        let expected = root.canonicalize().unwrap().join("Lumimi.exe");
        assert_eq!(exe.canonicalize().unwrap(), expected);
        assert!(root
            .canonicalize()
            .unwrap()
            .starts_with(std::env::temp_dir().canonicalize().unwrap()));
        let (target, _) = windows()
            .into_iter()
            .find(|(id, title)| id.starts_with(&format!("{pid}:")) && title == "Lumimi")
            .expect("Jendela uji tidak terlihat");
        for op in ["minimize", "restore"] {
            let proof = action(op, &target, "").unwrap();
            assert!(proof.contains("terverifikasi"));
            println!("{proof}");
        }
    }
}

pub fn action(action: &str, target: &str, text: &str) -> Result<String, String> {
    if action == "list" {
        return serde_json::to_string(&windows()).map_err(|e| e.to_string());
    }
    if action == "open" {
        let app = match target {
            "notepad" => "notepad.exe",
            "calculator" => "calc.exe",
            _ => return Err("Aplikasi tidak diizinkan".into()),
        };
        let mut dir = [0u16; 512];
        let n = unsafe {
            windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW(
                dir.as_mut_ptr(),
                dir.len() as u32,
            )
        } as usize;
        if n == 0 || n >= dir.len() {
            return Err("Folder sistem tidak tersedia".into());
        }
        let system = std::path::PathBuf::from(String::from_utf16_lossy(&dir[..n]));
        let old = windows();
        std::process::Command::new(system.join(app))
            .current_dir(system)
            .spawn()
            .map_err(|e| e.to_string())?;
        for ms in [250, 500, 1100] {
            std::thread::sleep(std::time::Duration::from_millis(ms));
            for (id, _) in windows() {
                let Some((pid, _)) = id.split_once(':') else {
                    continue;
                };
                if !old.iter().any(|(key, _)| key == &id)
                    && trusted_app(pid.parse().unwrap_or(0), app)
                {
                    return Ok(format!("{app} terbuka, target {id}"));
                }
            }
        }
        return Err("Perlu diperiksa. Jendela baru tidak terkonfirmasi".into());
    }
    if !windows().iter().any(|(id, _)| id == target) {
        return Err("Jendela berubah, periksa daftar lagi".into());
    }
    let (pid, handle) = target.split_once(':').ok_or("Target tidak valid")?;
    let hwnd = handle.parse::<usize>().map_err(|_| "Target tidak valid")? as HWND;
    let pid = pid.parse::<u32>().map_err(|_| "PID tidak valid")?;
    if action == "fill_notepad" {
        return fill_notepad(hwnd, pid, text);
    }
    // SW_RESTORE dari keadaan diminimalkan dapat memulihkan ukuran
    // maksimal sebelumnya. Pastikan HWND masih milik proses yang dipilih.
    let mut actual = 0;
    if unsafe { GetWindowThreadProcessId(hwnd, &mut actual) } == 0 || actual != pid {
        return Err("Identitas jendela berubah".into());
    }
    let was_minimized = unsafe { IsIconic(hwnd) != 0 };
    let ok = unsafe {
        match action {
            "focus" => SetForegroundWindow(hwnd),
            "restore" => ShowWindowAsync(hwnd, SW_RESTORE),
            "minimize" => ShowWindowAsync(hwnd, SW_MINIMIZE),
            _ => return Err("Aksi jendela tidak diizinkan".into()),
        }
    };
    if ok == 0 {
        return Err("Windows menolak permintaan jendela".into());
    }
    for ms in [40, 100, 250] {
        std::thread::sleep(std::time::Duration::from_millis(ms));
        let mut actual = 0;
        let result = unsafe {
            GetWindowThreadProcessId(hwnd, &mut actual) != 0
                && actual == pid
                && match action {
                    "focus" => GetForegroundWindow() == hwnd,
                    "minimize" => IsIconic(hwnd) != 0,
                    "restore" => {
                        IsWindowVisible(hwnd) != 0
                            && IsIconic(hwnd) == 0
                            && (was_minimized || IsZoomed(hwnd) == 0)
                    }
                    _ => false,
                }
        };
        if result {
            return Ok(format!("{action} terverifikasi pada {target}"));
        }
    }
    Err("Perlu diperiksa. Status jendela belum terkonfirmasi".into())
}

#[test]
fn hanya_aplikasi_terdaftar() {
    assert!(action("open", "x.exe", "").is_err());
    assert!(action("open", "cmd.exe", "").is_err());
    assert!(action("open", "https://example.org", "").is_err());
    assert!(action("minimize", "0:0", "").is_err());
    assert!(action("focus", "0:0", "").is_err());
    assert!(action("fill_notepad", "0:0", "teks").is_err());
    assert!(!trusted_app(std::process::id(), "notepad.exe"));
}
