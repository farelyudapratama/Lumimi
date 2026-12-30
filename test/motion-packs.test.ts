import { expect, test } from "bun:test";
import { evaluateAsset, FIELD_BOUNDS } from "../src/client/animation/motion-dsl";
import { MotionRegistry } from "../src/client/animation/motion-registry";
import { MotionRuntime } from "../src/client/animation/motion-runtime";
import { packMotions } from "../src/client/motion-packs";
import pack from "../src/client/motion-packs/lumine.json";
import eyes from "../src/client/motion-packs/lumine-eyes.json";
import deepseek from "../src/client/motion-packs/deepseekchan.json";
import { scenes } from "../src/client/motion-packs/deepseek-scenes";
import { palmPreview } from "../src/live2d/palm";

const t = (key: string) => key;
const motions = packMotions(pack.mocSha256, t);

test("gestur bicara memilih paket aktif menurut durasi dan konteks tanpa mengambil alih bibir", () => {
  const r = MotionRegistry.createRegistry();
  r.registerPack(deepseek.mocSha256, t);
  expect(r.speechMotion("Ya", "normal", 0.6, 0)).toBeUndefined();
  const a = r.speechMotion("Ada dua pilihan.", "normal", 5, 0)!;
  const b = r.speechMotion("Aku jelaskan.", "normal", 5, 0)!;
  const c = r.speechMotion("Ini contohnya.", "normal", 5, 0)!;
  expect(new Set([a.id, b.id, c.id]).size).toBe(3);
  expect(a.duration).toBeLessThanOrEqual(5);
  expect(r.speechMotion("Kenapa?", "normal", 2.5, 0)?.speech).toContain("question");
  const surprised = r.speechMotion("Wah!", "kaget", 2, 0)!;
  expect(surprised.speech).toContain("kaget");
  let now = 0;
  const runtime = new MotionRuntime(r, {now: () => now, applyPoseDelta() {}, clearPoseDelta() {}});
  try {
    expect(runtime.play(surprised.id, {speechGesture:true})).toBe(true);
    now = 800;
    expect(runtime.sampleForTest()?.roles.mouthOpen).toBeUndefined();
    expect(runtime.play(a.id, {fromLLM:true, fitToMs:12000})).toBe(true);
    now += 8000;
    expect(runtime.sampleForTest()?.amp).toBe(0);
  } finally { runtime.stopAll(); }
  r.clearModelMotions();
  r.registerPack("tanpa-paket", t);
  expect(r.speechMotion("Kenapa?", "normal", 5, 0)).toBeUndefined();
});

const rig = {
  roles: { eyeLOpen: "m_002", eyeROpen: "m_001" },
  ranges: {
    m_002: { min: 0, def: 75, max: 100 },
    m_001: { min: -1, def: 0, max: 1 },
    ...Object.fromEntries(Object.values(eyes.effects).map(id => [id, { min: 0, def: 0, max: 1 }])),
  },
};

test("lambaian: hanya mesh tangan rig cocok yang dibalik, lalu dipulihkan walau draw gagal", () => {
  const { base, fingers, wrist, knuckles } = deepseek.palm;
  const ids = [base, ...fingers, "manset"];
  const verts = ids.map(() => new Float32Array(64));
  for (const i of knuckles) verts[0][2 * i + 1] = 1;
  for (const i of wrist) verts[0][2 * i + 1] = 0;
  verts[1].set([1, 2]);
  verts.at(-1)!.set([3, 4]);
  const before = verts.map(v => v.slice());
  expect(palmPreview(pack.mocSha256, ids, verts)).toBeNull();
  expect(palmPreview(deepseek.mocSha256, ids.slice(1), verts)).toBeNull();
  const palm = palmPreview(deepseek.mocSha256, ids, verts)!;
  expect(() => palm.draw(() => {
    expect(verts[1][0]).toBe(-1);
    expect(verts[1][1]).toBe(2);
    expect(verts.at(-1)![0]).toBe(3);
    throw Error("uji pemulihan");
  })).toThrow("uji pemulihan");
  expect(verts).toEqual(before);
  const r = MotionRegistry.createRegistry();
  r.registerPack(deepseek.mocSha256, t, [], { ...rig, ranges: {
    ...rig.ranges, [palm.param]: { min: 0, def: 0, max: 1 },
  } });
  const runtime = new MotionRuntime(r, { applyPoseDelta() {}, clearPoseDelta() {} });
  try {
    runtime.play("deepseekchan_wave", { priority: 80 });
    runtime.play("deepseekchan_thanks", { priority: 50 });
    expect(palm.matches(runtime.packOwner(palm.param))).toBe(true);
    runtime.play("deepseekchan_ta_da", { priority: 80 });
    expect(palm.matches(runtime.packOwner(palm.param))).toBe(true);
    runtime.play("deepseekchan_promise", { priority: 90 });
    expect(runtime.packOwner(palm.param)).toBe("deepseekchan_promise");
    expect(palm.matches(runtime.packOwner(palm.param))).toBe(false);
  } finally { runtime.stopAll(); }
  expect(runtime.packOwner(palm.param)).toBeUndefined();
});

test("klip khusus: semua kurva punya pengikat, waktu berurutan dan nilai dalam batas", () => {
  const extra = [...deepseek.extra, ...scenes];
  expect(new Set(extra.map(c => c.id)).size).toBe(42);
  expect(new Set(extra.map(c => JSON.stringify(c.eyes.both))).size).toBe(42);
  const check = (points: number[], duration: number, limit: number) => {
    expect(points.length % 2).toBe(0);
    for (let i = 0; i < points.length; i += 2) {
      expect(points[i]).toBeGreaterThan(i ? points[i - 2] : 0);
      expect(points[i]).toBeLessThan(duration);
      expect(Math.abs(points[i + 1])).toBeLessThanOrEqual(limit);
    }
  };
  for (const c of extra) {
    for (const [field, points] of Object.entries(c.curves)) check(points, c.duration, FIELD_BOUNDS[field]);
    for (const points of Object.values(c.eyes)) check(points, c.duration, 1);
  }
  for (const { duration, accents } of [...extra, ...Object.entries(deepseek.accents).map(([id, accents]) =>
    ({ duration: pack.clips.find(c => c.id === id)!.duration, accents }))]) {
    for (const [field, points] of Object.entries(accents)) {
      expect(Object.hasOwn(deepseek.effects, field)).toBe(true);
      check(points, duration, 1);
    }
  }
});

test("DeepSeek-chan: 44 adaptasi dan 42 klip khusus, efek lokal dan pergantian paket", () => {
  const r = MotionRegistry.createRegistry();
  const ranges = {
    ...rig.ranges,
    ...Object.fromEntries(Object.values(deepseek.effects).map(id => [id, { min: 0, def: 0, max: 1 }])),
    [deepseek.effects.progress]: { min: 0, def: 0, max: 8 },
    ...Object.fromEntries(Object.values(deepseek.drivers).map(({ id }) => [id, { min: -10, def: 0, max: 10 }])),
  };
  r.registerPack(deepseek.mocSha256, t, [], { ...rig, ranges });
  expect(r.list()).toHaveLength(86);
  expect(r.list().filter(a => a.reaction === "idle")).toHaveLength(10);
  expect(r.get("deepseekchan_bonk")?.reaction).toBeUndefined();
  for (const a of r.list()) {
    expect(a.id.startsWith("deepseekchan_")).toBe(true);
    for (const tr of a.tracks) {
      if (tr.kind === "param") {
        expect(Object.values(eyes.effects)).not.toContain(tr.param!);
        expect(tr.keys[0].v).toBe(tr.keys.at(-1)!.v);
      } else {
        expect(["browLF", "browRF", "smileL", "bodyY", "bodyZ"]).not.toContain(tr.target!);
      }
    }
  }
  const pose = (id: string, sec: number) => evaluateAsset(r.get(`deepseekchan_${id}`)!, sec, 1);
  const fx = deepseek.effects;
  expect(pose("bonk", 1.9).params[fx.basin]).toBe(1);
  expect(pose("bonk", 1.9).params[fx.dizzy]).toBe(1);
  expect(pose("ta_da", 2).params[fx.hand]).toBe(1);
  expect(pose("ta_da", 2).params[fx.point]).toBe(1);
  expect(pose("lesson", 2.6).params[fx.grass]).toBe(1);
  expect(pose("caught", 2).params[fx.sweat]).toBe(1);
  expect(pose("caught", 2).params[fx.showA]).toBe(1);
  expect(pose("caught", 2).params[fx.showB]).toBe(0);
  expect(pose("caught", 2.45).params[fx.showB]).toBe(1);
  expect(pose("happytears", 1.94).params[fx.fallR]).toBe(1);
  expect(pose("happytears", 1.94).params[fx.fallL]).toBe(0);
  expect(Array.from({ length: 9 }, (_, i) => pose("buffer", 0.34 + i * 0.25).params[deepseek.effects.progress]))
    .toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
  for (const id of ["buffer", "reboot"]) {
    const phase = r.get(`deepseekchan_${id}`)!.tracks.find(tr => tr.param === deepseek.effects.progress)!;
    expect(phase.interp).toBe("stepped");
    expect(phase.keys.every(k => Number.isInteger(k.v))).toBe(true);
  }
  for (const clip of r.list()) {
    for (const track of clip.tracks) {
      if (["hand", "point", "grass"].includes(track.label ?? "")) expect(track.interp).toBe("stepped");
    }
  }
  expect(pose("shy", 0.76).params[deepseek.effects.blush]).toBe(1);
  expect(pose("explain", 1.1).params[deepseek.effects.point]).toBe(1);
  expect(pose("grass", 2).params[deepseek.effects.grass]).toBe(1);
  expect(pose("promise", 2).params[deepseek.effects.hand]).toBe(1);
  expect(pose("professor", 1.5).params[deepseek.effects.glasses]).toBe(1);
  expect(pose("grin", 1.2).params.m_001).toBe(-1);
  expect(pose("tease", 1.2).params.m_002).toBe(0);
  expect(pose("greet", 0.82).params[deepseek.drivers.bodyY.id]).toBeCloseTo(-10 / 3, 3);
  expect(pose("greet", 0.2).roles.ey).toBePositive();
  expect(r.nextReaction("question")?.id).toBe("deepseekchan_wait");
  r.registerPack(pack.mocSha256, t);
  expect(r.has("deepseekchan_greet")).toBe(false);
  expect(r.has("deepseekchan_explain")).toBe(false);
  expect(r.list()).toHaveLength(44);
});

test("kelopak: 44 koreografi berbeda, skala aktual, pulang ke posisi istirahat", () => {
  const assets = packMotions(pack.mocSha256, t, rig);
  expect(assets.length).toBe(44);
  expect(new Set(Object.values(eyes.clips).map(e => JSON.stringify(e.both))).size).toBe(44);
  for (const asset of assets) {
    const eye = eyes.clips[asset.id.slice(pack.prefix.length + 1) as keyof typeof eyes.clips];
    for (const points of Object.values(eye) as number[][]) {
      expect(points.length % 2).toBe(0);
      for (let i = 0; i < points.length; i += 2) {
        expect(points[i]).toBeGreaterThan(i ? points[i - 2] : 0);
        expect(points[i]).toBeLessThan(asset.duration);
        expect(Math.abs(points[i + 1])).toBeLessThanOrEqual(1);
      }
    }
    for (const id of Object.values(rig.roles)) {
      const tr = asset.tracks.find(tr => tr.param === id)!;
      const rest = rig.ranges[id as keyof typeof rig.ranges].def;
      expect(tr.keys[0].v).toBe(rest);
      expect(tr.keys.at(-1)?.v).toBe(rest);
      expect(tr.keys.some(k => k.v < rest)).toBe(true);
    }
  }
  const pose = (id: string, sec: number) =>
    evaluateAsset(assets.find(a => a.id === `lumine_${id}`)!, sec, 0.6).params;
  expect(pose("laugh", 1)).toMatchObject({ m_002: 0, m_001: -1 });
  expect(pose("tease", 1.2).m_002).toBe(0);
  expect(pose("tease", 1.2).m_001).toBeGreaterThan(-0.4);
  expect(pose("doze", 4).m_002).toBe(0);
  expect(pose("doze", 4.71).m_002).toBeGreaterThan(75);
  expect(pose("excited", 0.7)[eyes.effects.sparkle]).toBe(1);
  expect(pose("sorry", 2.61)[eyes.effects.tear]).toBeGreaterThan(0);
});

test("kedip saat gerakan dimulai tidak diputar ulang saat selesai", () => {
  const r = MotionRegistry.createRegistry();
  r.registerPack(pack.mocSha256, t, [], rig);
  let now = 0;
  const released: string[] = [];
  const runtime = new MotionRuntime(r, {
    now: () => now, readParam: () => 0, getPoseBase: () => ({}),
    applyPoseDelta() {}, clearPoseDelta() {}, applyParamDrive() {},
    releaseParamDrive: ids => released.push(...ids),
  });
  try {
    expect(runtime.play("lumine_laugh", { fitToMs: 4000 })).toBe(true);
    const sample = () => (runtime as any).combinedDelta().params.m_002;
    now = 60;
    expect(sample()).toBeCloseTo(37.5);
    now = 1800;
    expect(sample()).toBe(0);
    now = 4150;
    expect(sample()).toBe(75);
  } finally {
    runtime.stopAll();
  }
  expect(released.sort()).toEqual(["m_001", "m_002"]);
});

test("mata hati mengikuti afinitas saat klip dipilih tanpa mengubah aset", () => {
  const r = MotionRegistry.createRegistry();
  r.registerPack(pack.mocSha256, t, [], rig);
  const before = Object.getOwnPropertyDescriptor(globalThis, "window");
  const pref = { score: 80, enabled: false, bold: true };
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      __live2dAgent: { isReady: () => true, modelKey: () => "test" },
      localStorage: { getItem: () => JSON.stringify(pref) },
    } });
    const heart = () => r.get("lumine_tender")!.tracks.some(tr => tr.param === eyes.effects.heart);
    expect(heart()).toBe(false);
    pref.enabled = true;
    expect(heart()).toBe(true);
    pref.score = 79;
    expect(heart()).toBe(false);
    pref.score = 100;
    pref.bold = false;
    expect(heart()).toBe(false);
    Object.assign(pref,{bold:true,automatic:true,history:{last:Date.now(),tension:1}});
    expect(heart()).toBe(false);
    Object.assign(pref,{history:{last:Date.now(),tension:0}});
    expect(heart()).toBe(true);
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("paket Lumine: 44 gerak unik, role dalam batas, awal dan akhir netral", () => {
  expect(new Set(motions.map(m => m.id)).size).toBe(44);
  expect(new Set(motions.map(m => JSON.stringify(m.tracks))).size).toBe(44);
  for (const clip of pack.clips) {
    for (const [field, points] of Object.entries(clip.curves)) {
      expect(points.length % 2).toBe(0);
      for (let i = 0; i < points.length; i += 2) {
        expect(points[i]).toBeGreaterThan(i ? points[i - 2] : 0);
        expect(points[i]).toBeLessThan(clip.duration);
        expect(Math.abs(points[i + 1])).toBeLessThanOrEqual(FIELD_BOUNDS[field]);
      }
    }
  }
  for (const m of motions) {
    expect(m.aiEnabled).toBe(true);
    expect(m.source).toBe("builtin");
    const fields = new Set(m.tracks.map(tr => tr.target));
    for (const group of [["ax", "ay", "az"], ["ex", "ey"], ["bodyX", "bodyY", "bodyZ"], ["mouthOpen", "mouthForm"]]) {
      expect(group.some(field => fields.has(field))).toBe(true);
    }
    for (const tr of m.tracks) {
      expect(tr.kind).toBe("role");
      expect(tr.interp).toBe("ease-in-out");
      expect(tr.keys.some(k => k.v !== 0)).toBe(true);
      for (const k of tr.keys) expect(Math.abs(k.v)).toBeLessThanOrEqual(FIELD_BOUNDS[tr.target!]);
    }
    for (const time of [0, m.duration]) {
      expect(Object.values(evaluateAsset(m, time, 1).roles).every(v => v === 0)).toBe(true);
    }
  }
});

test("putaran reaksi terpisah, tanpa duplikasi, dan hanya untuk paket aktif", () => {
  const r = MotionRegistry.createRegistry();
  r.registerPack(pack.mocSha256, t);
  const idle = Array.from({ length: 14 }, () => r.nextReaction("idle")!.id);
  expect(new Set(idle.slice(0, 7)).size).toBe(7);
  expect(new Set(idle.slice(7)).size).toBe(7);
  expect(idle[6]).not.toBe(idle[7]);
  const first = r.nextReaction("listen")!.id;
  expect(r.nextReaction("question")?.id).toBe("lumine_wait");
  expect(r.nextReaction("return")?.id).toBe("lumine_welcome");
  expect(r.nextReaction("listen")!.id).not.toBe(first);
  expect(r.nextReaction("listen")!.id).toBe(first);
  r.registerPack("", t);
  expect(r.nextReaction("idle")).toBeUndefined();
  expect(r.nextReaction("listen")).toBeUndefined();
});

test("paket terikat ke moc, mengalah pada gerakan lokal dan dilepas saat pindah", () => {
  const r = MotionRegistry.createRegistry();
  expect(r.registerPack("lumine", t)).toEqual({ matched: false, count: 0 });
  expect(r.registerPack(pack.mocSha256, t, motions.map(a => a.id))).toEqual({ matched: true, count: 0 });
  expect(r.list()).toHaveLength(0);
  r.replaceUserMotions([motions[0]]);
  r.register({ ...motions[1], source: "native" });
  for (let i = 0; i < 2; i++) {
    expect(r.registerPack(pack.mocSha256, t, [motions[2].id])).toEqual({ matched: true, count: motions.length - 3 });
  }
  expect(r.list()).toHaveLength(motions.length - 1);
  expect(r.get(motions[0].id)?.source).toBe("user");
  expect(r.get(motions[1].id)?.source).toBe("native");
  expect(r.has(motions[2].id)).toBe(false);
  expect(r.get(motions[3].id)?.fromPack).toBe(true);
  r.registerPack("", t);
  expect(r.list()).toHaveLength(2);
  r.clearModelMotions();
  expect(r.list()).toHaveLength(0);
  r.registerPack(pack.mocSha256, t);
  expect(r.list().map(m => m.id)).toEqual(motions.map(m => m.id));
});

test("tekad: tatapan kembali dulu, satu anggukan tegas, lalu senyum", () => {
  const asset = motions.find(m => m.id === "lumine_resolve")!;
  const pose = (t: number) => evaluateAsset(asset, t, 1).roles;
  expect(pose(0.76).ex).toBe(0);
  expect(pose(1).ay).toBePositive();
  expect(pose(1.36).ay).toBeLessThan(-18);
  expect(pose(1.48).bodyY).toBeGreaterThan(pose(1.1).bodyY);
  expect(pose(2).mouthForm).toBeGreaterThan(0.8);
});

test("Lumine melirik sebelum menoleh dan memberi aksen senyum mata saat pamit", () => {
  const pose = (id: string, t: number) =>
    evaluateAsset(motions.find(m => m.id === id)!, t, 1).roles;
  const glance = pose("lumine_search", 0.2);
  expect(glance.ex).toBeLessThan(-0.7);
  expect(Math.abs(glance.ax)).toBeLessThan(8);
  expect(pose("lumine_search", 0.73).ax).toBeLessThan(-20);
  expect(pose("lumine_farewell", 2.25).smileL).toBe(1);
  expect(pose("lumine_farewell", 2.7).smileL).toBe(0);
});
