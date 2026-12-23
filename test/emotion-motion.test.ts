import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ROLE_FOR_FIELD } from "../src/client/animation/motion-dsl";

const src = readFileSync(new URL("../static/js/app.js", import.meta.url), "utf8");
function section(start: string, end: string) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw Error(`Bagian app.js tidak ditemukan: ${start}`);
  return src.slice(a, b);
}

test("lirikan motion mengalahkan emosi saat melintasi nol; reset melepas parameter", () => {
  const writes = new Map<string, number>();
  const { pose, emotion, tick } = runInNewContext(`
    ${section("let motionApplied =", "const motionBridge =")}
    ${section("function setEmotionTargets(", "function resetEmotion(")}
    ({
      ${section("applyPoseDelta: (d) =>", "clearPoseDelta: unwindMotionDelta")}
      get pose() { return this.applyPoseDelta; },
      emotion: setEmotionTargets,
      tick: () => updateEmotionTargets(() => true, "lid", "lid2", true, "lip", "lip2")
    })`, {
    state: { model: {}, caps: {}, aiPose: {}, emoCur: {}, emoTarget: {},
      paramRange: { p7: { min: 0, max: 100, def: 50 }, other: { min: 0, max: 100, def: 50 } } },
    MotionDSL: { ROLE_FOR_FIELD },
    roleId: (role: string) => role === "eyeBallX" ? "p7" : null,
    clamp: (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi)),
    readParam: () => 50,
    pokeParam: (id: string, v: number) => writes.set(id, v),
  });
  emotion({ p7: 25, lid: 0, lip: 0, other: 50 });
  for (const ex of [-1, 0, 1]) {
    pose({ ex });
    tick();
    expect([...writes.keys()]).toEqual(["other"]);
  }
  pose({});
  tick();
  expect(writes.get("p7")).toBeLessThan(50);
  emotion({});
  for (let i = 0; i < 80; i++) tick();
  writes.clear();
  tick();
  expect(writes.size).toBe(0);
  emotion({ p7: 50 });
  tick();
  expect(writes.get("p7")).toBe(50);
});
