import { expect, test } from "bun:test";
import { evaluateAsset, FIELD_BOUNDS } from "../src/client/animation/motion-dsl";
import { MotionRegistry } from "../src/client/animation/motion-registry";
import { MotionRuntime } from "../src/client/animation/motion-runtime";
import { packMotions } from "../src/client/motion-packs";
import pack from "../src/client/motion-packs/lumine.json";
import eyes from "../src/client/motion-packs/lumine-eyes.json";

const t = (key: string) => key;
const motions = packMotions(pack.mocSha256, t);

const rig = {
  roles: { eyeLOpen: "m_002", eyeROpen: "m_001" },
  ranges: {
    m_002: { min: 0, def: 75, max: 100 },
    m_001: { min: -1, def: 0, max: 1 },
    ...Object.fromEntries(Object.values(eyes.effects).map(id => [id, { min: 0, def: 0, max: 1 }])),
  },
};

test("kelopak: 40 koreografi berbeda, skala aktual, pulang ke posisi istirahat", () => {
  const assets = packMotions(pack.mocSha256, t, rig);
  expect(assets.length).toBe(40);
  expect(new Set(Object.values(eyes.clips).map(e => JSON.stringify(e.both))).size).toBe(40);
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
  } finally {
    if (before) Object.defineProperty(globalThis, "window", before);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("paket Lumine: 40 gerak unik, role dalam batas, awal dan akhir netral", () => {
  expect(new Set(motions.map(m => m.id)).size).toBe(40);
  expect(new Set(motions.map(m => JSON.stringify(m.tracks))).size).toBe(40);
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
  r.registerPack("lumine", t);
  expect(r.list()).toHaveLength(0);
  r.replaceUserMotions([motions[0]]);
  r.register({ ...motions[1], source: "native" });
  for (let i = 0; i < 2; i++) r.registerPack(pack.mocSha256, t, [motions[2].id]);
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
