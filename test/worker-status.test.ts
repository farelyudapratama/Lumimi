import { runInNewContext } from "node:vm";
import { expect, test } from "bun:test";
import { createWorkerStatus, workerProgress, workerState } from "../src/client/agent/worker-status";
import type { AssistantStatus } from "../src/client/agent/panel/api";

const approval = { id: "a", tool: "write_file", args: {} };

test("progres publik sebatas jumlah langkah rencana saat ini",()=>{
  expect(workerProgress({done:1,total:3,task:"privat"})).toBe("1/3");
  expect(workerProgress({done:"1",total:3})).toBe("");
  expect(workerProgress({done:4,total:3})).toBe("");
  expect(workerProgress(undefined)).toBe("");
});

test("konteks menyebut lingkungan aktual tanpa argumen izin atau tool nonaktif", async () => {
  const status = createWorkerStatus(async () => ({
    running:true, allowlist:["run_command:private"],
    environment:{os:"windows", arch:"x86_64", version:"0.2.1", mode:"stage", desktop:false},
    tools:[{name:"desktop_action",level:"mutating",availability:"unsupported"},
      {name:"extensions_list",level:"safe",availability:"ready"}],
  }));
  await status.read();
  expect(status.summary()).toContain("desktop=off");
  expect(status.summary()).toContain("ready=extensions_list");
  expect(status.summary()).toContain("grants=1");
  expect(status.summary()).not.toContain("private");
  expect(status.summary()).not.toContain("desktop_action");
});

test("ringkasan lintas mode hanya membawa status tanpa isi tugas dan izin", async () => {
  const status = createWorkerStatus(async () => ({
    running: true, vtuberRunning: true, petRunning: false, workDir: "privat",
    pendingApprovals: [{...approval, args: {content:"privat"}}],
  }));
  expect(status.summary()).toBe("");
  await status.read();
  expect(status.summary()).toBe("Assistant=approval, VTuber=on, Pet=off");
});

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
import { isCapabilityRequest } from "../src/client/agent/capabilities";
test("pertanyaan kemampuan lokal bisa dikirim tanpa AI", () => {
  expect(isCapabilityRequest("Kamu bisa apa sekarang?")).toBe(true);
  expect(isCapabilityRequest("Kamu bisa apa sekarang? Hapus file")).toBe(false);
});
