import { describe, expect, test } from "bun:test";
import { SessionLink, inQuietHours, maySuggest } from "../src/client/agent/daily-session";
import { options } from "../src/client/transport/daily";
import {
  applyBrowser,
  asEntry,
  complete,
  commitmentDraft,
  validateEntry,
  type Entry,
  type Journal,
} from "../src/client/shell/agenda";
import { localConnection } from "../src/client/shell/daily-settings";

const friday = new Date(2026, 11, 25, 8, 30).getTime();
const entry: Entry = {
  ...asEntry({ id: "n", title: "Baca buku", due: friday }, friday),
  recurrence: "weekdays",
  localTime: "08:30",
};
const empty = (): Journal => ({ items: [], events: [] });

describe("Agenda harian", () => {
  test("komitmen hanya menawarkan draf, tanpa menafsirkan waktu atau pertanyaan", () => {
    expect(commitmentDraft("Aku harus kirim laporan jam 9.")).toBe("kirim laporan jam 9");
    expect(commitmentDraft("I need to call Ana tomorrow")).toBe("call Ana tomorrow");
    for (const text of ["Aku harus apa?", "I must not change this", "Catat beli teh", "Dia harus pulang", "Aku perlu tidur"])
      expect(commitmentDraft(text)).toBeNull();
  });
  test("tunda Jumat tidak menggeser Senin atau menggandakan kejadian terlewat", () => {
    const snoozed = { ...entry, due: friday + 600000 };
    const monday = new Date(2026, 11, 28, 8, 30).getTime();
    expect(complete(snoozed, friday + 600000).due).toBe(monday);
    expect(complete(snoozed, monday).due).toBe(new Date(2026, 11, 29, 8, 30).getTime());
    expect(complete({ ...entry, recurrence: "weekly" }, friday).due).toBe(
      new Date(2027, 0, 1, 8, 30).getTime(),
    );
  });
  test("selesai sekali, tolak revisi lama, urungkan dan hitung lagi", () => {
    const data = applyBrowser(empty(), { op: "save", item: entry }, friday);
    const before = data.items[0];
    const done = { op: "done" as const, item: complete(before, friday), operation: "a" };
    applyBrowser(data, done, friday);
    applyBrowser(data, done, friday);
    expect(data.events.length).toBe(1);
    expect(() => applyBrowser(data, { op: "save", item: before }, friday)).toThrow("conflict");
    applyBrowser(data, { op: "undo", item: { ...before, revision: 2 }, operation: "a" }, friday);
    expect(data.items[0].due).toBe(friday);
    expect(data.events).toHaveLength(0);
  });
  test("impor menolak data rusak dan tidak menghidupkan ID yang dihapus", () => {
    const add = { op: "import" as const, items: [entry, entry] };
    const data = applyBrowser(empty(), add, friday);
    expect(data.imported).toBe(1);
    expect(data.skipped).toBe(1);
    applyBrowser(data, { op: "remove", item: data.items[0] }, friday);
    expect(applyBrowser(data, add, friday).items).toHaveLength(0);
    for (const invalid of [{ title: "  " }, { scheduled: "x" }, { due: NaN }, { localTime: "24:01" }]) {
      expect(() => validateEntry({ ...entry, ...invalid })).toThrow();
    }
  });
  test("dua sesi fokus aktif ditolak walau input datang serentak", () => {
    const focus: Entry = { ...entry, kind: "focus", recurrence: "none" };
    const data = applyBrowser(empty(), { op: "save", item: focus }, friday - 1);
    expect(() => applyBrowser(data, { op: "save", item: { ...focus, id: "b" } }, friday - 1)).toThrow(
      "focus",
    );
    expect(data.items).toHaveLength(1);
  });
});

describe("Kendali Companion", () => {
  test("loopback harus IP literal, aktif dan tanpa kredensial URL", () => {
    const local = (baseUrl: string, enabled = true) =>
      localConnection({ baseUrl, enabled, id: "c", provider: "openai-compatible" });
    expect(local("http://127.0.0.1:11434/v1")).toBe(true);
    expect(local("http://[::1]:8080")).toBe(true);
    expect(local("http://127.0.0.1", false)).toBe(false);
    for (const url of [
      "http://localhost",
      "https://127.0.0.1.invalid",
      "http://x@127.0.0.1",
      "https://example.org/?local=127.0.0.1",
      "file:///tmp",
    ])
      expect(local(url)).toBe(false);
  });
  test("jam tenang melewati tengah malam, batas akhir eksklusif", () => {
    const quiet = (hour: number) => inQuietHours(new Date(2026, 11, 25, hour), "22:00", "06:00");
    expect([21, 22, 0, 5, 6].map(quiet)).toEqual([false, true, true, true, false]);
  });
  test("mode salah, suara aktif, diam dan agenda saja menahan kedua jendela", async () => {
    const saved = { ...options };
    try {
      expect(await maySuggest("chat", "vtuber")).toBe(false);
      expect(await maySuggest("pet", "stage")).toBe(false);
      expect(await maySuggest("chat", "stage", true)).toBe(false);
      options.silentUntil = Date.now() + 5000;
      expect(await maySuggest("pet", "pet")).toBe(false);
      options.silentUntil = 0;
      options.ai = "agenda";
      expect(await maySuggest("chat", "stage")).toBe(false);
      expect(await maySuggest("pet", "pet")).toBe(false);
    } finally {
      Object.assign(options, saved);
    }
  });
  test("perintah IPC berurutan, termasuk clear dan gagal", async () => {
    const seen: unknown[][] = [];
    const link = new SessionLink(async (cmd) => {
      seen.push([cmd.op, cmd.generation, cmd.epoch]);
      if (cmd.op === "finish") throw Error("stale");
      return { generation: 1, epoch: cmd.op === "clear" ? 1 : 0, summary: "", turns: [] };
    });
    await Promise.allSettled(["begin", "finish", "clear", "begin"].map((op) => link.run(op)));
    expect(seen).toEqual([
      ["begin", 0, 0],
      ["finish", 1, 0],
      ["clear", 1, 0],
      ["begin", 1, 1],
    ]);
  });
});
