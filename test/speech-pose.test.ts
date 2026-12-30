import { expect, test } from "bun:test";
import { SpeechPose } from "../src/client/speech/speech-pose";

test("ucapan panjang tanpa jeda: mata mendahului badan, tumpuan berpindah halus", () => {
  const pose = new SpeechPose();
  pose.start("Kalimat panjang tanpa jeda.");
  const frames = Array.from({length: 300}, () => pose.step(1/60, 0.55)!);
  expect(frames[5].gaze).toBeGreaterThan(frames[5].turn);
  expect(Math.max(...frames.map(p => p.turn))).toBeGreaterThan(0.25);
  expect(Math.min(...frames.map(p => p.turn))).toBeLessThan(-0.25);
  for (let i=1; i<frames.length; i++)
    expect(Math.abs(frames[i].turn - frames[i-1].turn)).toBeLessThan(0.025);
});

test("aksen menunggu suara, mereda, lalu berganti arah sesudah jeda", () => {
  const pose = new SpeechPose();
  pose.start("Halo, apa kabar?");
  const run = (frames: number, energy: number) => {
    for (let i = 1; i < frames; i++) pose.step(1 / 60, energy);
    return pose.step(1 / 60, energy);
  };
  expect(run(15, 0)?.turn).toBe(0);
  const first = run(12, 0.7)!;
  expect(first.tilt).toBeGreaterThan(first.turn);
  expect(run(72, 0.7)!.brow).toBeLessThan(first.brow);
  run(21, 0);
  expect(run(45, 0.7)!.turn).toBeLessThan(0);
  pose.stop();
  expect(run(180, 1)).toBeNull();
});

test("pertanyaan mengangkat wajah; suara browser tidak memicu anggukan berulang", () => {
  const pose = new SpeechPose();
  pose.start("Halo?");
  for (let i = 0; i < 90; i++) pose.step(1 / 30, null);
  expect(pose.step(1 / 30, null)!.pitch).toBeGreaterThan(0.04);
  pose.start("Halo.");
  for (let i = 0; i < 90; i++) pose.step(1 / 30, null);
  expect(Math.abs(pose.step(1 / 30, null)!.pitch)).toBeLessThan(0.001);
});
