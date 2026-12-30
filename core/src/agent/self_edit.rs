//! Edit sumber hanya pada literal numerik modul presentasi. Tidak ada kode
//! agen, kebijakan, konfigurasi atau skrip yang dapat menjadi sasaran.
//! Salinan dikirim lewat stdin, tanpa bind mount atau kredensial host.
use super::{discovery, process_tree, tools};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Write},
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{io::AsyncWriteExt, sync::watch};

const INPUT_LIMIT: usize = 64 * 1024 * 1024;
const TESTS: &str =
    "bun run build && bun run tsc --noEmit && bun run test && cargo test --workspace --locked";
const ALLOWED: &[&str] = &[
    "src/client/animation/easing.ts",
    "src/client/speech/lip-sync.ts",
    "src/client/speech/speech-pose.ts",
    "src/live2d/pose-transition.ts",
];

pub(super) struct Plan {
    root: PathBuf,
    target: PathBuf,
    image: String,
    before: String,
    after: String,
}

fn docker() -> &'static Path {
    #[cfg(windows)]
    let path = r"C:\Program Files\Docker\Docker\resources\bin\docker.exe";
    #[cfg(not(windows))]
    let path = "/usr/bin/docker";
    Path::new(path)
}

fn image() -> Option<String> {
    let id = std::env::var("LUMIMI_TEST_IMAGE").ok()?;
    let hex = id.strip_prefix("sha256:")?;
    (hex.len() == 64 && hex.bytes().all(|c| c.is_ascii_hexdigit()) && docker().is_file())
        .then_some(id)
}

pub(super) fn configured() -> bool {
    image().is_some()
}

fn digits(s: &str) -> bool {
    let mut parts = s.split('.');
    let whole = parts.next().unwrap_or("");
    let decimal = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    s.len() <= 12
        && decimal(whole)
        && (whole == "0" || !whole.starts_with('0'))
        && parts.next().map_or(true, decimal)
        && parts.next().is_none()
        && s.parse::<f64>().is_ok_and(|v| v <= 10000.0)
}

// Hanya satu literal boleh berbeda. Seluruh teks di luar literal, termasuk
// tanda kutip, pemisah, nama, komentar dan spasi, wajib sama persis.
fn numeric_change(before: &str, after: &str) -> bool {
    let numbers = |b: u8| b.is_ascii_digit() || b == b'.';
    let Some(at) = before
        .bytes()
        .zip(after.bytes())
        .position(|(a, b)| a != b)
        .or_else(|| (before.len() != after.len()).then_some(before.len().min(after.len())))
    else {
        return false;
    };
    if !before.is_char_boundary(at) || !after.is_char_boundary(at) {
        return false;
    }
    let start = before.as_bytes()[..at]
        .iter()
        .rposition(|b| !numbers(*b))
        .map_or(0, |i| i + 1);
    let end = |text: &str| {
        start
            + text.as_bytes()[start..]
                .iter()
                .take_while(|b| numbers(**b))
                .count()
    };
    let (a, b) = (end(before), end(after));
    let sep = |c: char| c.is_ascii_whitespace() || "=><(){},;:?!*/+-[]".contains(c);
    before[a..] == after[b..]
        && digits(&before[start..a])
        && digits(&after[start..b])
        && before[..start].chars().next_back().is_some_and(sep)
        && before[a..].chars().next().is_some_and(sep)
}

fn hash(text: &str) -> String {
    format!("{:x}", Sha256::digest(text))
}

pub(super) fn plan(target: &Path, before: &str, after: &str) -> Result<Plan, String> {
    let root = target
        .ancestors()
        .skip(1)
        .find(|p| discovery::source(p))
        .ok_or("Sumber Lumimi tidak ditemukan")?;
    if !ALLOWED.iter().any(|s| root.join(s) == target) || !numeric_change(before, after) {
        return Err("Hanya satu angka pada modul presentasi Lumimi yang diizinkan. Kode izin dan kebijakan dilindungi.".into());
    }
    let image = image()
        .ok_or("Isolasi tidak tersedia. Docker lokal dan ID image pengujian luring diperlukan.")?;
    Ok(Plan {
        root: root.into(),
        target: target.into(),
        image,
        before: hash(before),
        after: hash(after),
    })
}

fn regular(path: &Path) -> Result<fs::Metadata, String> {
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("Reparse point ditolak".into());
        }
    }
    if meta.is_symlink() || !(meta.is_dir() || meta.is_file()) {
        return Err("Tautan atau jenis berkas ditolak".into());
    }
    Ok(meta)
}

impl Plan {
    fn backup(&self) -> PathBuf {
        self.root
            .join("data/.lumimi-recovery")
            .join(format!("{}.txt", self.before))
    }
    pub(super) fn preview(&self) -> Value {
        json!({"source":self.target,"before":self.before,"after":self.after,"image":self.image,
            "tests":TESTS,"backup":self.backup()})
    }
    fn verify(&self) -> Result<(), String> {
        if tools::scoped_path(&self.root, &self.target.to_string_lossy())? != self.target
            || regular(&self.target)?.is_dir()
            || hash(&tools::snapshot_text(&self.target)?.ok_or("Sumber hilang")?) != self.before
        {
            return Err("Sumber berubah. Pertahankan edit pengguna dan tinjau ulang.".into());
        }
        Ok(())
    }
    fn save(&self, before: &str) -> Result<(), String> {
        self.verify()?;
        if hash(before) != self.before {
            return Err("Snapshot berbeda".into());
        }
        for part in ["data", "data/.lumimi-recovery"] {
            let path = self.root.join(part);
            match fs::create_dir(&path) {
                Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => {
                    return Err(e.to_string())
                }
                _ => {}
            }
            if !regular(&path)?.is_dir() {
                return Err("Direktori pemulihan tidak aman".into());
            }
        }
        let path = self.backup();
        if !path.try_exists().map_err(|e| e.to_string())? {
            let dir = path.parent().ok_or("Lokasi tidak sah")?;
            if fs::read_dir(dir)
                .map_err(|e| e.to_string())?
                .take(32)
                .count()
                >= 32
            {
                return Err(format!("Arsip pemulihan penuh. Periksa {}", dir.display()));
            }
            let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
            temp.write_all(before.as_bytes())
                .and_then(|_| temp.as_file().sync_all())
                .map_err(|e| e.to_string())?;
            temp.persist_noclobber(&path).map_err(|e| e.to_string())?;
        }
        regular(&path)?;
        if tools::snapshot_text(&path)?.as_deref() != Some(before) {
            return Err("Verifikasi backup gagal".into());
        }
        Ok(())
    }

    // Sertakan perubahan lokal, termasuk berkas sumber yang belum masuk Git.
    // Jangan ikutkan data pengguna, profil browser, build lama atau dotfile.
    fn inputs(&self, after: &str, pack: bool) -> Result<(Vec<u8>, Vec<u8>), String> {
        self.verify()?;
        if hash(after) != self.after {
            return Err("Diff berubah".into());
        }
        let mut todo: Vec<PathBuf> = [
            "agent-shell",
            "core",
            "engine",
            "src",
            "static",
            "test",
            "scripts",
            "assets",
            "package.json",
            "bun.lock",
            "Cargo.toml",
            "Cargo.lock",
            "tsconfig.json",
            "config.example.json",
            "installer.iss",
            "README.md",
            "README-ID.md",
            "AGENTS.md",
            "CHANGELOG.md",
        ]
        .iter()
        .map(|s| self.root.join(s))
        .collect();
        let mut digest = Sha256::new();
        let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let mut total = 0;
        let mut count = 0;
        let mut changed = false;
        while let Some(path) = todo.pop() {
            count += 1;
            if count > 5000 {
                return Err("Terlalu banyak berkas sumber".into());
            }
            let rel = path
                .strip_prefix(&self.root)
                .map_err(|e| e.to_string())?
                .to_str()
                .ok_or("Nama bukan UTF-8")?
                .replace('\\', "/");
            let name = rel.rsplit('/').next().unwrap_or("");
            if name.starts_with('.')
                || matches!(
                    name,
                    "target" | "data" | "node_modules" | "gen" | "dist" | "coverage"
                )
                || matches!(
                    rel.as_str(),
                    "static/js/bundle.js"
                        | "static/js/i18n.js"
                        | "static/js/harness-motion.mjs"
                        | "static/js/live2d-view.mjs"
                        | "static/js/pet.js"
                        | "static/js/pixi8.mjs"
                )
            {
                continue;
            }
            if tools::is_sensitive(&path)
                || rel.contains(':')
                || rel.split('/').any(|part| part == "..")
            {
                return Err(format!("Input diblokir: {rel}"));
            }
            let meta = regular(&path)?;
            if meta.is_dir() {
                let mut entries = fs::read_dir(&path)
                    .map_err(|e| e.to_string())?
                    .take(5001)
                    .map(|e| e.map(|e| e.path()))
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|e| e.to_string())?;
                entries.sort();
                todo.extend(entries);
                if todo.len() > 5000 {
                    return Err("Direktori terlalu besar".into());
                }
                continue;
            }
            if meta.len() > INPUT_LIMIT as u64 || total + meta.len() as usize > INPUT_LIMIT {
                return Err("Input melebihi 64 MiB".into());
            }
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            total += bytes.len();
            if total > INPUT_LIMIT {
                return Err("Input melebihi 64 MiB".into());
            }
            digest.update((rel.len() as u64).to_le_bytes());
            digest.update(rel.as_bytes());
            digest.update(Sha256::digest(&bytes));
            let contents = if path == self.target {
                if format!("{:x}", Sha256::digest(&bytes)) != self.before {
                    return Err("Sumber berubah".into());
                }
                changed = true;
                after.as_bytes()
            } else {
                &bytes
            };
            if pack {
                archive
                    .start_file(
                        rel,
                        zip::write::SimpleFileOptions::default()
                            .compression_method(zip::CompressionMethod::Stored),
                    )
                    .map_err(|e| e.to_string())?;
                archive.write_all(contents).map_err(|e| e.to_string())?;
            }
        }
        if !changed {
            return Err("Target tidak termasuk input pengujian".into());
        }
        Ok((
            digest.finalize().to_vec(),
            archive.finish().map_err(|e| e.to_string())?.into_inner(),
        ))
    }

    fn publish(&self, before: &str, after: &str, baseline: &[u8]) -> Result<String, String> {
        let (current, _) = self.inputs(after, false)?;
        if current != baseline || hash(before) != self.before || !numeric_change(before, after) {
            return Err("Input pengujian atau diff berubah, edit pengguna dipertahankan".into());
        }
        self.verify()?;
        if tools::snapshot_text(&self.backup())?.as_deref() != Some(before) {
            return Err("Backup berubah".into());
        }
        tools::replace_text(&self.target, after, Some(before))?;
        match tools::snapshot_text(&self.target){
            Ok(Some(actual)) if actual==after=>Ok(format!("Empat pengujian lulus. Sumber terverifikasi. Backup {}. Aplikasi aktif belum dibangun ulang.",self.backup().display())),
            _=>Err(format!("Perlu diperiksa. Hasil tulis berbeda. Jangan timpa perubahan lain. Backup {}",self.backup().display())),
        }
    }

    pub(super) async fn execute(
        &self,
        before: &str,
        after: &str,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<String, String> {
        if *cancel.borrow() {
            return Err("Dibatalkan".into());
        }
        self.save(before)?;
        let (baseline, bytes) = self.inputs(after, true)?;
        let result = self.tests(bytes, cancel).await;
        if result.is_err() || *cancel.borrow() {
            // Satu-satunya salinan yang diubah berada di ruang sementara kontainer.
            // Kegagalan tes tidak pernah menulis ke sumber aktif.
            self.verify()
                .map_err(|e| format!("{e} Backup {}", self.backup().display()))?;
            let reason = result.err().unwrap_or_else(|| "Dibatalkan".to_owned());
            return Err(format!(
                "{reason}. Sumber asli terverifikasi. Backup {}",
                self.backup().display()
            ));
        }
        self.publish(before, after, &baseline)
    }

    async fn tests(
        &self,
        bytes: Vec<u8>,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<(), String> {
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let cid = temp.path().join("cid");
        let command = || {
            let mut cmd = tokio::process::Command::new(docker());
            cmd.current_dir(temp.path())
                .env_clear()
                .arg("--config")
                .arg(temp.path());
            #[cfg(windows)]
            {
                if let Some(root) = std::env::var_os("SystemRoot") {
                    cmd.env("SystemRoot", root);
                }
                cmd.arg("--host=npipe:////./pipe/docker_engine");
            }
            #[cfg(not(windows))]
            cmd.arg("--host=unix:///var/run/docker.sock");
            cmd.stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .kill_on_drop(true);
            cmd
        };
        let mut cmd = command();
        let setup="python3 -I -c 'import sys,zipfile,io;zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).extractall(\"/work\")' && ln -s /opt/lumimi/node_modules node_modules";
        let mut script = format!("{setup} || exit 40\n");
        for (i, test) in TESTS.split(" && ").enumerate() {
            script.push_str(&format!("{test} || exit {}\n", 41 + i));
        }
        cmd.args(["run", "--rm", "--cidfile"])
            .arg(&cid)
            .args([
                "--interactive",
                "--pull=never",
                "--network=none",
                "--read-only",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                "--log-driver=none",
                "--pids-limit=256",
                "--memory=6g",
                "--memory-swap=6g",
                "--user=10001:10001",
                "--tmpfs=/tmp:rw,nosuid,nodev,size=512m,mode=1777",
                "--tmpfs=/work:rw,exec,nosuid,nodev,size=4g,mode=1777",
                "--workdir=/work",
                "--env=CARGO_NET_OFFLINE=true",
                "--env=CARGO_PROFILE_TEST_DEBUG=0",
                "--env=CARGO_INCREMENTAL=0",
                "--env=CARGO_BUILD_JOBS=2",
                "--env=HOME=/tmp",
                "--entrypoint=/usr/bin/timeout",
                &self.image,
                "-k",
                "10",
                "1200",
                "/bin/sh",
                "-c",
                &script,
            ])
            .stdin(Stdio::piped());
        let (mut child, tree) = process_tree::spawn(&mut cmd).map_err(|e| e.to_string())?;
        let run = async {
            let mut input = child.stdin.take().ok_or("Input kontainer tidak tersedia")?;
            input
                .write_all(&bytes)
                .await
                .map_err(|_| "Gagal mengirim salinan ke Docker lokal")?;
            drop(input);
            let status = child.wait().await.map_err(|e| e.to_string())?;
            match status.code() {
                Some(0) => Ok(()),
                Some(code @ 41..=44) => Err(format!(
                    "Gagal pada {}",
                    TESTS
                        .split(" && ")
                        .nth((code - 41) as usize)
                        .unwrap_or("tes")
                )),
                Some(40) => Err("Gagal menyiapkan salinan di kontainer".into()),
                Some(124) => Err("Pengujian melebihi 20 menit".into()),
                _ => Err(format!("Docker lokal atau lingkungan uji gagal ({status})")),
            }
        };
        let result = tokio::select! {
            biased;
            _=crate::llm_sched::wait_cancel(cancel)=>Err("Dibatalkan".into()),
            _=tokio::time::sleep(Duration::from_secs(1230))=>Err("Waktu Docker habis".into()),
            done=run=>done
        };
        drop(child);
        drop(tree);
        if result.is_err() {
            if let Ok(id) = fs::read_to_string(&cid) {
                let id = id.trim();
                if id.len() == 64 && id.bytes().all(|c| c.is_ascii_hexdigit()) {
                    // Hanya ID dari Docker di direktori privat panggilan ini.
                    let mut cleanup = command();
                    cleanup.args(["rm", "--force", id]);
                    if let Ok((mut child, _tree)) = process_tree::spawn(&mut cleanup) {
                        let _ = tokio::time::timeout(Duration::from_secs(8), child.wait()).await;
                    }
                }
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hanya_angka_di_modul_presentasi() {
        assert!(numeric_change("const x = 1;", "const x = 0.9;"));
        assert!(numeric_change("a + 0.12;", "a + 0.123;"));
        for after in [
            "a + 1; f();",
            "a + 1e6;",
            "a + .3;",
            "a + --1;",
            "a + 2.1.2;",
            "a + 01;",
            "a + 1;",
            "a + 10001;",
            "a + 1.2; perubahan",
        ] {
            assert!(!numeric_change("a + 1;", after), "{after}");
        }
        assert!(!numeric_change("const v1 = 1;", "const v2 = 1;"));
        let d = tempfile::tempdir().unwrap();
        fs::create_dir_all(d.path().join("core/src/agent")).unwrap();
        fs::create_dir_all(d.path().join("agent-shell")).unwrap();
        let protected = d.path().join("core/src/agent/assistant.rs");
        fs::write(&protected, "const x = 1;").unwrap();
        fs::write(d.path().join("agent-shell/tauri.conf.json"), "{}").unwrap();
        assert!(
            matches!(plan(&protected,"const x = 1;","const x = 2;"),Err(msg) if msg.contains("kebijakan"))
        );
    }

    #[test]
    fn backup_pulih_dan_tolak_konflik() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        let target = root.join(ALLOWED[1]);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        let before = "const gain = 9;";
        let after = "const gain = 8;";
        fs::write(&target, before).unwrap();
        let p = Plan {
            root: root.into(),
            target: target.clone(),
            image: String::new(),
            before: hash(before),
            after: hash(after),
        };
        p.save(before).unwrap();
        assert_eq!(fs::read_to_string(p.backup()).unwrap(), before);
        assert!(tools::safe_path(root, p.backup().to_str().unwrap()).is_err());
        fs::write(&target, "revisi pengguna").unwrap();
        assert!(p.publish(before, after, &[]).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "revisi pengguna");
    }

    #[test]
    fn salinan_kerja_terpisah_dan_konflik_tidak_menimpa() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let target = root.join(ALLOWED[1]);
        let before = fs::read_to_string(&target).unwrap();
        let after = before.replacen("DEFAULT_GAIN = 9;", "DEFAULT_GAIN = 8;", 1);
        let p = Plan {
            root: root.into(),
            target: target.clone(),
            image: String::new(),
            before: hash(&before),
            after: hash(&after),
        };
        let (digest, data) = p.inputs(&after, true).unwrap();
        assert_eq!(p.inputs(&after, false).unwrap().0, digest);
        let mut archive = zip::ZipArchive::new(Cursor::new(data)).unwrap();
        assert!(archive
            .file_names()
            .all(|s| !s.starts_with("data/") && !s.contains("/data/")));
        let mut text = String::new();
        std::io::Read::read_to_string(&mut archive.by_name(ALLOWED[1]).unwrap(), &mut text)
            .unwrap();
        assert_eq!(text, after);
        assert_eq!(fs::read_to_string(target).unwrap(), before);
    }
}
