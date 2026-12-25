// Uji assembly binary nyata tanpa menginstal ke mesin. Hanya direktori temp.
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { archiveLinux, assemblePortable, buildDeb, buildRpm, buildAppImage, stageAppDir, hostTarget, run, verifyPortable } from "../src/dist-package";
const binary=process.argv[2];
if(!binary) throw new Error("pemakaian: bun scripts/smoke-packaging.ts <binary>");
const repo=resolve(import.meta.dir,"..");
const host=hostTarget();
const tmp=mkdtempSync(join(tmpdir(),"lumimi-pack smoke 桜-"));
try{
  const out=join(tmp,"Lumimi");
  // Legacy output before release manifests: preserve any nested user files.
  mkdirSync(join(out,"static"),{recursive:true});
  writeFileSync(join(out,"static/legacy-user.txt"),"keep legacy user file");
  assemblePortable(repo,host,resolve(binary),out);
  const backup=readdirSync(tmp).find(name=>name.startsWith(".old-lumimi-"));
  assert(backup);
  assert.equal(readFileSync(join(tmp,backup,"Lumimi/static/legacy-user.txt"),"utf8"),"keep legacy user file");
  if (host.platform === "windows") {
    const files = verifyPortable(out);
    assert(files.includes("Lumimi.exe"));
    assert(files.includes("static/index.html"));
    assert(files.includes("engines/runtime/onnxruntime.dll"));
    assert(files.includes("engines/runtime/onnxruntime_providers_shared.dll"));
    assert(!files.some(file => file === ".lumimi-portable" || file.endsWith(".so")));
    mkdirSync(join(out, "data"));
    const config = join(out, "data/config.json");
    writeFileSync(config, "synthetic user data");
    assert.throws(() => assemblePortable(repo, host, resolve(binary), out));
    assert.equal(readFileSync(config, "utf8"), "synthetic user data");
    console.log("PASS Windows portable, DirectML DLLs and data preservation");
  } else {
    smokeLinux(out);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

function smokeLinux(out: string) {
  assert(verifyPortable(out).includes(".lumimi-portable"));
  assert.equal(statSync(join(out,"Lumimi")).mode&0o111,0o111);
  const checksum=(file:string)=>createHash("sha256").update(readFileSync(file)).digest("hex");
  const checkArtifact=(file:string)=>assert.equal(readFileSync(file+".sha256","utf8").split(/\s+/)[0],checksum(file));
  const tar=archiveLinux(out,host);
  checkArtifact(tar);
  const version=JSON.parse(readFileSync(join(repo,"package.json"),"utf8")).version;
  const shouldRpm=process.argv.includes("--rpm");
  const deb=shouldRpm?null:buildDeb(repo,out,host,version);
  // Test package assembly under caller umask; use normal install/extractor
  // umask separately so extraction does not mask the archive's permissions.
  const extractArgs=(tool:string,args:string[])=>["-c",'umask 022; exec "$@"',"sh",tool,...args];
  const extraction=join(tmp,"tar unpack");mkdirSync(extraction);
  run("/bin/sh",extractArgs("tar",["-xzf",tar,"-C",extraction]),tmp);
  assert.deepEqual(verifyPortable(join(extraction,"Lumimi")),verifyPortable(out));
  assert.equal(statSync(join(extraction,"Lumimi/Lumimi")).mode&0o111,0o111);
  if(deb) {
  checkArtifact(deb);
  const pkg=join(tmp,"deb unpack");mkdirSync(pkg);
  run("/bin/sh",extractArgs("dpkg-deb",["-x",deb,pkg]),tmp);
  assert.equal(statSync(pkg).mode&0o777,0o755);
  assert(run("dpkg-deb",["--contents",deb],tmp).split("\n")[0].startsWith("drwxr-xr-x"));
  assert.equal(run("dpkg-deb",["-f",deb,"Package"],tmp).trim(),"lumimi");
  assert.equal(run("dpkg-deb",["-f",deb,"Architecture"],tmp).trim(),host.arch==="x86_64"?"amd64":"arm64");
  assert(run("dpkg-deb",["-f",deb,"Depends"],tmp).includes("libwebkit2gtk-4.1-0"));
  assert.equal(statSync(join(pkg,"usr/bin/lumimi")).mode&0o111,0o111);
  assert(existsSync(join(pkg,"usr/share/lumimi/static/index.html")));
  assert.equal(statSync(join(pkg,"usr/share/lumimi/static")).mode&0o777,0o755);
  assert.equal(statSync(join(pkg,"usr/share/lumimi/static/index.html")).mode&0o777,0o644);
  assert(!existsSync(join(pkg,"usr/share/lumimi/data")));
  const control=join(tmp,"deb control");mkdirSync(control);
  run("dpkg-deb",["-e",deb,control],tmp);
  for(const script of ["preinst","postinst","prerm","postrm"]) assert(!existsSync(join(control,script)));
  assert.equal(checksum(join(pkg,"usr/lib/lumimi/Lumimi")),checksum(join(out,"Lumimi")));
  const desktop=join(pkg,"usr/share/applications/com.lumimi.app.desktop");
  if (Bun.which("desktop-file-validate")) run("desktop-file-validate",[desktop],tmp);
  } else {
    const rpm=buildRpm(repo,out,host,version);
    checkArtifact(rpm);
    assert.equal(run("rpm",["-qp","--qf","%{NAME}",rpm],tmp).trim(),"lumimi");
    assert(run("rpm",["-qp","--requires",rpm],tmp).includes("webkit2gtk4.1"));
    assert.equal(run("rpm",["-qp","--scripts",rpm],tmp).trim(),"");
    const pkg=join(tmp,"rpm unpack");mkdirSync(pkg);
    const cpio=spawnSync("rpm2cpio",[rpm],{maxBuffer:256*1024*1024});
    assert.equal(cpio.status,0);
    const unpack=spawnSync("/bin/sh",extractArgs("cpio",["-idm","--quiet"]),{cwd:pkg,input:cpio.stdout});
    assert.equal(unpack.status,0);
    assert(existsSync(join(pkg,"usr/share/lumimi/static/index.html")));
  assert.equal(statSync(join(pkg,"usr/share/lumimi/static")).mode&0o777,0o755);
  assert.equal(statSync(join(pkg,"usr/share/lumimi/static/index.html")).mode&0o777,0o644);
    assert(!existsSync(join(pkg,"usr/share/lumimi/data")));
    assert.equal(statSync(join(pkg,"usr/bin/lumimi")).mode&0o111,0o111);
    assert.equal(checksum(join(pkg,"usr/lib/lumimi/Lumimi")),checksum(join(out,"Lumimi")));
    for(const f of ["libonnxruntime.so","libonnxruntime_providers_shared.so"]) {
      const rel="engines/runtime/"+f;
      if(existsSync(join(out,rel))) assert.deepEqual(readFileSync(join(pkg,"usr/share/lumimi",rel)),readFileSync(join(out,rel)));
    }
  }
  const appdir=join(tmp,"AppDir with space 桜");mkdirSync(appdir);
  stageAppDir(repo,out,appdir);
  assert(existsSync(join(appdir,"com.lumimi.app.desktop")));
  assert.equal(statSync(join(appdir,"AppRun")).mode&0o111,0o111);
  assert.equal(statSync(join(appdir,"usr/share/lumimi/static/index.html")).mode&0o777,0o644);
  // Replace only copied binary in temp AppDir with fixture to validate launcher.
  const fixture=join(appdir,"usr/lib/lumimi/Lumimi");
  writeFileSync(fixture,'#!/bin/sh\nprintf "%s\\n%s\\n%s\\n" "$LUMIMI_LAYOUT" "$LUMIMI_STATIC_DIR" "$1"\n');
  chmodSync(fixture,0o755);
  const env={...process.env};delete env.LUMIMI_STATIC_DIR;
  assert.equal(run(join(appdir,"AppRun"),["arg with space"],tmp,env).trim(),
    "installed\n"+join(appdir,"usr/share/lumimi/static")+"\narg with space");
  if(process.argv.includes("--appimage")) {
    const image=buildAppImage(repo,out,host);
    checkArtifact(image);
    // AppImage runtime extractor does not need FUSE mount.
    const extract=join(tmp,"appimage unpack");mkdirSync(extract);
    run("/bin/sh",extractArgs(image,["--appimage-extract"]),extract);
    assert(existsSync(join(extract,"squashfs-root/usr/share/lumimi/static/index.html")));
    assert.equal(statSync(join(extract,"squashfs-root/AppRun")).mode&0o111,0o111);
    assert.equal(checksum(join(extract,"squashfs-root/usr/lib/lumimi/Lumimi")),checksum(join(out,"Lumimi")));
    assert(!existsSync(join(extract,"squashfs-root/usr/share/lumimi/data")));
  }
  // Upgrade dry-run: paket tidak boleh menyalin user data / menghapus data.
  mkdirSync(join(out,"data"));writeFileSync(join(out,"data/config.json"),"synthetic user data");
  assert.throws(()=>assemblePortable(repo,host,resolve(binary),out));
  assert.throws(()=>archiveLinux(out,host));
  assert.throws(()=>stageAppDir(repo,out,appdir));
  assert.throws(()=>buildAppImage(repo,out,host));
  assert.throws(()=>shouldRpm?buildRpm(repo,out,host,version):buildDeb(repo,out,host,version));
  assert.equal(readFileSync(join(out,"data/config.json"),"utf8"),"synthetic user data");
  console.log("PASS tar + installed package, AppDir launcher, executable bit, dependency metadata, archive manifest, data preservation");
}
