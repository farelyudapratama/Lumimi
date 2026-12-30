//! Kepemilikan proses per perintah. Pembatalan, timeout dan keluarnya pelaksana
//! melepas seluruh grup milik tugas, tanpa mencari proses berdasarkan nama.
use tokio::process::{Child, Command};
use std::io;

#[cfg(unix)]
pub struct Tree(libc::pid_t);

#[cfg(unix)]
impl Drop for Tree {
    fn drop(&mut self) {
        // Grup baru dibentuk oleh process_group(0) sebelum exec.
        unsafe { libc::killpg(self.0, libc::SIGKILL); }
    }
}

#[cfg(unix)]
pub fn spawn(cmd: &mut Command) -> io::Result<(Child, Tree)> {
    let child = cmd.process_group(0).spawn()?;
    let pid = child.id().ok_or_else(|| io::Error::other("PID tidak tersedia"))?;
    Ok((child, Tree(pid as libc::pid_t)))
}

#[cfg(windows)]
pub fn spawn(cmd: &mut Command) -> io::Result<(Child, std::os::windows::io::OwnedHandle)> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::{HANDLE, INVALID_HANDLE_VALUE},
        System::{Diagnostics::ToolHelp::*, JobObjects::*, Threading::*},
    };
    fn own(handle: HANDLE) -> io::Result<OwnedHandle> {
        if handle.is_null() || handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        // Setiap pemanggil memberikan handle baru dengan kepemilikan tunggal.
        Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
    }
    // Jangan beri kesempatan proses membuat turunan sebelum masuk Job.
    // Semua handle dilepas oleh RAII, termasuk saat Win32 menolak Job bersarang.
    unsafe {
        let job = own(CreateJobObjectW(std::ptr::null(), std::ptr::null()))?;
        let mut limit = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation,
            (&limit as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(), std::mem::size_of_val(&limit) as u32) == 0 {
            return Err(io::Error::last_os_error());
        }
        let child = cmd.creation_flags(CREATE_SUSPENDED | CREATE_NO_WINDOW).kill_on_drop(true).spawn()?;
        let process = child.raw_handle().ok_or_else(|| io::Error::other("Proses hilang"))?;
        if AssignProcessToJobObject(job.as_raw_handle(), process) == 0 {
            return Err(io::Error::last_os_error());
        }
        let threads = own(CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0))?;
        let mut entry = THREADENTRY32::default();
        entry.dwSize = std::mem::size_of_val(&entry) as u32;
        let mut present = Thread32First(threads.as_raw_handle(), &mut entry);
        while present != 0 {
            if Some(entry.th32OwnerProcessID) == child.id() {
                let thread = own(OpenThread(THREAD_SUSPEND_RESUME | THREAD_QUERY_LIMITED_INFORMATION, 0, entry.th32ThreadID))?;
                if GetProcessIdOfThread(thread.as_raw_handle()) != entry.th32OwnerProcessID ||
                    ResumeThread(thread.as_raw_handle()) != 1 {
                    return Err(io::Error::other("Thread perintah tidak dapat dimulai dengan aman"));
                }
                return Ok((child, job));
            }
            present = Thread32Next(threads.as_raw_handle(), &mut entry);
        }
        Err(io::Error::other("Thread utama perintah tidak ditemukan"))
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows_sys::Win32::{Foundation::{CloseHandle, WAIT_OBJECT_0}, System::Threading::*};

    #[tokio::test]
    async fn tutup_job_mengakhiri_proses_turunan() {
        let d = tempfile::tempdir().unwrap();
        let mut cmd = Command::new("cmd.exe");
        cmd.current_dir(d.path()).args(["/D", "/C", "powershell.exe", "-NoProfile",
            "-NonInteractive", "-Command", "Set-Content -Path pid.txt -Value $PID; Start-Sleep -Seconds 30"]);
        let (mut child, job) = spawn(&mut cmd).unwrap();
        let mut pid = None;
        for _ in 0..200 {
            pid = std::fs::read_to_string(d.path().join("pid.txt")).ok()
                .and_then(|s| s.trim().parse::<u32>().ok());
            if pid.is_some() { break; }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        let pid = pid.expect("PID turunan harus tersedia");
        assert_ne!(Some(pid), child.id());
        let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
        assert!(!handle.is_null());
        drop(job);
        let waited = unsafe { WaitForSingleObject(handle, 5000) };
        unsafe { CloseHandle(handle); }
        assert_eq!(waited, WAIT_OBJECT_0);
        child.wait().await.unwrap();
    }
}
