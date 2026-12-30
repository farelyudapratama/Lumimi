import { expect, test } from "bun:test";
import { PoseTransition } from "../src/live2d/pose-transition";

test("klip singkat tidak mempercepat perpindahan pose saat suara mulai dan selesai", () => {
  for (const duration of [0.42, 0.46]) {
    const blend = new PoseTransition();
    const frame = new Float32Array([0]);
    blend.begin(frame, duration);
    blend.begin(frame, 0.28);
    for (let i = 0; i < 6; i++) {
      frame[0] = 1;
      blend.apply(frame, 0.05, -1, new Set());
    }
    expect(frame[0]).toBeLessThan(0.85);
    expect(frame[0]).toBeGreaterThan(0.65);
  }
});

test("potong dua kali: mulai dari hasil terakhir, ikuti target bergerak, bibir tetap bebas", () => {
  const blend = new PoseTransition();
  const switches = new Set([2]);
  const frame = new Float32Array([20, 0, 1]);
  blend.begin(frame, 0.2);
  frame.set([-20, 1, 0]);
  blend.apply(frame, 0.05, 1, switches);
  expect([...frame]).toEqual([13.75, 1, 1]);
  frame.set([-10, 0, 0]);
  blend.apply(frame, 0.05, 1, switches);
  expect([...frame]).toEqual([5, 0, 1]);
  blend.begin(frame, 0.2);
  for (let i = 0; i < 5; i++) {
    frame.set([15, 1, 0]);
    blend.apply(frame, 0.05, 1, switches);
    if (!i) expect(frame[0]).toBeCloseTo(6.5625);
  }
  expect([...frame]).toEqual([15, 1, 0]);
});
