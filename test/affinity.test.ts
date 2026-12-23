import { expect, test } from "bun:test";
import { affinityDelta, affinityLevel, affinityStyle, normalizeAffinity } from "../src/client/agent/affinity";

test("afinitas nonaktif secara default, skor dibatasi dan gaya berani hanya di ujung", () => {
  expect(affinityStyle(normalizeAffinity())).toBe("");
  expect(normalizeAffinity({ score: Infinity }).score).toBe(50);
  expect(normalizeAffinity({ score: -1 }).score).toBe(0);
  expect(normalizeAffinity({ score: 130 }).score).toBe(100);
  expect([20, 21, 39, 40, 60, 61, 79, 80].map(affinityLevel)).toEqual([
    "cold", "distant", "distant", "neutral", "neutral", "warm", "warm", "close",
  ]);
  const style = (score: number, bold: boolean) =>
    affinityStyle(normalizeAffinity({ enabled: true, score, bold }));
  expect(style(20, true)).toContain("menolak ajakan");
  expect(style(20, false)).not.toContain("menolak ajakan");
  expect(style(80, true)).toContain("menggoda");
  expect(style(80, false)).not.toContain("menggoda");
  expect(style(50, true)).toEqual(style(50, false));
});

test("afinitas: penolakan, curhat, pertanyaan dan kutipan tetap netral", () => {
  for (const text of ["berhenti", "nggak mau", "jangan goda aku", "no", "aku benci diriku", "aku gak benci kamu", "dia bilang aku benci kamu", "I love you?", "“aku sayang kamu”"]) {
    expect(affinityDelta(text)).toBe(0);
  }
  expect(affinityDelta("GW sayang lu ❤️")).toBe(6);
  expect(affinityDelta("makasih ya!")).toBe(3);
  expect(affinityDelta("I hate you.")).toBe(-8);
  expect(affinityDelta("lo goblok banget")).toBe(-6);
});
