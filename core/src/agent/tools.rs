//! Tool agent (sandbox workDir): FS (list/read/write/edit/delete) + search_code
//! + git_diff + run_command. Browser/subagent di-dispatch lewat loop (assistant.rs).
//!
//! `safe_path` membatasi akses ke workDir atau satu hasil find_files yang masih sah.

use std::path::{Component, Path, PathBuf};

/// Normalisasi lexical: resolve "." (buang) & ".." (pop). Tak menyentuh FS.
fn normalize_lexical(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Lepas prefiks verbatim Windows (\\?\ dan \\?\UNC\) agar path hasil
/// canonicalize bisa dibandingkan dengan path biasa. Tanpa ini base kanonik
/// (\\?\F:\…) tak pernah cocok dengan join path absolut (F:\…).
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.as_os_str().to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest.to_string())
    } else {
        p
    }
}

/// Resolusi symlink: canonicalize leluhur terdekat yang sudah ada, lalu
/// pasang kembali sisa komponen yang belum ada. Symlink di tengah path ikut
/// terbaca, jadi target yang keluar dari base ketahuan.
fn resolve_existing(p: &Path) -> PathBuf {
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = p.to_path_buf();
    loop {
        if let Ok(c) = std::fs::canonicalize(&cur) {
            let mut out = strip_verbatim(c);
            for comp in tail.iter().rev() {
                out.push(comp);
            }
            return out;
        }
        match cur.file_name() {
            Some(n) => tail.push(n.to_os_string()),
            None => return p.to_path_buf(),
        }
        if !cur.pop() {
            return p.to_path_buf();
        }
    }
}

/// Path aman di dalam workDir (padanan safePath). Err bila keluar, baik
/// secara leksikal (`..`) maupun lewat symlink/junction di dalam workdir.
pub fn safe_path(work_dir: &Path, p: &str) -> Result<PathBuf, String> {
    if work_dir.as_os_str().is_empty() {
        return super::discovery::selected(Path::new(p));
    }
    let target=Path::new(p);
    match scoped_path(work_dir,p) {
        Err(reason) if target.is_absolute() => super::discovery::selected(target).map_err(|_|reason),
        result=>result
    }
}

pub(super) fn scoped_path(work_dir:&Path,p:&str)->Result<PathBuf,String>{
    // Base dan full dibandingkan pada bentuk yang sama (tanpa prefiks
    // verbatim). Dulu base di-canonicalize mentah: di Windows base = \\?\F:\...
    // sedangkan join path absolut = F:\... → starts_with gagal → SEMUA path
    // absolut ditolak "di luar folder kerja" walau masih di dalam workdir.
    let base = std::fs::canonicalize(work_dir)
        .map(strip_verbatim)
        .unwrap_or_else(|_| normalize_lexical(work_dir));
    let rel = if p.is_empty() { "." } else { p };
    // Path input sendiri bisa membawa prefiks verbatim (mis. hasil
    // canonicalize yang dikirim ulang model) — samakan sebelum membandingkan.
    let full = strip_verbatim(normalize_lexical(&base.join(rel)));
    let inside = |x: &Path| x == base || x.starts_with(&base);
    if !inside(&full) {
        return Err(format!("di luar folder kerja: {p}"));
    }
    let resolved = resolve_existing(&full);
    if !inside(&resolved) {
        return Err(format!("di luar folder kerja (lewat symlink): {p}"));
    }
    if is_sensitive(&full) || is_sensitive(&resolved) {
        return Err("Akses ditolak untuk lokasi sensitif".into());
    }
    Ok(resolved)
}

/// Berkas yang berisi rahasia (kunci API, kredensial, konfigurasi app). Tidak
/// dibaca tool file maupun ditelusuri search_code, supaya isinya tak ikut
/// terkirim ke provider LLM.
pub fn is_sensitive(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let normalized = path.to_string_lossy().replace('\\', "/").to_lowercase();
    let mut parts = normalized.split('/').map(|s| s.trim_end_matches(['.', ' ']));
    let private_app_data=normalized.split_once("/appdata/").is_some_and(|(_,p)|!p.starts_with("local/temp/"));
    private_app_data || ["/data/browser/", "/data/extensions/", "/data/logs/"].iter()
        .any(|p| normalized.contains(p) || normalized.ends_with(p.trim_end_matches('/')))
        || [".sqlite", "agent-store.db", "assistant-sessions.json", "assistant-history.json", "companion-memory.json", "client_secret", "oauth_token"]
            .iter().any(|pattern| name.contains(pattern))
        || parts.any(|part| matches!(part,
        ".ssh"|".gnupg"|".aws"|".azure"|".kube"|".git"|".codex"|".cargo"|
        "windows"|"system32"|"programdata"|"program files"|"program files (x86)"|
        "credentials"|"keychains"|"keyrings"|"user data"|"login data"|"cookies"|
        "passwords"|"shadow"|"passwd"|"secrets"|".config"|".mozilla"|".pki"|
        ".agent-memory"|".lumimi-recovery"|"libraries"|"system volume information"|"keychain"|"keychain-db"))
        || ["/etc/", "/proc/", "/sys/", "/dev/", "/boot/", "/root/", "/usr/", "/var/lib/"]
            .iter().any(|root| normalized.starts_with(root) || normalized == root.trim_end_matches('/'))
        || name.starts_with("conversation.sqlite3") || name.starts_with(".env") || name.contains("password") || name.contains("credential")
        || matches!(name.as_str(), "id_dsa"|"id_ecdsa"|"id_ed25519_sk"|"id_ecdsa_sk"|".npmrc"|".gitconfig"|"auth.json")
        || ["secret", "secrets", "token", "tokens"].iter()
            .any(|s| name.split('.').next().is_some_and(|stem| stem == *s))
        || name.contains(':') || name.ends_with(['.', ' '])
        || [".pem", ".key", ".p12", ".pfx", ".kdbx"].iter().any(|e| name.ends_with(e))
        || matches!(name.as_str(), "id_rsa" | "id_ed25519" | "credentials.json" | "config.json" | ".netrc")
}

/// Potong hasil panjang (manajemen token). Padanan clip.
pub fn clip(text: &str, max: usize) -> String {
    let n = text.chars().count();
    if n > max {
        let head: String = text.chars().take(max).collect();
        format!("{head}\n…(terpotong, {n} char)")
    } else {
        text.to_string()
    }
}

pub fn list_dir(work_dir: &Path, path: &str) -> Result<String, String> {
    let dir = safe_path(work_dir, path)?;
    let mut entries: Vec<(String, bool, u64)> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| !is_sensitive(&e.path()) && !e.path().is_symlink())
        .take(200)
        .map(|e| {
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            (e.file_name().to_string_lossy().into_owned(), is_dir, size)
        })
        .collect();
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    let lines: Vec<String> = entries
        .iter()
        .map(|(name, is_dir, size)| {
            if *is_dir {
                format!("[d] {name}/")
            } else {
                format!("[f] {name} ({size} B)")
            }
        })
        .collect();
    let body = if lines.is_empty() { "(kosong)".to_string() } else { lines.join("\n") };
    Ok(clip(&format!("Isi {}:\n{body}", dir.display()), 12000))
}

pub fn read_file(work_dir: &Path, path: &str) -> Result<String, String> {
    let fp = safe_path(work_dir, path)?;
    if is_sensitive(&fp) {
        return Err(format!("berkas sensitif tidak boleh dibaca agent: {path}"));
    }
    let text = snapshot_text(&fp)?.ok_or("Berkas tidak ditemukan")?;
    Ok(clip(&text, 12000))
}

/// Semua mutasi termasuk Undo memakai pemeriksaan target yang sama.
pub(super) fn mutation_path(work_dir: &Path, path: &str) -> Result<PathBuf, String> {
    let fp = safe_path(work_dir, path)?;
    if fp.ancestors().skip(1).any(super::discovery::source) {
        return Err("Kode Lumimi memerlukan salinan uji terisolasi. Perubahan langsung diblokir.".into());
    }
    let key = fp.to_string_lossy().replace('\\', "/").to_lowercase();
    if ["/core/src/agent/", "/agent-shell/src/", "/src/client/agent/panel/",
        "/data/extensions/", "/agent-shell/capabilities/"].iter().any(|p| key.contains(p))
        || ["/core/src/lib.rs", "/core/src/browser/mod.rs", "/agents.md", "/build.rs",
            "/cargo.toml", "/tauri.conf.json"].iter().any(|p| key.ends_with(p)) {
        return Err("Agen tidak boleh mengubah kebijakan akses atau pelaksana izin".into());
    }
    Ok(fp)
}

pub(super) fn snapshot_text(fp: &Path) -> Result<Option<String>, String> {
    match std::fs::symlink_metadata(fp) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Snapshot gagal: {e}")),
        Ok(meta) if !meta.is_file() || meta.len() > 4 * 1024 * 1024 =>
            return Err("Snapshot memerlukan berkas teks biasa maksimal 4 MiB".into()),
        Ok(_) => {}
    }
    use std::io::Read;
    let mut text = String::new();
    std::fs::File::open(fp).and_then(|f| f.take(4 * 1024 * 1024 + 1).read_to_string(&mut text))
        .map_err(|e| format!("Snapshot gagal: {e}"))?;
    if text.len() > 4 * 1024 * 1024 { return Err("Berkas melebihi batas 4 MiB".into()); }
    if text.contains('\0') { return Err("Berkas biner tidak dapat dipulihkan oleh Undo".into()); }
    Ok(Some(text))
}

/// Ganti entri direktori secara atomik. Gagal tulis tidak memotong berkas lama
/// atau mengubah target lain yang berbagi hard link.
pub(super) fn replace_text(fp: &Path, text: &str, original: Option<&str>) -> Result<(), String> {
    use std::io::Write;
    let mut tmp = tempfile::NamedTempFile::new_in(fp.parent().ok_or("Direktori tidak sah")?)
        .map_err(|e| e.to_string())?;
    tmp.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    if snapshot_text(fp)?.as_deref() != original {
        return Err("Berkas berubah saat penulisan. Tinjau ulang.".into());
    }
    if original.is_some() {
        let permissions = std::fs::metadata(fp).map_err(|e| e.to_string())?.permissions();
        if permissions.readonly() { return Err("Berkas hanya dapat dibaca".into()); }
        tmp.as_file().set_permissions(permissions).map_err(|e| e.to_string())?;
        tmp.persist(fp).map_err(|e| e.to_string())?;
    } else {
        tmp.persist_noclobber(fp).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn write_file(work_dir: &Path, path: &str, content: &str) -> Result<String, String> {
    let fp = mutation_path(work_dir, path)?;
    let old = snapshot_text(&fp)?;
    if content.len() > 4 * 1024 * 1024 || content.contains('\0') {
        return Err("Isi baru tidak dapat dipulihkan oleh Undo".into());
    }
    if old.as_deref() == Some(content) {
        return Ok(format!("Isi {path} sudah sama, tanpa penulisan"));
    }
    if let Some(parent) = fp.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    replace_text(&fp, content, old.as_deref())?;
    // Verifikasi read-back (SWE-agent lesson: tool yang memagari dirinya):
    // baca ulang dan bandingkan — simpan tidak boleh dilaporkan sukses bila
    // isi di disk tidak persis sama.
    let back = std::fs::read_to_string(&fp).map_err(|e| format!("read-back gagal: {e}"))?;
    if back != content {
        return Err(format!(
            "verifikasi read-back GAGAL: isi {} di disk tidak sama dengan yang dikirim ({} vs {} char)",
            path,
            back.chars().count(),
            content.chars().count()
        ));
    }
    Ok(format!(
        "Tersimpan + terverifikasi: {} ({} char, dibaca ulang cocok)",
        fp.display(),
        content.chars().count()
    ))
}

pub fn edit_file(work_dir: &Path, path: &str, old: &str, new: &str) -> Result<String, String> {
    let fp = mutation_path(work_dir, path)?;
    if old.is_empty() {
        return Err("parameter 'old' kosong".into());
    }
    let text = snapshot_text(&fp)?.ok_or("File tidak ditemukan")?;
    let count = text.matches(old).count();
    if count == 0 {
        return Err(format!("teks 'old' tidak ditemukan di {path}"));
    }
    if count > 1 {
        return Err(format!("teks 'old' muncul {count}x — perjelas dengan potongan yang lebih panjang"));
    }
    if old == new {
        return Ok(format!("Isi {path} sudah sama, tanpa penulisan"));
    }
    let expected = text.replacen(old, new, 1);
    if expected.len() > 4 * 1024 * 1024 || expected.contains('\0') {
        return Err("Isi baru tidak dapat dipulihkan oleh Undo".into());
    }
    replace_text(&fp, &expected, Some(&text))?;
    let back = std::fs::read_to_string(&fp).map_err(|e| format!("read-back gagal: {e}"))?;
    if back != expected {
        return Err(format!("verifikasi read-back GAGAL: teks pengganti tidak ditemukan di {path}"));
    }
    Ok(format!(
        "Diedit + terverifikasi: {} (1 penggantian, dibaca ulang cocok)",
        fp.display()
    ))
}

pub fn delete_file(work_dir: &Path, path: &str) -> Result<String, String> {
    let fp = mutation_path(work_dir, path)?;
    snapshot_text(&fp)?.ok_or("File tidak ditemukan")?;
    std::fs::remove_file(&fp).map_err(|e| e.to_string())?;
    // Verifikasi read-back: file benar-benar hilang dari disk.
    if fp.exists() {
        return Err(format!("verifikasi read-back GAGAL: {path} masih ada setelah dihapus"));
    }
    Ok(format!("Dihapus + terverifikasi: {}", fp.display()))
}

const SKIP_DIRS: &[&str] = &["node_modules", ".git", "dist", "build", "out", ".zcode", "target", ".next", "coverage"];
const TEXT_EXT: &[&str] = &[
    "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "css", "html", "md", "txt",
    "yml", "yaml", "toml", "svg", "sh", "bat", "iss", "rs", "py", "go", "java",
    "c", "h", "cpp", "hpp", "sql", "xml",
];

fn walk_text(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 8 || out.len() > 400 {
        return;
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    let mut items: Vec<_> = entries.flatten().collect();
    items.sort_by_key(|e| e.file_name());
    for e in items {
        if out.len() > 400 {
            return;
        }
        let name = e.file_name().to_string_lossy().into_owned();
        let full = e.path();
        if is_sensitive(&full) || full.is_symlink() || resolve_existing(&full) != full { continue; }
        if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            if !SKIP_DIRS.contains(&name.as_str()) {
                walk_text(&full, out, depth + 1);
            }
            continue;
        }
        let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
        if !ext.is_empty() && !TEXT_EXT.contains(&ext.as_str()) {
            continue;
        }
        if !e.metadata().is_ok_and(|m| m.is_file() && m.len() <= 512 * 1024) {
            continue;
        }
        out.push(full);
    }
}

pub fn search_code(work_dir: &Path, query: &str, path: &str) -> Result<String, String> {
    let query = query.trim();
    if query.is_empty() {
        return Err("query kosong".into());
    }
    let lower = query.to_lowercase();
    let root = safe_path(work_dir, path)?;
    let mut files = Vec::new();
    walk_text(&root, &mut files, 0);
    let mut hits: Vec<String> = Vec::new();
    for fp in &files {
        if hits.len() >= 60 {
            break;
        }
        let text = match snapshot_text(fp) {
            Ok(Some(t)) => t,
            _ => continue,
        };
        for (i, line) in text.lines().enumerate() {
            if hits.len() >= 60 {
                break;
            }
            if line.to_lowercase().contains(&lower) {
                let rel = fp.strip_prefix(&root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_else(|_| fp.to_string_lossy().into_owned());
                let snippet: String = line.trim().chars().take(160).collect();
                hits.push(format!("{rel}:{}: {snippet}", i + 1));
            }
        }
    }
    let body = if hits.is_empty() {
        format!("Tidak ada hasil untuk \"{query}\"")
    } else {
        format!("{} hasil untuk \"{query}\":\n{}", hits.len(), hits.join("\n"))
    };
    Ok(clip(&body, 8000))
}

/// Hanya operasi bawaan tanpa interpreter dan diagnostik Git tetap yang
/// tersedia bila host tidak memiliki isolasi eksekusi.
pub fn command_escape(work_dir:&Path, command:&str)->Option<String> {
    let cmd=command.trim();
    if cmd.len()>4096 || cmd.chars().any(|c|c.is_control() || "&|;<>$%~\x60^!".contains(c)) {
        return Some("operator, ekspansi dan karakter kontrol tidak diizinkan".into());
    }
    let (verb,arg)=cmd.split_once(' ').unwrap_or((cmd,""));
    match (verb,arg.trim()) {
        ("pwd","")|("echo",_)|("git","--version")=>None,
        ("dir"|"ls"|"type"|"cat",path)=>safe_path(work_dir,path).err(),
        _=>Some("isolasi tidak tersedia. Gunakan pwd, dir, ls, cat, type, echo atau git --version".into())
    }
}

/// Jangan pakai PATH, ComSpec, alias, atau skrip dari direktori kerja.
fn git_binary()->Result<PathBuf,String>{
    #[cfg(windows)]
    let path=PathBuf::from(r"C:\Program Files\Git\cmd\git.exe");
    #[cfg(not(windows))]
    let path=PathBuf::from("/usr/bin/git");
    if !path.is_file(){return Err("Git di lokasi sistem tidak ditemukan".into());}
    Ok(path)
}

async fn checked_git(work_dir:&Path, diff:bool, seconds:u64, cancel:&mut tokio::sync::watch::Receiver<bool>)->Result<String,String>{
    let program=git_binary()?;
    let mut cmd=tokio::process::Command::new(&program);
    cmd.env_clear().env("GIT_CONFIG_NOSYSTEM","1").env("GIT_CONFIG_GLOBAL",if cfg!(windows){"NUL"}else{"/dev/null"})
        .env("GIT_NO_LAZY_FETCH","1").env("GIT_TERMINAL_PROMPT","0")
        .current_dir(program.parent().ok_or("Lokasi Git tidak dikenal")?)
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    if let Some(root)=std::env::var_os("SystemRoot"){cmd.env("SystemRoot",root);}
    if diff {
        let wd=std::fs::canonicalize(work_dir).map_err(|e|e.to_string())?;
        let repo=wd.join(".git");
        if !repo.is_dir() || std::fs::canonicalize(&repo).ok().as_ref()!=Some(&repo) {return Err("Folder kerja harus berupa akar repositori Git lokal".into());}
        // Hanya indeks terhadap HEAD. Jangan jalankan filter working tree, hook,
        // textconv atau diff eksternal dari konfigurasi proyek.
        cmd.arg("-C").arg(&wd).args(["--no-pager","--no-optional-locks","-c","core.fsmonitor=false",
            "-c","core.hooksPath=","diff","--cached","--name-status","--no-ext-diff","--no-textconv","--no-renames","--ignore-submodules=all","--"]);
    }else{cmd.arg("--version");}
    let (mut child,_tree)=super::process_tree::spawn(&mut cmd).map_err(|e|e.to_string())?;
    let run=async{
        use tokio::io::AsyncReadExt;
        let mut data=Vec::new();
        child.stdout.take().ok_or("Keluaran Git tidak tersedia")?.take(65537).read_to_end(&mut data).await.map_err(|e|e.to_string())?;
        if data.len()>65536{return Err("Keluaran Git terlalu besar".into());}
        if !child.wait().await.map_err(|e|e.to_string())?.success(){return Err("Pemeriksaan Git gagal".into());}
        let lines=String::from_utf8_lossy(&data);
        let filtered=lines.lines().filter(|line| !is_sensitive(&work_dir.join(line.split('\t').next_back().unwrap_or("")))).collect::<Vec<_>>().join("\n");
        if diff { Ok(format!("git diff --cached (hanya indeks)\n{}",clip(&filtered,12000))) }else{Ok(clip(&filtered,256))}
    };
    tokio::select!{
        biased;
        _=crate::llm_sched::wait_cancel(cancel)=>Err("dibatalkan oleh user".into()),
        _=tokio::time::sleep(std::time::Duration::from_secs(seconds.clamp(1,30)))=>Err("Batas waktu Git habis".into()),
        result=run=>result,
    }
}

pub async fn run_command_async(work_dir:&Path, command:&str, seconds:u64, cancel:&mut tokio::sync::watch::Receiver<bool>)->String{
    if !work_dir.is_dir() {return "ERROR: folder kerja belum tersedia".into();}
    if *cancel.borrow() {return "ERROR: dibatalkan oleh user".into();}
    let cmd=command.trim();
    if let Some(reason)=command_escape(work_dir,cmd){return format!("ERROR: perintah ditolak — {reason}");}
    let (verb,arg)=cmd.split_once(' ').unwrap_or((cmd,""));
    let result=match verb {
        "echo"=>Ok(arg.to_owned()),
        "pwd"=>Ok(work_dir.display().to_string()),
        "ls"|"dir"=>list_dir(work_dir,arg.trim()),
        "cat"|"type"=>read_file(work_dir,arg.trim()),
        "git"=>checked_git(work_dir,false,seconds,cancel).await,
        _=>Err("Perintah tidak tersedia".into())
    };
    result.unwrap_or_else(|e|format!("ERROR: {e}"))
}

pub async fn git_diff(work_dir:&Path,cancel:&mut tokio::sync::watch::Receiver<bool>)->Result<String,String>{
    checked_git(work_dir,true,15,cancel).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        tempfile::Builder::new().prefix("l2dtool-").tempdir().unwrap().keep()
    }

    #[test]
    fn safe_path_tolak_keluar() {
        let d = tmp();
        assert!(safe_path(&d, "sub/x.txt").is_ok());
        assert!(safe_path(&d, "../../etc/passwd").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn safe_path_absolut_di_dalam_workdir_sah() {
        // Regresi: base kanonik Windows berprefiks \\?\ sehingga path ABSOLUT
        // (F:\…, di dalam workdir pun) selalu ditolak "di luar folder kerja".
        let d = tmp();
        let canon = std::fs::canonicalize(&d).unwrap();
        let abs_in = canon.join("sub/x.txt");
        assert!(safe_path(&d, abs_in.to_str().unwrap()).is_ok(), "path absolut di dalam workdir harus sah: {abs_in:?}");
        // Di luar tetap ditolak.
        let luar = std::env::temp_dir();
        assert!(safe_path(&d, luar.join("l2d-di-luar.txt").to_str().unwrap()).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn fs_write_read_edit_delete_list() {
        let d = tmp();
        assert!(write_file(&d, "a/b.txt", "halo dunia").unwrap().contains("char"));
        assert!(write_file(&d, "a/b.txt", "halo dunia").unwrap().contains("tanpa penulisan"));
        assert!(edit_file(&d, "a/b.txt", "halo", "halo").unwrap().contains("tanpa penulisan"));
        assert!(safe_path(Path::new(""), "a.txt").is_err());
        assert_eq!(read_file(&d, "a/b.txt").unwrap(), "halo dunia");
        edit_file(&d, "a/b.txt", "dunia", "rust").unwrap();
        assert_eq!(read_file(&d, "a/b.txt").unwrap(), "halo rust");
        // edit multi-match ditolak
        write_file(&d, "c.txt", "x x").unwrap();
        assert!(edit_file(&d, "c.txt", "x", "y").is_err());
        assert!(list_dir(&d, ".").unwrap().contains("a/"));
        delete_file(&d, "c.txt").unwrap();
        assert!(read_file(&d, "c.txt").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn safe_path_tolak_symlink_keluar() {
        let d = tmp();
        let outside = tmp();
        std::fs::write(outside.join("rahasia.txt"), "x").unwrap();
        let link = d.join("tautan");
        // Symlink butuh hak khusus di Windows; lewati bila tak tersedia.
        #[cfg(windows)]
        let made = std::os::windows::fs::symlink_dir(&outside, &link).is_ok();
        #[cfg(not(windows))]
        let made = std::os::unix::fs::symlink(&outside, &link).is_ok();
        if made {
            assert!(safe_path(&d, "tautan/rahasia.txt").is_err(), "symlink keluar harus ditolak");
            assert!(read_file(&d, "tautan/rahasia.txt").is_err());
        }
        let _ = std::fs::remove_dir_all(&d);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn tulis_atomik_tidak_mengubah_tautan_lain_atau_menimpa_konflik() {
        let d = tempfile::tempdir().unwrap();
        let fp = d.path().join("surat.txt");
        std::fs::write(&fp, "asal").unwrap();
        let link = d.path().join("lain.txt");
        std::fs::hard_link(&fp, &link).unwrap();
        assert!(replace_text(&fp, "gagal", None).is_err());
        assert!(replace_text(&fp, "gagal", Some("berbeda")).is_err());
        replace_text(&fp, "baru", Some("asal")).unwrap();
        assert_eq!(std::fs::read_to_string(&link).unwrap(), "asal");
        assert_eq!(std::fs::read_to_string(&fp).unwrap(), "baru");
    }

    #[test]
    fn data_privat_dan_berkas_besar_ditolak() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        for path in ["data/extensions/id/.allowed", "data/browser/profile/a.txt", "data/daily.sqlite3-wal",
            "data/assistant-sessions.json", "data/assistant-history.json", "data/agent-store.db-journal",
            "data/companion-memory.json", "client_secret_1.json"] {
            assert!(safe_path(root, path).is_err(), "{path}");
        }
        let file = std::fs::File::create(root.join("besar.txt")).unwrap();
        file.set_len(4 * 1024 * 1024 + 1).unwrap();
        assert!(read_file(root, "besar.txt").is_err());
    }

    #[test]
    fn berkas_sensitif_tak_dibaca_atau_dicari() {
        let d = tmp();
        std::fs::create_dir_all(d.join("data")).unwrap();
        std::fs::write(d.join(".env"), "API_KEY=rahasia123").unwrap();
        std::fs::write(d.join("data/config.json"), "{\"apiKey\":\"rahasia123\"}").unwrap();
        for path in [".env", ".ssh/key", "data/config.json", "core/src/agent/assistant.rs", "AGENTS.md"] {
            assert!(write_file(&d, path, "baru").is_err());
            assert!(edit_file(&d, path, "a", "b").is_err());
            assert!(delete_file(&d, path).is_err());
        }
        std::fs::write(d.join("foto.bin"), [255, 0]).unwrap();
        assert!(write_file(&d, "foto.bin", "baru").is_err());
        assert!(delete_file(&d, "foto.bin").is_err());
        assert_eq!(std::fs::read(d.join("foto.bin")).unwrap(), [255, 0]);
        write_file(&d, "src/app.rs", "rahasia123 bukan di sini").unwrap();
        assert!(read_file(&d, ".env").unwrap_err().contains("sensitif"));
        assert!(read_file(&d, "data/config.json").is_err());
        let r = search_code(&d, "rahasia123", ".").unwrap();
        assert!(r.contains("src/app.rs"));
        assert!(!r.contains(".env") && !r.contains("config.json"), "{r}");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test]
    async fn run_command_tolak_jalan_keluar() {
        let d = tmp();
        let (_tx, mut rx) = tokio::sync::watch::channel(false);
        assert!(command_escape(&d, "type ..\\..\\secret.txt").is_some());
        assert!(command_escape(&d, "type ../../secret.txt").is_some());
        assert!(command_escape(&d, "echo %USERPROFILE%").is_some());
        assert!(command_escape(&d, "cat $HOME/.ssh/id_rsa").is_some());
        assert!(command_escape(&d, "cat ~/x").is_some());
        let r = run_command_async(&d, "type ..\\..\\secret.txt", 30, &mut rx).await;
        assert!(r.starts_with("ERROR: perintah ditolak"), "{r}");
        // Perintah wajar di dalam workdir tetap lolos.
        for cmd in ["cargo test -p live2d-core","echo x > file.txt","cmd /c dir","powershell","bun run build","echo a && dir","type .env"] {
            assert!(command_escape(&d,cmd).is_some(),"{cmd}");
        }
        assert!(command_escape(&d, "git --version").is_none());
        assert!(command_escape(&d, "dir src").is_none());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[tokio::test]
    async fn run_command_async_jalan_dan_bisa_dibatalkan() {
        let d = tmp();
        let (_tx, mut rx) = tokio::sync::watch::channel(false);
        let out = run_command_async(&d, "echo halo", 30, &mut rx).await;
        assert!(out.to_lowercase().contains("halo"), "{out}");
        assert!(run_command_async(&d, "", 30, &mut rx).await.starts_with("ERROR"));
        // Cancel yang SUDAH menyala → perintah tidak dieksekusi (dibatalkan).
        let (ctx, mut crx) = tokio::sync::watch::channel(false);
        ctx.send(true).unwrap();
        let out2 = run_command_async(&d, "echo jangan", 30, &mut crx).await;
        assert!(out2.contains("dibatalkan"), "{out2}");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn search_menemukan() {
        let d = tmp();
        write_file(&d, "src/main.rs", "fn main() { println!(\"tandaX\"); }").unwrap();
        write_file(&d, "node_modules/skip.js", "tandaX").unwrap(); // di-skip
        let r = search_code(&d, "tandaX", ".").unwrap();
        assert!(r.contains("src/main.rs:1"));
        assert!(!r.contains("node_modules"));
        assert!(search_code(&d, "zzz", ".").unwrap().contains("Tidak ada"));
        let _ = std::fs::remove_dir_all(&d);
    }
}
