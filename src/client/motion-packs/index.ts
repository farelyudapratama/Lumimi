import { sanitizeMotionAsset } from "../animation/motion-dsl";
import type { MotionAsset } from "../../shared/types";
import lumine from "./lumine.json";
import eyes from "./lumine-eyes.json";
import { devToActual, type ParamRange } from "../engine/role-mapping";

type EyeCurves = { both: number[]; left?: number[]; right?: number[]; smileL?: number[] }
  & Partial<Record<keyof typeof eyes.effects, number[]>>;
const packs = [{ ...lumine, eyes: { effects: eyes.effects, clips: eyes.clips as Record<string, EyeCurves> } }];

export type PackRig = { roles: Record<string, string>; ranges: Record<string, ParamRange> };
type PackMotion = MotionAsset & { reaction?: string; heartParam?: string };

export function packMotions(hash: string, t: (key: string) => string, rig?: PackRig): PackMotion[] {
  const pack = packs.find(p => p.mocSha256 === hash);
  if (!pack) return [];
  const assets: PackMotion[] = [];
  for (const clip of pack.clips) {
    const eye = pack.eyes.clips[clip.id];
    const curves = { ...clip.curves, ...(eye?.smileL ? { smileL: eye.smileL } : {}) };
    const tracks: object[] = Object.entries(curves).map(([target, points]) => {
      // Pasangan waktu (detik) dan nilai role. Awal dan akhir selalu netral.
      const keys = [{ t: 0, v: 0 }];
      for (let i = 0; i < points.length; i += 2) keys.push({ t: points[i], v: points[i + 1] });
      keys.push({ t: clip.duration, v: 0 });
      return { target, interp: "ease-in-out", keys };
    });
    // Kelopak mengikuti waktu klip, termasuk saat ucapan melar. Kedip penuh
    // tetap menutup mata walaupun intensitas gestur tubuh dikurangi.
    let heartParam: string | undefined;
    if (rig && eye) {
      const add = (role: string, param: string, points: number[]) => {
        const range = rig.ranges[param];
        if (!param || !range || !Number.isFinite(range.def) || !(range.max > range.min)) return;
        const actual = (v: number) => devToActual(role, v, range);
        const keys = [{ t: 0, v: actual(0) }];
        for (let i = 0; i < points.length; i += 2) keys.push({ t: points[i], v: actual(points[i + 1]) });
        keys.push({ t: clip.duration, v: actual(0) });
        tracks.push({ param, label: role, min: range.min, max: range.max, interp: "ease-in-out", keys });
      };
      add("eyeLOpen", rig.roles.eyeLOpen, eye.left ?? eye.both);
      add("eyeROpen", rig.roles.eyeROpen, eye.right ?? eye.both);
      for (const role of Object.keys(pack.eyes.effects) as (keyof typeof eyes.effects)[]) {
        const points = eye[role];
        if (!points) continue;
        const param = pack.eyes.effects[role];
        add(role, param, points);
        if (role === "heart") heartParam = param;
      }
    }
    const id = `${pack.prefix}_${clip.id}`;
    const name = t(`motionPack.${id}`);
    const result = sanitizeMotionAsset({
      id, name, description: name, tags: clip.tags, source: "builtin",
      duration: clip.duration, tracks, priority: 60, aiEnabled: true,
    }, { requireTracks: true });
    if (result.ok) assets.push({ ...result.asset, reaction: clip.reaction, heartParam });
    else console.warn("[motion]", id, result.errors);
  }
  return assets;
}
