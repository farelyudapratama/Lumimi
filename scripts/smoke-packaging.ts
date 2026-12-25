// Uji assembly binary nyata tanpa menginstal ke mesin. Hanya direktori temp.
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { strict as assert } from "node:assert";
import { archiveLinux, assemblePortable, buildDeb, hostTarget, run, verifyPortable } from "../src/dist-package";
const binary=process.argv[2];
if(!binary) throw new Error("pemakaian: bun scripts/smoke-packaging.ts <binary>");
const repo=resolve(import.meta.dir,"..");
const host=hostTarget();
assert.equal(host.platform,"linux");
const tmp=mkdtempSync(join(tmpdir(),"lumimi-pack-smoke-"));
try{
  const out=join(tmp,"Lumimi");
  assemblePortable(repo,host,resolve(binary),out);
  assert(verifyPortable(out).includes(".lumimi-portable"));
  assert.equal(statSync(join(out,"Lumimi")).mode&0o111,0o111);
  const tar=archiveLinux(out,host);
  const version=JSON.parse(readFileSync(join(repo,"package.json"),"utf8")).version;
  const deb=buildDeb(repo,out,host,version);
  const extraction=join(tmp,"tar unpack");mkdirSync(extraction);
  run("tar",["-xzf",tar,"-C",extraction],tmp);
  assert.deepEqual(verifyPortable(join(extraction,"Lumimi")),verifyPortable(out));
  assert.equal(statSync(join(extraction,"Lumimi/Lumimi")).mode&0o111,0o111);
  const pkg=join(tmp,"deb unpack");mkdirSync(pkg);
  run("dpkg-deb",["-x",deb,pkg],tmp);
  assert.equal(run("dpkg-deb",["-f",deb,"Package"],tmp).trim(),"lumimi");
  assert.equal(run("dpkg-deb",["-f",deb,"Architecture"],tmp).trim(),host.arch==="x86_64"?"amd64":"arm64");
  assert(run("dpkg-deb",["-f",deb,"Depends"],tmp).includes("libwebkit2gtk-4.1-0"));
  assert.equal(statSync(join(pkg,"usr/bin/lumimi")).mode&0o111,0o111);
  assert(existsSync(join(pkg,"usr/share/lumimi/static/index.html")));
  assert(!existsSync(join(pkg,"usr/share/lumimi/data")));
  const desktop=join(pkg,"usr/share/applications/com.lumimi.app.desktop");
  if (Bun.which("desktop-file-validate")) run("desktop-file-validate",[desktop],tmp);
  // Upgrade dry-run: paket tidak boleh menyalin user data / menghapus data.
  mkdirSync(join(out,"data"));writeFileSync(join(out,"data/config.json"),"synthetic user data");
  assert.throws(()=>assemblePortable(repo,host,resolve(binary),out));
  assert.throws(()=>archiveLinux(out,host));
  assert.throws(()=>buildDeb(repo,out,host,version));
  assert.equal(readFileSync(join(out,"data/config.json"),"utf8"),"synthetic user data");
  console.log("PASS portable tar + deb, executable bit, dependency metadata, archive manifest, data preservation");
} finally {rmSync(tmp,{recursive:true,force:true});}
