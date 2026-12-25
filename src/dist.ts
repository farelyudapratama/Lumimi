// Build host-native, satu executable + static. Windows layout dan Inno Setup
// tidak bergantung pada Linux. Linux membuat portable tar.gz dan deb opsional.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { archiveLinux, assemblePortable, buildDeb, buildRpm, buildAppImage, cargoArtifact, cargoBuildArguments, hostTarget, portablePath, run, safePrevious, verifyPortable } from "./dist-package";

const repo = join(import.meta.dir,"..");
try {
  const host=hostTarget();
  const out=portablePath(repo,host);
  const deb=process.argv.includes("--deb");
  const rpm=process.argv.includes("--rpm");
  const appimage=process.argv.includes("--appimage");
  const stt=process.argv.includes("--stt");
  if ((deb || rpm || appimage) && host.platform !== "linux") throw new Error("dist:linux:packages hanya pada host Linux");
  console.log("Lumimi host-native:",host.platform,host.arch,"→",out);
  safePrevious(out);
  // Core terpisah; build tidak otomatis mengunduh aset proprietary.
  const core=join(repo,"static/js/live2dcubismcore.min.js");
  if (!existsSync(core)) throw new Error("Jalankan bun run setup:core sebelum dist");
  const build=spawnSync(process.execPath,["run",join(repo,"src/build.ts")],{cwd:repo,stdio:"inherit"});
  if(build.status!==0) throw new Error("build frontend gagal");
  // Artifact Cargo aktual, bukan target/release yang bisa stale/cross-arch.
  const binary=cargoArtifact(run("cargo",cargoBuildArguments(stt),repo));
  assemblePortable(repo,host,binary,out);
  const version=JSON.parse(readFileSync(join(repo,"package.json"),"utf8")).version;
  if(host.platform==="linux") {
    console.log("Arsip:",archiveLinux(out,host));
    if(deb) console.log("Deb:",buildDeb(repo,out,host,version));
    if(rpm) console.log("RPM:",buildRpm(repo,out,host,version));
    if(appimage) console.log("AppImage (system libraries):",buildAppImage(repo,out,host));
  } else {
    const iscc=[
      process.env.ISCC,
      join(process.env.LOCALAPPDATA??"","Programs","Inno Setup 6","ISCC.exe"),
      "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
      "C:\\Program Files\\Inno Setup 6\\ISCC.exe",
    ].find(p=>p&&existsSync(p));
    if(iscc) {
      verifyPortable(out);
      const result=spawnSync(iscc,[`/DAPP_VERSION=${version}`,"installer.iss"],{cwd:repo,stdio:"inherit"});
      if(result.status!==0) throw new Error("build installer gagal");
      console.log("Installer:",join(repo,"dist","Lumimi-Setup.exe"));
    } else console.log("ISCC tidak ditemukan; portable tetap tersedia (installer tidak diperbarui).");
  }
  console.log("Portable:",out);
} catch(e) {
  console.error("[dist]",e instanceof Error?e.message:String(e));
  process.exit(1);
}
