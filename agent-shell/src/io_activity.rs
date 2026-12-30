//! Sampel kumulatif milik Lumimi dan turunannya. Hanya kirim nama proses
//! beserta penghitung, tanpa daftar proses lain atau baris perintahnya.
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[tauri::command]
pub async fn sample_writes(window: tauri::WebviewWindow) -> Result<Value, String> {
    if window.label() != "main" { return Err("Jendela tidak diizinkan".into()); }
    tauri::async_runtime::spawn_blocking(sample).await.map_err(|e| e.to_string())?
}

fn descendants(root: u32, parents: &HashMap<u32, (u32,String)>) -> HashSet<u32> {
    let mut ids = HashSet::from([root]);
    loop {
        let n = ids.len();
        for (&pid, (parent,_)) in parents {
            if ids.contains(parent) { ids.insert(pid); }
        }
        if ids.len() == n { return ids; }
    }
}

fn sample() -> Result<Value,String> {
    let processes = platform::processes().map_err(|e| e.to_string())?;
    let root = std::process::id();
    let ids = descendants(root, &processes);
    let mut rows = Vec::new();
    for &pid in &ids {
        let Some((start, bytes)) = platform::counter(pid) else { continue };
        let Some((_, name)) = processes.get(&pid) else { continue };
        rows.push(json!({"key":format!("{pid}-{start}"), "name":name, "bytes":bytes}));
    }
    if rows.is_empty() { return Err("Penghitung proses tidak tersedia".into()); }
    Ok(json!({"rows":rows,"missing":ids.len()-rows.len(),"logical":cfg!(windows)}))
}

#[cfg(windows)]
mod platform {
    use super::*;
    use windows_sys::Win32::{Foundation::*, System::{Diagnostics::ToolHelp::*, Threading::*}};
    pub fn processes() -> std::io::Result<HashMap<u32,(u32,String)>> {
        let mut map = HashMap::new();
        // Snapshot metadata proses dilepas di akhir pemindaian.
        unsafe {
            let h = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if h == INVALID_HANDLE_VALUE { return Err(std::io::Error::last_os_error()); }
            let mut row = PROCESSENTRY32W::default();
            row.dwSize = std::mem::size_of_val(&row) as u32;
            let mut more = Process32FirstW(h, &mut row);
            while more != 0 {
                let len = row.szExeFile.iter().position(|c| *c == 0).unwrap_or(row.szExeFile.len());
                map.insert(row.th32ProcessID,(row.th32ParentProcessID,String::from_utf16_lossy(&row.szExeFile[..len])));
                more = Process32NextW(h, &mut row);
            }
            CloseHandle(h);
        }
        Ok(map)
    }
    pub fn counter(pid: u32) -> Option<(u64,u64)> {
        // Waktu pembuatan membedakan PID yang dipakai ulang oleh Windows.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() { return None; }
            let mut io = IO_COUNTERS::default();
            let [mut start, mut exit, mut kernel, mut user] = [FILETIME::default();4];
            let ok = GetProcessTimes(h,&mut start,&mut exit,&mut kernel,&mut user) != 0 &&
                GetProcessIoCounters(h, &mut io) != 0;
            CloseHandle(h);
            ok.then_some((((start.dwHighDateTime as u64)<<32) | start.dwLowDateTime as u64,io.WriteTransferCount))
        }
    }
}

#[cfg(target_os="linux")]
mod platform {
    use super::*;
    use std::fs;
    pub fn processes() -> std::io::Result<HashMap<u32,(u32,String)>> {
        let mut map = HashMap::new();
        for e in fs::read_dir("/proc")?.flatten() {
            let Ok(pid) = e.file_name().to_string_lossy().parse::<u32>() else { continue };
            let Ok(stat) = fs::read_to_string(e.path().join("stat")) else { continue };
            let Some((head,rest)) = stat.rsplit_once(')') else { continue };
            let Some(parent) = rest.split_whitespace().nth(1).and_then(|s|s.parse().ok()) else { continue };
            map.insert(pid, (parent,head.split_once('(').map(|p|p.1).unwrap_or("").to_owned()));
        }
        Ok(map)
    }
    pub fn counter(pid:u32) -> Option<(u64,u64)> {
        let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let start = stat.rsplit_once(')')?.1.split_whitespace().nth(19)?.parse().ok()?;
        let io = fs::read_to_string(format!("/proc/{pid}/io")).ok()?;
        let bytes = io.lines().find_map(|l|l.strip_prefix("write_bytes: "))?.parse().ok()?;
        Some((start,bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hanya_turunan_dan_baca_host() {
        let map = [(2,(1,"a".into())),(3,(2,"b".into())),(4,(9,"c".into()))].into_iter().collect();
        assert_eq!(descendants(1,&map), HashSet::from([1,2,3]));
        assert!(!sample().unwrap()["rows"].as_array().unwrap().is_empty());
    }
}
