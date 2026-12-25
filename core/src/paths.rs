//! Resolusi path aplikasi. Windows dan portable mempertahankan layout lama;
//! instalasi Linux menyimpan data writable terpisah dari aset read-only.

use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct AppPaths {
    pub root: PathBuf,
    pub static_dir: PathBuf,
    pub data_dir: PathBuf,
    pub model_dir: PathBuf,
    pub sheets_dir: PathBuf,
    pub motions_dir: PathBuf,
}

impl AppPaths {
    pub fn from_root(root: impl AsRef<Path>) -> Self {
        Self::from_roots(root.as_ref(), root.as_ref().join("static"))
    }

    pub fn from_roots(root: impl AsRef<Path>, static_dir: impl AsRef<Path>) -> Self {
        let root = root.as_ref().to_path_buf();
        let data_dir = root.join("data");
        Self {
            static_dir: static_dir.as_ref().to_path_buf(),
            model_dir: data_dir.join("model"),
            sheets_dir: data_dir.join("sheets"),
            motions_dir: data_dir.join("motions"),
            data_dir,
            root,
        }
    }

    pub fn detect() -> std::io::Result<Self> {
        #[cfg(target_os = "linux")]
        {
            let exe = std::env::current_exe()?;
            let cwd = std::env::current_dir()?;
            let env = |key| std::env::var_os(key).map(PathBuf::from);
            let paths = linux_paths(
                exe.parent().unwrap_or(&cwd), &cwd,
                env("LUMIMI_LAYOUT").as_deref().and_then(Path::to_str),
                env("LUMIMI_APP_ROOT"), env("LUMIMI_STATIC_DIR"),
                env("XDG_DATA_HOME"), env("HOME"),
            )?;
            // Tidak membuat folder di mount paket, dan jangan menyimpan data
            // diam-diam ke cwd bila root pilihan user tidak bisa ditulis.
            use std::os::unix::fs::DirBuilderExt;
            let mut builder = std::fs::DirBuilder::new();
            builder.recursive(true).mode(0o700);
            builder.create(&paths.root)?;
            builder.create(&paths.data_dir)?;
            let probe = tempfile::Builder::new().prefix(".lumimi-write-").tempfile_in(&paths.data_dir)?;
            drop(probe);
            return Ok(paths);
        }
        #[cfg(not(target_os = "linux"))]
        {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    if dir.join("static/index.html").is_file() {
                        return Ok(Self::from_root(dir));
                    }
                }
            }
            Ok(Self::from_root(std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))))
        }
    }
}

#[cfg(target_os = "linux")]
fn linux_paths(
    exe_dir: &Path, cwd: &Path, layout: Option<&str>,
    root_override: Option<PathBuf>, static_override: Option<PathBuf>,
    xdg: Option<PathBuf>, home: Option<PathBuf>,
) -> std::io::Result<AppPaths> {
    let invalid = |s: &str| std::io::Error::new(std::io::ErrorKind::InvalidInput, s);
    let absolute = |p: Option<PathBuf>| -> std::io::Result<Option<PathBuf>> {
        match p {
            Some(p) if !p.is_absolute() => Err(invalid("LUMIMI_APP_ROOT/LUMIMI_STATIC_DIR harus absolut")),
            p => Ok(p),
        }
    };
    let root_override = absolute(root_override)?;
    let static_override = absolute(static_override)?;
    let sibling = exe_dir.join("static");
    let dev = cwd.join("agent-shell/Cargo.toml").is_file() && cwd.join("static/index.html").is_file();
    // Marker membedakan paket portable yang dipilih dari folder sistem.
    // Layout legacy sibling tetap bisa dipakai eksplisit.
    let portable = exe_dir.join(".lumimi-portable").is_file();
    let installed = || xdg.filter(|p| p.is_absolute())
        .or_else(|| home.filter(|p| p.is_absolute()).map(|p| p.join(".local/share")))
        .map(|p| p.join("lumimi"))
        .ok_or_else(|| invalid("HOME/XDG_DATA_HOME tidak valid; pilih LUMIMI_APP_ROOT"));
    let (base, assets) = match layout {
        Some("portable") => (Some(exe_dir.to_path_buf()), sibling),
        Some("dev") if dev => (Some(cwd.to_path_buf()), cwd.join("static")),
        Some("dev") => return Err(invalid("layout dev memerlukan cwd repo Lumimi")),
        Some("installed") => (None, if sibling.join("index.html").is_file() { sibling } else { PathBuf::from("/usr/share/lumimi/static") }),
        None if portable => (Some(exe_dir.to_path_buf()), sibling),
        None if dev => (Some(cwd.to_path_buf()), cwd.join("static")),
        None => (None, if sibling.join("index.html").is_file() { sibling } else { PathBuf::from("/usr/share/lumimi/static") }),
        Some(_) => return Err(invalid("LUMIMI_LAYOUT harus portable, dev, atau installed")),
    };
    let root = match root_override.or(base) { Some(p) => p, None => installed()? };
    Ok(AppPaths::from_roots(root, static_override.unwrap_or(assets)))
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    #[test]
    fn xdg_absolut_dan_layout_eksplisit() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("readonly");
        std::fs::create_dir_all(exe.join("static")).unwrap();
        std::fs::write(exe.join("static/index.html"), "fixture").unwrap();
        let cwd = tmp.path().join("random cwd");
        let home = tmp.path().join("home");
        let p = linux_paths(&exe, &cwd, None, None, None, Some("relative".into()), Some(home.clone())).unwrap();
        assert_eq!(p.root, home.join(".local/share/lumimi"));
        assert_eq!(p.static_dir, exe.join("static"));
        let p = linux_paths(&exe, &cwd, None, None, None, Some(tmp.path().join("xdg")), None).unwrap();
        assert_eq!(p.root, tmp.path().join("xdg/lumimi"));
        let p = linux_paths(&exe, &cwd, Some("portable"), None, None, None, None).unwrap();
        assert_eq!(p.root, exe);
        assert!(linux_paths(&exe, &cwd, None, Some("relative".into()), None, None, None).is_err());
        assert!(linux_paths(&exe, &cwd, Some("nonsense"), None, None, None, None).is_err());
        assert!(linux_paths(&exe, &cwd, None, None, None, None, None).is_err());
        let p = linux_paths(&exe, &cwd, Some("installed"), Some(tmp.path().join("override")), Some(tmp.path().join("assets")), None, None).unwrap();
        assert_eq!(p.root, tmp.path().join("override"));
        assert_eq!(p.static_dir, tmp.path().join("assets"));
    }
}
