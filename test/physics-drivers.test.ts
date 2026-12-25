import { expect, test } from "bun:test";
import { angleDrivers, resolveAngleDrivers } from "../src/live2d/physics-drivers";
import { CubismPhysicsSource, type CubismPhysicsRig } from "../src/live2d/cubism/physics/cubismphysicsinternal";

function fixture(src: string, dest: string) {
  const angle = { type: CubismPhysicsSource.CubismPhysicsSource_Angle, weight: 100, reflect: false };
  return {
    settings: [{ inputCount: 1, outputCount: 1, baseInputIndex: 0, baseOutputIndex: 0 }],
    inputs: [{ ...angle, source: { id: { getString: () => src } } }],
    outputs: [{ ...angle, angleScale: 12, destination: { id: { getString: () => dest } } }],
  } as unknown as CubismPhysicsRig;
}

test("penggerak sudut ditentukan dari jalur fisika, terlepas dari nama", () => {
  for (const [src, dest] of [["m_18", "m_92"], ["入力", "出力"]]) {
    const drivers = angleDrivers(fixture(src, dest));
    const params = new Set([src, dest]);
    const roles = { angleX: dest };
    expect(resolveAngleDrivers(roles, drivers, params)).toEqual({ angleX: src });
    expect(resolveAngleDrivers(roles, drivers, params, roles)).toEqual({});
    expect(resolveAngleDrivers(roles, drivers, new Set([dest]))).toEqual({});
    expect(resolveAngleDrivers({ ...roles, angleY: src }, drivers, params)).toEqual({});
    expect(resolveAngleDrivers({ ...roles, bodyAngleX: dest }, drivers, params)).toEqual({});
  }
});

test("lewati fisika ambigu, parsial, terbalik, atau tanpa rig", () => {
  expect(angleDrivers().size).toBe(0);
  for (const change of [
    (r: CubismPhysicsRig) => { r.settings[0].inputCount++; },
    (r: CubismPhysicsRig) => { r.outputs[0].weight = 40; },
    (r: CubismPhysicsRig) => { r.inputs[0].reflect = true; },
    (r: CubismPhysicsRig) => { r.outputs.push(r.outputs[0]); },
    (r: CubismPhysicsRig) => { r.inputs[0].type = CubismPhysicsSource.CubismPhysicsSource_X; },
  ]) {
    const rig = fixture("a", "b");
    change(rig);
    expect(angleDrivers(rig).size).toBe(0);
  }
});
