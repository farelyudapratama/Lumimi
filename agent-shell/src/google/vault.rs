//! Token pribadi hanya disimpan oleh fasilitas kredensial OS.
use super::Result;
#[cfg(windows)]
pub fn access(op: &str, value: Vec<u8>) -> Result<Option<Vec<u8>>> {
    windows_vault("com.lumimi.app/GoogleWorkspace/v1", op, value)
}

#[cfg(windows)]
fn windows_vault(target: &str, op: &str, mut value: Vec<u8>) -> Result<Option<Vec<u8>>> {
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_NOT_FOUND},
        Security::Credentials::*,
    };
    let mut key: Vec<u16> = target.encode_utf16().chain([0]).collect();
    unsafe {
        match op {
            "save" => {
                if value.is_empty() || value.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
                    return Err("vault".into());
                }
                let record = CREDENTIALW {
                    Type: CRED_TYPE_GENERIC,
                    TargetName: key.as_mut_ptr(),
                    CredentialBlobSize: value.len() as u32,
                    CredentialBlob: value.as_mut_ptr(),
                    Persist: CRED_PERSIST_LOCAL_MACHINE,
                    ..Default::default()
                };
                let ok = CredWriteW(&record, 0);
                value.fill(0);
                if ok == 0 {
                    return Err("vault".into());
                }
            }
            "read" => {
                let mut record = std::ptr::null_mut();
                if CredReadW(key.as_ptr(), CRED_TYPE_GENERIC, 0, &mut record) == 0 {
                    return if GetLastError() == ERROR_NOT_FOUND {
                        Ok(None)
                    } else {
                        Err("vault".into())
                    };
                }
                let r = &*record;
                let data = if !r.CredentialBlob.is_null()
                    && r.CredentialBlobSize > 0
                    && r.CredentialBlobSize <= CRED_MAX_CREDENTIAL_BLOB_SIZE
                {
                    Some(
                        std::slice::from_raw_parts(r.CredentialBlob, r.CredentialBlobSize as usize)
                            .to_vec(),
                    )
                } else {
                    None
                };
                CredFree(record.cast());
                return data.map(Some).ok_or_else(|| "vault".to_owned());
            }
            "delete" => {
                if CredDeleteW(key.as_ptr(), CRED_TYPE_GENERIC, 0) == 0
                    && GetLastError() != ERROR_NOT_FOUND
                {
                    return Err("vault".into());
                }
            }
            _ => return Err("vault".into()),
        }
    }
    Ok(None)
}

#[cfg(all(test, windows))]
#[test]
fn credential_manager_simpan_baca_cabut() {
    // Nama unik dan acak. Tidak menyentuh entri Google milik pengguna.
    let key = format!("com.lumimi.app/test/{}", super::random().unwrap());
    let bytes = super::random().unwrap().into_bytes();
    assert!(windows_vault(&key, "read", vec![]).unwrap().is_none());
    windows_vault(&key, "save", bytes.clone()).unwrap();
    let roundtrip = windows_vault(&key, "read", vec![]);
    windows_vault(&key, "delete", vec![]).unwrap();
    assert!(roundtrip.unwrap().as_deref() == Some(bytes.as_slice()));
    assert!(windows_vault(&key, "read", vec![]).unwrap().is_none());
}

#[cfg(target_os = "linux")]
pub fn access(op: &str, value: Vec<u8>) -> Result<Option<Vec<u8>>> {
    use std::{
        io::Write,
        process::{Command, Stdio},
        time::{Duration, Instant},
    };
    let mut command = Command::new("/usr/bin/secret-tool");
    match op {
        "save" => {
            command.args(["store", "--label=Lumimi Google Workspace"]);
        }
        "read" => {
            command.arg("lookup");
        }
        "delete" => {
            command.arg("clear");
        }
        _ => return Err("vault".into()),
    }
    let mut child = command
        .args(["application", "com.lumimi.app", "service", "google-v1"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "vault")?;
    if let Some(mut stdin) = child.stdin.take() {
        if stdin.write_all(&value).is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("vault".into());
        }
    }
    let start = Instant::now();
    while child.try_wait().map_err(|_| "vault")?.is_none() {
        if start.elapsed() > Duration::from_secs(20) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("vault".into());
        }
        std::thread::sleep(Duration::from_millis(80));
    }
    let out = child.wait_with_output().map_err(|_| "vault")?;
    if !out.status.success() {
        if op == "read" && out.status.code() == Some(1) && out.stderr.is_empty() {
            return Ok(None);
        }
        return Err("vault".into());
    }
    Ok((op == "read" && !out.stdout.is_empty()).then_some(out.stdout))
}
#[cfg(not(any(windows, target_os = "linux")))]
pub fn access(_: &str, _: Vec<u8>) -> Result<Option<Vec<u8>>> {
    Err("vault".into())
}
