import { runInNewContext } from "node:vm";
import { expect, test } from "bun:test";
import { createWorkerStatus, workerState } from "../src/client/agent/worker-status";
import type { AssistantStatus } from "../src/client/agent/panel/api";

const approval = { id: "a", tool: "write_file", args: {} };

test("izin mendahului busy, status yang hilang tidak dianggap idle", () => {
  expect(workerState({ running: false, busy: true, pendingApprovals: [approval] })).toBe("approval");
  expect(workerState({ busy: true })).toBe("busy");
  expect(workerState({ running: true })).toBe("idle");
  expect(workerState({ running: false })).toBe("off");
  expect(workerState({})).toBe("unknown");
  expect(workerState(null)).toBe("unknown");
});

test("rail, Chat dan Workbench berbagi satu pembacaan dan bisa berhenti mengikuti", async () => {
  const queue: AssistantStatus[] = [
    { running: true }, { busy: true }, { pendingApprovals: [approval] }, { running: true },
  ];
  const status = createWorkerStatus(async () => queue.shift()!);
  const states: string[] = [];
  const stop = status.subscribe((st) => states.push(workerState(st)));
  await Promise.all([status.read(), status.read(), status.read()]);
  expect(queue.length).toBe(3);
  await status.read();
  await status.read();
  await status.read();
  stop();
  await status.read();
  expect(states).toEqual(["idle", "busy", "approval", "idle"]);
});

test("penyegaran setelah aksi mengalahkan balasan lama meski fetch mengabaikan abort", async () => {
  const finish: Array<(st: AssistantStatus) => void> = [];
  const status = createWorkerStatus(() => new Promise(resolve => finish.push(resolve)));
  const states: string[] = [];
  status.subscribe(st => states.push(workerState(st)));
  const old = status.read();
  const latest = status.refresh();
  finish[1]({ pendingApprovals: [approval] });
  await latest;
  finish[0]({ running: false });
  expect(workerState(await old)).toBe("approval");
  expect(states).toEqual(["approval"]);
});

test("gagal sesaat tidak mengunci pembacaan berikutnya", async () => {
  let failed = false;
  const status = createWorkerStatus(async () => {
    if (!failed) { failed = true; throw new Error("terputus"); }
    return { running: true };
  });
  expect(await status.read()).toBeNull();
  expect(workerState(await status.read())).toBe("idle");
});

test("klik chip berulang melewati switchMode, melepas satu panel dan memulihkan scroll", async () => {
  const modes: string[] = [];
  const events: string[] = [];
  const log = { scrollTop: 137 };
  let click!: () => Promise<void>;
  const chip = { addEventListener: (_: string, fn: typeof click) => { click = fn; } };
  const win = {
    __transport: { modeSet: async (mode: string) => { modes.push(mode); } },
    __agentPanel: { start: (focus: boolean) => {
      events.push(focus ? "tinjau" : "panel");
      log.scrollTop = 0;
      return () => events.push("lepas");
    } },
    __modeRuntime: null as unknown as { switchMode: (mode: string) => Promise<void> },
  };
  const doc = {
    body: { classList: { toggle() {} } },
    querySelectorAll: () => [],
    querySelector: (s: string) => s === "#chat-log" ? log : s === "#stage-agent-chip" ? chip : null,
  };
  const code = await Bun.file(new URL("../static/js/mode-runtime.js", import.meta.url)).text();
  runInNewContext(code, { document: doc, window: win, console });
  await Promise.all([click(), click(), win.__modeRuntime.switchMode("chat")]);
  expect(modes).toEqual(["assistant", "stage"]);
  expect(events).toEqual(["tinjau", "lepas"]);
  expect(log.scrollTop).toBe(137);
  await win.__modeRuntime.switchMode("assistant");
  await win.__modeRuntime.switchMode("chat");
  expect(events).toEqual(["tinjau", "lepas", "panel", "lepas"]);
});
