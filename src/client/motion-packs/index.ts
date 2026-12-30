import { FIELD_BOUNDS, sanitizeMotionAsset } from "../animation/motion-dsl";
import type { MotionAsset } from "../../shared/types";
import lumine from "./lumine.json";
import eyes from "./lumine-eyes.json";
import deepseek from "./deepseekchan.json";
import { scenes } from "./deepseek-scenes";
import { devToActual, type ParamRange } from "../engine/role-mapping";

type EyeCurves = { both: number[]; left?: number[]; right?: number[]; smileL?: number[] };
type Curves = Record<string, number[] | undefined>;
type Clip = {
  id: string; duration: number; tags: string[]; curves: Curves;
  reaction?: string; speech?: string[]; eyes?: EyeCurves; accents?: Curves;
};
type Adaptation = {
  scale?: Record<string, number>;
  fields?: Record<string, string>;
  drivers?: Record<string, { id: string; scale: number }>;
  effects: Record<string, string>;
  stepped?: string[];
  accents?: Record<string, Record<string, number[]>>;
  extra?: Clip[];
  prefix: string;
  mocSha256: string;
};
// Koreografi dan label bersama; hanya profil rig terverifikasi yang boleh
// mengikat efek tambahan dan penggerak badan dengan beberapa input fisika.
const packs: Adaptation[] = [
  { prefix: lumine.prefix, mocSha256: lumine.mocSha256, effects: eyes.effects },
  { ...deepseek, extra: [...deepseek.extra, ...scenes] },
];

export type PackRig = { roles: Record<string, string>; ranges: Record<string, ParamRange> };
type PackMotion = MotionAsset & { reaction?: string; speech?: string[]; heartParam?: string };

export function packMotions(hash: string, t: (key: string) => string, rig?: PackRig): PackMotion[] {
  const pack = packs.find(p => p.mocSha256 === hash);
  if (!pack) return [];
  const assets: PackMotion[] = [];
  const clips: Clip[] = [...lumine.clips, ...(pack.extra ?? [])];
  for (const clip of clips) {
    const eye: EyeCurves = clip.eyes ?? eyes.clips[clip.id as keyof typeof eyes.clips];
    const curves: Curves = { ...clip.curves, ...(eye?.smileL ? { smileL: eye.smileL } : {}) };
    const tracks: object[] = [];
    for (const [field, points] of Object.entries(curves)) {
      if (!points) continue;
      if (rig && pack.drivers?.[field] && rig.ranges[pack.drivers[field].id]) continue;
      const target = pack.fields?.[field] ?? field;
      const scale = pack.scale?.[field] ?? 1;
      // Pasangan waktu (detik) dan nilai role. Awal dan akhir selalu netral.
      const keys = [{ t: 0, v: 0 }];
      for (let i = 0; i < points.length; i += 2) keys.push({ t: points[i], v: points[i + 1] * scale });
      keys.push({ t: clip.duration, v: 0 });
      tracks.push({ target, interp: "ease-in-out", keys });
    }
    // Kelopak mengikuti waktu klip, termasuk saat ucapan melar. Kedip penuh
    // tetap menutup mata walaupun intensitas gestur tubuh dikurangi.
    let heartParam: string | undefined;
    if (rig && eye) {
      const add = (role: string, param: string, points: number[], scale = 1) => {
        const range = rig.ranges[param];
        if (!param || !range || !Number.isFinite(range.def) || !(range.max > range.min)) return;
        const actual = (v: number) => devToActual(role, Math.max(-1, Math.min(1, v * scale)), range);
        const keys = [{ t: 0, v: actual(0) }];
        for (let i = 0; i < points.length; i += 2) keys.push({ t: points[i], v: actual(points[i + 1]) });
        keys.push({ t: clip.duration, v: actual(0) });
        const interp = pack.stepped?.includes(role) ? "stepped" : "ease-in-out";
        tracks.push({ param, label: role, min: range.min, max: range.max, interp, keys });
      };
      add("eyeLOpen", rig.roles.eyeLOpen, eye.left ?? eye.both);
      add("eyeROpen", rig.roles.eyeROpen, eye.right ?? eye.both);
      for (const [role, driver] of Object.entries(pack.drivers ?? {})) {
        if (curves[role]) add(role, driver.id, curves[role], driver.scale / FIELD_BOUNDS[role]);
      }
      const accents: Curves = { ...eye, ...pack.accents?.[clip.id], ...clip.accents };
      for (const [role, param] of Object.entries(pack.effects)) {
        const points = accents[role];
        if (!points) continue;
        add(role, param, points);
        if (role === "heart") heartParam = param;
      }
    }
    const id = `${pack.prefix}_${clip.id}`;
    const name = t(`motionPack.${clip.eyes ? pack.prefix : lumine.prefix}_${clip.id}`);
    const result = sanitizeMotionAsset({
      id, name, description: name, tags: clip.tags, source: "builtin",
      duration: clip.duration, tracks, priority: 60, aiEnabled: true,
    }, { requireTracks: true });
    if (result.ok) assets.push({ ...result.asset, reaction: clip.reaction, speech: clip.speech, heartParam });
    else console.warn("[motion]", id, result.errors);
  }
  return assets;
}
