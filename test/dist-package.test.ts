import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cargoArtifact, cargoBuildArguments, glibcMinimum, hostTarget, portablePath, safePrevious, validateBinary } from "../src/dist-package";

describe("dist host isolation",()=>{
  it("Windows x64 tidak memilih paket Linux; Linux x64/arm64 punya output berbeda",()=>{
    expect(hostTarget("win32","x64").binary).toBe("Lumimi.exe");
    expect(portablePath("repo", hostTarget("win32","x64"))).toBe(join("repo", "dist", "Lumimi"));
    expect(portablePath("repo", hostTarget("linux","x64"))).toBe(join("repo", "dist", "linux-x86_64", "Lumimi"));
    expect(portablePath("repo", hostTarget("linux","arm64"))).toBe(join("repo", "dist", "linux-aarch64", "Lumimi"));
    expect(()=>hostTarget("darwin","arm64")).toThrow();
  });
  it("ELF dan PE beda magic serta mesin; reject stale cross-arch artifact",()=>{
    const elf=Buffer.alloc(64);
    elf.set([0x7f,0x45,0x4c,0x46,2,1]); elf.writeUInt16LE(62,18);
    expect(()=>validateBinary(elf,hostTarget("linux","x64"))).not.toThrow();
    expect(()=>validateBinary(elf,hostTarget("linux","arm64"))).toThrow();
    expect(()=>validateBinary(elf,hostTarget("win32","x64"))).toThrow();
    const pe=Buffer.alloc(128);pe.write("MZ");pe.writeUInt32LE(64,60);pe.write("PE\0\0",64);pe.writeUInt16LE(0x8664,68);
    expect(()=>validateBinary(pe,hostTarget("win32","x64"))).not.toThrow();
    expect(()=>validateBinary(pe,hostTarget("linux","x64"))).toThrow();
  });
  it("STT native opt-in, target tetap host build tanpa cross-compiler",()=>{
    expect(cargoBuildArguments()).not.toContain("--features");
    expect(cargoBuildArguments()).not.toContain("--target");
    expect(cargoBuildArguments(true).slice(-2)).toEqual(["--features","engine-stt"]);
  });
  it("Cargo artifact aktual bukan target/release hardcode",()=>{
    expect(cargoArtifact(JSON.stringify({reason:"compiler-artifact",target:{name:"Lumimi",kind:["bin"]},executable:"custom/DIR/Lumimi.exe"}))).toBe("custom/DIR/Lumimi.exe");
    expect(()=>cargoArtifact("{}")).toThrow();
  });
  it("versi glibc per komponen bukan sort string",()=>{
    expect(glibcMinimum("GLIBC_2.9 GLIBC_2.34 GLIBC_2.3")).toBe("2.34");
    expect(()=>glibcMinimum("GLIBCXX")).toThrow();
  });
  it("manifest menghalangi file nested tambahan dan edit aset (jangan hapus hasil kerja user)",()=>{
    const p=mkdtempSync(join(tmpdir(),"lumimi-dist-nested-"));
    try{
      mkdirSync(join(p,"static"));
      const payload="bundle";
      const asset=join(p,"static/test.js");
      writeFileSync(asset,payload);
      writeFileSync(join(p,"RELEASE-MANIFEST.json"),JSON.stringify([
        {path:"static/test.js",size:payload.length,sha256:createHash("sha256").update(payload).digest("hex")}
      ]));
      expect(()=>safePrevious(p)).not.toThrow();
      const extra=join(p,"static/user-notes.txt");writeFileSync(extra,"notes");
      expect(()=>safePrevious(p)).toThrow();
      rmSync(extra);writeFileSync(asset,"BUNDLE");
      expect(()=>safePrevious(p)).toThrow();
    }finally{rmSync(p,{recursive:true,force:true});}
  });
  it("output portable lama dengan data/ atau engine model tidak boleh dihapus",()=>{
    const p=mkdtempSync(join(tmpdir(),"lumimi-dist-test-"));
    try{
      const out=join(p,"Lumimi");mkdirSync(out);
      writeFileSync(join(out,"Lumimi"),"binary");
      expect(()=>safePrevious(out)).not.toThrow();
      mkdirSync(join(out,"data"));
      expect(()=>safePrevious(out)).toThrow();
      rmSync(join(out,"data"),{recursive:true});
      mkdirSync(join(out,"engines/models"),{recursive:true});
      expect(()=>safePrevious(out)).toThrow();
    }finally{rmSync(p,{recursive:true,force:true});}
  });
});
