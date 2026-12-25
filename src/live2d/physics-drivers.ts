import { CubismPhysicsSource, type CubismPhysicsRig } from "./cubism/physics/cubismphysicsinternal";

// Beberapa rig memakai simulasi satu-ke-satu untuk menghaluskan rotasi.
// Menulis ke keluarannya sebelum physics sia-sia: bobot 100% menimpanya.
export function angleDrivers(rig?: CubismPhysicsRig): Map<string, string> {
  const result = new Map<string, string>();
  if (!rig) return result;
  const angle = CubismPhysicsSource.CubismPhysicsSource_Angle;
  const writers = new Map<string, number>();
  for (const output of rig.outputs) {
    const id = output.destination.id.getString();
    writers.set(id, (writers.get(id) ?? 0) + 1);
  }
  for (const s of rig.settings) {
    if (s.inputCount !== 1 || s.outputCount !== 1) continue;
    const input = rig.inputs[s.baseInputIndex], output = rig.outputs[s.baseOutputIndex];
    if (input.type !== angle || output.type !== angle || input.weight !== 100 ||
        output.weight !== 100 || input.reflect !== output.reflect || !(output.angleScale > 0)) continue;
    const source = input.source.id.getString(), dest = output.destination.id.getString();
    if (!writers.has(source) && writers.get(dest) === 1) result.set(dest, source);
  }
  return result;
}

export function resolveAngleDrivers(
  roles: Record<string, string>, drivers: Map<string, string>, params: Set<string>,
  overrides?: Record<string, string> | null,
): Record<string, string> {
  const resolved: Record<string, string> = {};
  const used = new Set(Object.values(roles));
  const candidates = ["angleX", "angleY", "angleZ", "bodyAngleX", "bodyAngleY", "bodyAngleZ"];
  for (const role of candidates) {
    const src = drivers.get(roles[role]);
    if (!src || !params.has(src) || used.has(src) || params.has(overrides?.[role] ?? "")) continue;
    if (candidates.some(other => other !== role && drivers.get(roles[other]) === src)) continue;
    resolved[role] = src;
  }
  return resolved;
}
