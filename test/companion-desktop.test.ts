import { expect, test } from "bun:test";
import { ambientStyle, voiceStyle } from "../src/client/agent/daily-session";
import { asEntry, complete, type Journal } from "../src/client/shell/agenda";
import { weeklyStats, newRoutine, newDeadlines } from "../src/client/shell/routines";
import { modelGuide } from "../src/client/shell/desktop-settings";
import { createRecorder } from "../src/client/pet/voice";
import { idleFrameLimit } from "../src/client/pet/brain";

test("batas frame Pet pulih ketika pengguna datang atau sedang bicara", () => {
  expect(idleFrameLimit(61_000, false, false)).toBe(30);
  expect(idleFrameLimit(700_000, true, false)).toBe(15);
  expect(idleFrameLimit(700_000, true, true)).toBe(0);
  expect(idleFrameLimit(10, true, false)).toBe(0);
});

test("ringkasan lintas tahun, target dan saran harus diizinkan", () => {
  const now = new Date(2027, 0, 2, 15).getTime();
  const data: Journal = { items: [], events: [] };
  for (const [i, n] of [0, 0, 1, 6, 7, -1].entries()) {
    const at = new Date(2027, 0, 2 - n, 12).getTime();
    const item = complete(asEntry({ id: String(i), title: "Jalan pagi", due: null }, at), at);
    data.items.push(item);
    data.events.push({ id: item.id, at });
  }
  expect(weeklyStats(data, now, 2, false)).toEqual({
    total: 4,
    today: 2,
    days: 3,
    met: 1,
    suggestion: undefined,
  });
  expect(weeklyStats(data, now, 2, true).suggestion).toBe("Jalan pagi");
  data.items.push(newRoutine("routine", "Jalan pagi", 8, now));
  expect(weeklyStats(data, now, 0, true).suggestion).toBeUndefined();
});

test("rutinitas mengikuti kalender, bukan penambahan 24 jam", () => {
  const now = new Date(2026, 2, 7, 12).getTime();
  const item = newRoutine("a", "Mulai", 8, now);
  expect(item.due).toBe(new Date(2026, 2, 8, 8).getTime());
  expect(complete(item, new Date(2026, 2, 10, 12).getTime()).due).toBe(new Date(2026, 2, 11, 8).getTime());
  expect(newRoutine("b", "Selesai", 20, now).due).toBe(new Date(2026, 2, 7, 20).getTime());
});

test("bangun sesudah tenggat menggabungkan pengingat tanpa notifikasi ganda", () => {
  const item = newRoutine("a", "Mulai", 8, Date.now());
  const late = [item, { ...item, id: "b" }];
  const first = newDeadlines(late, new Set());
  expect(first.count).toBe(2);
  expect(newDeadlines(late, first.current).count).toBe(0);
  expect(newDeadlines([{ ...item, title: "Judul baru" }], first.current).count).toBe(0);
  expect(newDeadlines([{ ...item, due: item.due! + 600000 }], first.current).count).toBe(1);
});

test("panduan memakai RAM tersisa, variasi sapaan dan pilihan gaya", () => {
  expect([2, 6, 12].map((g) => modelGuide(g * 2 ** 30))).toEqual(["desk.small", "desk.medium", "desk.large"]);
  expect(voiceStyle("default")).toBe("");
  expect(voiceStyle("warm")).not.toBe(voiceStyle("brief"));
  expect(ambientStyle(7, 0)).not.toBe(ambientStyle(7, 1));
  expect(ambientStyle(22, 1)).toContain("malam larut");
});

test("Pet melepaskan mic bila tombol dilepas saat izin tertunda atau worklet gagal", async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  const audio = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  let closed = 0;
  let resolve!: (input: unknown) => void;
  const input = { getTracks: () => [{ stop: () => closed++ }] };
  try {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () =>
          new Promise((r) => {
            resolve = r;
          }),
      },
    });
    const rec = createRecorder();
    const pending = rec.start();
    expect(await rec.stop()).toBeNull();
    resolve(input);
    await pending;
    expect(rec.isOn()).toBe(false);
    expect(closed).toBe(1);
    Object.defineProperty(globalThis, "AudioContext", {
      configurable: true,
      value: class {
        audioWorklet = {
          addModule: async () => {
            throw Error("worklet");
          },
        };
        async close() {}
      },
    });
    const failed = rec.start();
    resolve(input);
    await expect(failed).rejects.toThrow("worklet");
    expect(closed).toBe(2);
    expect(rec.isOn()).toBe(false);
  } finally {
    if (original) Object.defineProperty(navigator, "mediaDevices", original);
    else Reflect.deleteProperty(navigator, "mediaDevices");
    if (audio) Object.defineProperty(globalThis, "AudioContext", audio);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  }
});
