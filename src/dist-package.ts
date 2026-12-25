// Rakit artefak host saja. Fungsi-fungsi terpisah agar smoke dapat menguji
// packaging lokal tanpa cross-build atau menginstal ke sistem pengguna.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import runtimeManifest from "../scripts/ort-runtime.json";

export type Host = { platform: "windows" | "linux"; arch: "x86_64" | "aarch64"; binary: string };
export function hostTarget(platform = process.platform, arch = process.arch): Host {
  if (platform === "win32" && arch === "x64") return {platform:"windows", arch:"x86_64", binary:"Lumimi.exe"};
  if (platform === "linux" && (arch === "x64" || arch === "arm64"))
    return {platform:"linux", arch:arch === "x64" ? "x86_64" : "aarch64", binary:"Lumimi"};
  throw new Error("Target belum didukung: " + platform + "/" + arch);
}
export function validateBinary(bytes: Buffer, host: Host): void {
  if (host.platform === "linux") {
    if (bytes.length < 64 || bytes.subarray(0,4).toString("hex") !== "7f454c46" ||
        bytes[4] !== 2 || bytes[5] !== 1 || bytes.readUInt16LE(18) !== (host.arch === "x86_64" ? 62 : 183))
      throw new Error("ELF bukan target Linux/arsitektur host");
  } else {
    if (bytes.length < 64 || bytes.toString("ascii",0,2) !== "MZ") throw new Error("bukan PE Windows");
    const p = bytes.readUInt32LE(60);
    if (p + 6 > bytes.length || bytes.toString("hex",p,p+4) !== "50450000" ||
        bytes.readUInt16LE(p+4) !== 0x8664) throw new Error("PE bukan Windows x64");
  }
}
export function run(command: string, args: string[], cwd: string, env = process.env): string {
  const result = spawnSync(command, args, {cwd, env, encoding:"utf8", maxBuffer: 64 * 1024 * 1024});
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout.slice(-8192));
    throw new Error(command + " gagal: " + (result.error?.message ?? result.status));
  }
  return result.stdout ?? "";
}
export function cargoBuildArguments(stt = false): string[] {
  const args = ["build","--release","--locked","-p","lumimi","--message-format=json-render-diagnostics"];
  if (stt) args.push("--features","engine-stt");
  return args;
}
export function cargoArtifact(stdout: string): string {
  let executable = "";
  for (const line of stdout.split("\n")) {
    try {
      const item = JSON.parse(line);
      if (item.reason === "compiler-message" && item.message?.rendered) process.stderr.write(item.message.rendered);
      if (item.reason === "compiler-artifact" && item.target?.name === "Lumimi" &&
          item.target?.kind?.includes("bin") && typeof item.executable === "string") executable = item.executable;
    } catch { /* cargo progress bukan JSON */ }
  }
  if (!executable) throw new Error("Cargo tidak melaporkan artifact Lumimi");
  return executable;
}
const GENERATED = ["static/js/bundle.js","static/js/i18n.js","static/js/live2d-view.mjs",
  "static/js/pet.js","static/js/harness-motion.mjs","static/js/live2dcubismcore.min.js"];
const HASH = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export function verifyAssets(repo: string): string[] {
  const core = join(repo, "static/js/live2dcubismcore.min.js");
  const source = existsSync(core) ? readFileSync(core,"utf8") : "";
  if (source.length < 100_000 || !["MocVersion_53","csmGetRenderOrders","GetDrawableMultiplyColors"].every(s=>source.includes(s)))
    throw new Error("Cubism Core tidak ada/kompatibel; jalankan bun run setup:core");
  const tracked = run("git", ["ls-files","-z","--","static"], repo).split("\0").filter(Boolean);
  const files = [...new Set([...tracked,...GENERATED])];
  if (!files.includes("static/index.html")) throw new Error("static dari source Git tidak lengkap");
  for (const path of files) {
    if (!path.startsWith("static/") || !lstatSync(join(repo,path)).isFile() || statSync(join(repo,path)).size === 0)
      throw new Error("aset hilang/ bukan file reguler: " + path);
  }
  return files;
}
export function safePrevious(out: string): string[] | undefined {
  if (!existsSync(out)) return;
  if (!lstatSync(out).isDirectory()) throw new Error("output bukan direktori biasa");
  const allowed = new Set(["Lumimi","Lumimi.exe","static","engines","BACA-SAYA.txt",".lumimi-portable","THIRD-PARTY-NOTICES.txt","PIXI-LICENSE.txt","RELEASE-MANIFEST.json"]);
  for (const f of readdirSync(out)) if (!allowed.has(f)) throw new Error("Output berisi data/file tambahan; pindahkan lebih dulu: " + join(out,f));
  // Output dari dist baru mempunyai manifest: file tambahan/edit di dalam
  // static atau runtime juga harus dilindungi, bukan hanya data/ top-level.
  const manifest = readdirSync(out).includes("RELEASE-MANIFEST.json") ? checkManifest(out) : undefined;
  const engines = join(out,"engines");
  if (existsSync(engines)) {
    if (!lstatSync(engines).isDirectory() || readdirSync(engines).some(x=>x !== "runtime"))
      throw new Error("Output berisi model/data engines; pindahkan lebih dulu");
  }
  return manifest;
}
function publish(stage: string, out: string): void {
  safePrevious(out);
  const backup = mkdtempSync(join(dirname(out),".old-lumimi-"));
  const old = join(backup,"Lumimi");
  let keepBackup = false;
  try {
    const legacy = existsSync(out) && !existsSync(join(out,"RELEASE-MANIFEST.json"));
    if (existsSync(out)) renameSync(out,old);
    try {
      renameSync(stage,out);
      // Output sebelum manifest diperkenalkan tidak bisa dipastikan bebas
      // perubahan user. Simpan backup satu kali (Windows maupun Linux).
      if (legacy) {
        keepBackup = true;
        console.log("Output lama tanpa manifest disimpan di:",old);
      } else if (existsSync(old)) {
        // Aplikasi portable bisa menulis di sela check dan rename.
        // Jangan hapus backup bila isi berubah pada saat publikasi.
        try { safePrevious(old); }
        catch { keepBackup = true; console.log("Output lama berubah; disimpan di:",old); }
      }
    }
    catch (e) {
      if (existsSync(old)) {
        try { renameSync(old,out); }
        catch { keepBackup = true; console.error("Output lama aman di:",old); }
      }
      throw e;
    }
  } finally { if (!keepBackup) rmSync(backup,{recursive:true,force:true}); }
}
export function portablePath(repo: string, host: Host) {
  return host.platform === "windows" ? join(repo,"dist","Lumimi") : join(repo,"dist","linux-"+host.arch,"Lumimi");
}
export function assemblePortable(repo: string, host: Host, binary: string, out: string): void {
  validateBinary(readFileSync(binary),host);
  const files = verifyAssets(repo);
  safePrevious(out);
  mkdirSync(dirname(out),{recursive:true});
  const stage = mkdtempSync(join(dirname(out),".lumimi-stage-"));
  try {
    for (const f of files) {
      const dst = join(stage,f);
      mkdirSync(dirname(dst),{recursive:true});
      cpSync(join(repo,f),dst);
    }
    cpSync(binary, join(stage,host.binary));
    if (host.platform === "linux") {
      chmodSync(join(stage,host.binary),0o755);
      writeFileSync(join(stage,".lumimi-portable"),"portable\n");
    }
    const key = `${host.platform}-${host.arch}` as keyof typeof runtimeManifest;
    const rt = runtimeManifest[key];
    const source = join(repo,"engines/runtime");
    const all = rt ? [...rt.files,...rt.notices] : [];
    if (all.length && all.every(f=>{
      const p=join(source,f.name);
      return existsSync(p) && lstatSync(p).isFile() && statSync(p).size === f.size && HASH(readFileSync(p)) === f.sha256;
    })) {
      const dst=join(stage,"engines/runtime");
      mkdirSync(dst,{recursive:true});
      for (const f of all) cpSync(join(source,f.name),join(dst,f.name));
      console.log("  Runtime host + notice ikut disalin:",rt.description);
    } else console.log("  Runtime tidak lengkap/terverifikasi; opsional bun run setup:ort. TTS dapat mengunduh on-demand.");
    const pixi=join(repo,"node_modules/pixi.js/LICENSE");
    if (existsSync(pixi)) cpSync(pixi,join(stage,"PIXI-LICENSE.txt"));
    writeFileSync(join(stage,"THIRD-PARTY-NOTICES.txt"),
      "Lumimi memakai PixiJS (MIT, lihat PIXI-LICENSE.txt), Live2D Cubism SDK Framework/Core (lisensi Live2D), serta ONNX Runtime (MIT; notice bersama runtime bila dibundel). Periksa syarat distribusi Cubism SDK untuk produk sebelum membagikan paket.\n"+
      "https://www.live2d.com/en/sdk/license/\nhttps://github.com/microsoft/onnxruntime\nhttps://github.com/pixijs/pixijs\n");
    writeFileSync(join(stage,"BACA-SAYA.txt"),[
      "Lumimi — portable", "", "Jalankan "+host.binary+" dari folder ini (satu proses).",
      host.platform === "linux" ? "Linux: pastikan GTK3/WebKitGTK 4.1 dan library runtime tersedia; paket harus sesuai arsitektur dan glibc. Jalankan ./Lumimi." : "Windows: WebView2 diperlukan (bawaan Windows 10/11).",
      "Simpan folder portable di lokasi writable. Data dibuat di data/; state Agent dan engine models juga dapat berada di root.",
      "Model dan API key tidak ikut paket. Impor model sendiri atau gunakan Chat/Agenda tanpa model."
    ].join("\n")+"\n");
    createManifest(stage);
    publish(stage,out);
  } finally {
    if (existsSync(stage)) rmSync(stage,{recursive:true,force:true});
  }
}
type ManifestEntry = {path: string; sha256: string; size: number};
function walk(root: string, relative=""): string[] {
  return readdirSync(join(root,relative)).flatMap(name=>{
    const path=relative ? relative+"/"+name : name;
    const stat=lstatSync(join(root,path));
    if(stat.isDirectory()) return walk(root,path);
    if(!stat.isFile()) throw new Error("file non-reguler di paket: "+path);
    return [path];
  }).sort();
}
function createManifest(root: string) {
  const list=walk(root).map(path=>{
    const bytes=readFileSync(join(root,path));
    return {path,sha256:HASH(bytes),size:bytes.length};
  });
  writeFileSync(join(root,"RELEASE-MANIFEST.json"),JSON.stringify(list,null,2)+"\n");
}
function checkManifest(root: string): string[] {
  const file=join(root,"RELEASE-MANIFEST.json");
  if(!lstatSync(file).isFile()) throw new Error("Manifest bukan file reguler");
  const list=JSON.parse(readFileSync(file,"utf8")) as ManifestEntry[];
  if(!Array.isArray(list) || list.some(f=>!f || typeof f.path!=="string" ||
      typeof f.size!=="number" || !/^[a-f0-9]{64}$/.test(f.sha256)))
    throw new Error("Manifest paket tidak valid");
  const paths=list.map(f=>f.path);
  const expected=[...paths,"RELEASE-MANIFEST.json"].sort();
  if(JSON.stringify(walk(root))!==JSON.stringify(expected)) throw new Error("Paket berisi file di luar manifest; jangan bagikan.");
  for(const f of list) {
    if(f.path.startsWith("/") || f.path.split("/").some(p=>p===".." || p==="") || f.path.includes("\\"))
      throw new Error("Path manifest tidak valid");
    const bytes=readFileSync(join(root,f.path));
    if(bytes.length!==f.size || HASH(bytes)!==f.sha256) throw new Error("Checksum paket tidak sesuai: "+f.path);
  }
  return expected;
}
export function verifyPortable(root: string): string[] {
  const files=safePrevious(root);
  // Manifest wajib untuk distribusi (legacy hanya dapat di-backup).
  if(!files) throw new Error("Manifest paket tidak ditemukan");
  return files;
}
export function archiveLinux(out: string, host: Host): string {
  if (host.platform !== "linux") throw new Error("arsip tar hanya untuk Linux");
  const file=join(dirname(out),"Lumimi-linux-"+host.arch+".tar.gz");
  const tmp=file+".tmp";
  try {
    // Daftar file eksplisit: data yang mungkin dibuat saat aplikasi baru
    // diluncurkan tidak pernah ikut arsip, bahkan jika muncul setelah check.
    const files=verifyPortable(out).map(f=>"Lumimi/"+f);
    run("tar",["-czf",tmp,"-C",dirname(out),"--no-recursion","--",...files],dirname(out));
    renameSync(tmp,file);
    writeFileSync(file+".sha256",HASH(readFileSync(file))+"  "+file.split(/[\\/]/).pop()+"\n");
  } finally { if(existsSync(tmp)) rmSync(tmp); }
  return file;
}
export function glibcMinimum(readelf: string): string {
  const versions=Array.from(readelf.matchAll(/GLIBC_(\d+)\.(\d+)/g),m=>[Number(m[1]),Number(m[2])]);
  versions.sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
  if(!versions.length) throw new Error("versi GLIBC tidak ditemukan");
  return versions[0].join(".");
}
// Layout installed bersama deb/RPM/AppDir, tanpa data pengguna.
export function stageInstalledTree(repo: string, portable: string, stage: string) {
  const files=verifyPortable(portable);
  for(const p of ["usr/bin","usr/lib/lumimi","usr/share/lumimi","usr/share/applications","usr/share/icons/hicolor/128x128/apps","usr/share/doc/lumimi"]) mkdirSync(join(stage,p),{recursive:true});
    cpSync(join(portable,"Lumimi"),join(stage,"usr/lib/lumimi/Lumimi"));
    chmodSync(join(stage,"usr/lib/lumimi/Lumimi"),0o755);
    for(const f of files.filter(f=>f.startsWith("static/")||f.startsWith("engines/runtime/"))) {
      const dest=join(stage,"usr/share/lumimi",f);
      mkdirSync(dirname(dest),{recursive:true});
      cpSync(join(portable,f),dest);
    }
    for(const name of ["THIRD-PARTY-NOTICES.txt","PIXI-LICENSE.txt","BACA-SAYA.txt"])
      if(existsSync(join(portable,name))) cpSync(join(portable,name),join(stage,"usr/share/doc/lumimi",name));
    cpSync(join(repo,"agent-shell/icons/128x128.png"),join(stage,"usr/share/icons/hicolor/128x128/apps/lumimi.png"));
    writeFileSync(join(stage,"usr/bin/lumimi"),'#!/bin/sh\nexport LUMIMI_LAYOUT=installed\nexport LUMIMI_STATIC_DIR="${LUMIMI_STATIC_DIR:-/usr/share/lumimi/static}"\nexec /usr/lib/lumimi/Lumimi "$@"\n',{mode:0o755});
    writeFileSync(join(stage,"usr/share/applications/com.lumimi.app.desktop"),"[Desktop Entry]\nType=Application\nName=Lumimi\nExec=lumimi\nIcon=lumimi\nTerminal=false\nCategories=Utility;\n");
    // System install payload must be readable by non-owner users even if
    // developer has umask 077 or private checkout files. Never alter source.
    const execs = new Set(["usr/bin/lumimi","usr/lib/lumimi/Lumimi"]);
    const normalize = (rel = "") => {
      const path=join(stage,rel);
      if(lstatSync(path).isDirectory()) {
        chmodSync(path,0o755);
        for(const name of readdirSync(path)) normalize(rel ? rel+"/"+name : name);
      } else chmodSync(path,execs.has(rel)?0o755:0o644);
    };
    normalize();
}
export function stageAppDir(repo: string, portable: string, stage: string) {
  stageInstalledTree(repo,portable,stage);
  cpSync(join(stage,"usr/share/applications/com.lumimi.app.desktop"),join(stage,"com.lumimi.app.desktop"));
  cpSync(join(stage,"usr/share/icons/hicolor/128x128/apps/lumimi.png"),join(stage,"lumimi.png"));
  cpSync(join(stage,"lumimi.png"),join(stage,".DirIcon"));
  // AppImage ini memakai library sistem, bukan klaim bundle GTK/WebKit.
  // Mount bisa berubah pada setiap launch; AppRun menghitung resource path.
  writeFileSync(join(stage,"AppRun"),'#!/bin/sh\nset -eu\nROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexport LUMIMI_LAYOUT=installed\nexport LUMIMI_STATIC_DIR="${LUMIMI_STATIC_DIR:-$ROOT/usr/share/lumimi/static}"\nexec "$ROOT/usr/lib/lumimi/Lumimi" "$@"\n',{mode:0o755});
  chmodSync(join(stage,"AppRun"),0o755);
}
export function buildRpm(repo: string, portable: string, host: Host, version: string): string {
  if(host.platform!=="linux" || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error("RPM preview membutuhkan host Linux dan versi semver tanpa suffix");
  const tmp=mkdtempSync(join(dirname(portable),".rpm-stage-"));
  try {
    const stage=join(tmp,"source");mkdirSync(stage);
    stageInstalledTree(repo,portable,stage);
    const top=join(tmp,"rpmbuild");for(const sub of ["BUILD","BUILDROOT","RPMS","SOURCES","SPECS","SRPMS"]) mkdirSync(join(top,sub),{recursive:true});
    const spec=join(top,"SPECS/lumimi.spec");
    // Jangan strip/repack runtime ORT karena loader memeriksa byte hash.
    // Tidak ada script install/remove, dan dependency scanner tetap aktif.
    writeFileSync(spec,`%global debug_package %{nil}
%global __os_install_post %{nil}
Name: lumimi
Version: ${version}
Release: 1
Summary: Lumimi desktop companion (Linux preview)
License: LicenseRef-Lumimi
BuildArch: ${host.arch}
Requires: webkit2gtk4.1, gtk3, libsoup3
Recommends: libnotify
%description
Lumimi native desktop application. Persistent user data is stored in XDG.
%install
mkdir -p "%{buildroot}"
cp -a "$LUMIMI_RPM_STAGE"/. "%{buildroot}/"
%files
/usr/bin/lumimi
/usr/lib/lumimi/
/usr/share/lumimi/
/usr/share/applications/com.lumimi.app.desktop
/usr/share/icons/hicolor/128x128/apps/lumimi.png
/usr/share/doc/lumimi/
`);
    run("rpmbuild",["-bb","--define","_topdir "+top,spec],repo,{...process.env,LUMIMI_RPM_STAGE:stage});
    const rpm=join(top,"RPMS",host.arch,`lumimi-${version}-1.${host.arch}.rpm`);
    if(!existsSync(rpm)) throw new Error("RPM belum ditemukan");
    const out=join(dirname(portable),`lumimi-${version}-1.${host.arch}.rpm`);
    renameSync(rpm,out);
    writeFileSync(out+".sha256",HASH(readFileSync(out))+"  "+out.split("/").pop()+"\n");
    return out;
  } finally {rmSync(tmp,{recursive:true,force:true});}
}
export function buildAppImage(repo: string, portable: string, host: Host): string {
  if(host.platform!=="linux") throw new Error("AppImage Linux-only");
  const tmp=mkdtempSync(join(dirname(portable),".appimage-stage-"));
  const path=join(dirname(portable),`Lumimi-${host.arch}.AppImage`);
  try{
    const appdir=join(tmp,"Lumimi.AppDir");mkdirSync(appdir);
    stageAppDir(repo,portable,appdir);
    // Tool hanya dipakai bila sengaja disiapkan di host; tidak unduh
    // executable tak terpin, tidak menonaktifkan sandbox, tidak paksa FUSE.
    const tool=process.env.APPIMAGETOOL ?? Bun.which("appimagetool");
    if(!tool) throw new Error("appimagetool belum tersedia; set APPIMAGETOOL ke tool resmi lokal");
    const dest=join(tmp,"Lumimi.AppImage");
    const args=["--no-appstream","--mksquashfs-opt=-processors","--mksquashfs-opt=2"];
    const runtime=process.env.APPIMAGE_RUNTIME_FILE;
    if(runtime) {
      validateBinary(readFileSync(runtime),host);
      args.push("--runtime-file",runtime);
    }
    run(tool,[...args,appdir,dest],repo,{...process.env,ARCH:host.arch});
    validateBinary(readFileSync(dest),host);
    chmodSync(dest,0o755);
    renameSync(dest,path);
    writeFileSync(path+".sha256",HASH(readFileSync(path))+"  "+path.split("/").pop()+"\n");
    return path;
  }finally{rmSync(tmp,{recursive:true,force:true});}
}
export function buildDeb(repo: string, portable: string, host: Host, version: string): string {
  if (host.platform!=="linux" || !/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.+~-]+)?$/.test(version)) throw new Error("target/versi deb tidak valid");
  const files=verifyPortable(portable);
  const arch=host.arch==="x86_64"?"amd64":"arm64";
  // Bundled ORT .so may have a higher GLIBC floor than the shell itself.
  const elfFiles=["Lumimi",...files.filter(f=>f.startsWith("engines/runtime/") && f.endsWith(".so"))];
  const glibc=glibcMinimum(elfFiles.map(f=>run("readelf",["--version-info",join(portable,f)],repo)).join("\n"));
  const dest=join(dirname(portable),`lumimi_${version}_${arch}.deb`);
  const stage=mkdtempSync(join(dirname(portable),".deb-stage-"));
  try {
    // dpkg archives the staging root mode too; never ship ./ as 0700.
    chmodSync(stage,0o755);
    stageInstalledTree(repo,portable,stage);
    mkdirSync(join(stage,"DEBIAN"),{recursive:true});
    chmodSync(join(stage,"DEBIAN"),0o755);
    writeFileSync(join(stage,"DEBIAN/control"),`Package: lumimi
Version: ${version}
Architecture: ${arch}
Maintainer: Lumimi
Section: utils
Priority: optional
Depends: libc6 (>= ${glibc}), libgcc-s1, libgtk-3-0t64 | libgtk-3-0, libwebkit2gtk-4.1-0, libjavascriptcoregtk-4.1-0, libwayland-client0, libdbus-1-3, libsoup-3.0-0, libcairo2
Recommends: libnotify-bin, xdg-desktop-portal, gstreamer1.0-plugins-base, gstreamer1.0-plugins-good
Description: Lumimi desktop companion (Linux preview)
 Local Tauri/WebKitGTK application. User data is kept outside the package.
`);
    chmodSync(join(stage,"DEBIAN/control"),0o644);
    // Tanpa maintainer script: uninstall/upgrade tidak menyentuh home user.
    run("dpkg-deb",["--root-owner-group","-Zgzip","-z6","--build",stage,dest+".tmp"],repo);
    renameSync(dest+".tmp",dest);
    writeFileSync(dest+".sha256",HASH(readFileSync(dest))+"  "+dest.split("/").pop()+"\n");
  } finally {
    rmSync(stage,{recursive:true,force:true});
    if(existsSync(dest+".tmp")) rmSync(dest+".tmp");
  }
  return dest;
}
