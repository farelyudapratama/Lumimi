import { transport } from "../transport";
import type { AssistantStatus } from "./panel/api";

type Snapshot = AssistantStatus | null;
type Listener = (status: Snapshot) => void;

export function workerState(st: Snapshot) {
  if (st?.pendingApprovals?.length) return "approval";
  if (st?.busy) return "busy";
  if (typeof st?.running !== "boolean") return "unknown";
  return st.running ? "idle" : "off";
}

export function workerProgress(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const {done,total} = value as {done:number;total:number};
  return Number.isSafeInteger(done) && Number.isSafeInteger(total) && done>=0 && total>0 && done<=total
    ? String(done)+"/"+String(total) : "";
}

export function workerOccupied(st: Snapshot): boolean {
  const state = workerState(st);
  return state === "busy" || state === "approval";
}

/** Bagikan hanya pembacaan yang masih berlangsung. Sesudah aksi di server,
 *  pemanggil lama ikut menunggu hasil terbaru meski respons datang terbalik. */
export function createWorkerStatus(load: (signal: AbortSignal) => Promise<AssistantStatus>) {
  const listeners = new Set<Listener>();
  let latest: Promise<Snapshot>;
  let active: AbortController | null = null;
  let stamp = 0;
  let summary = "";

  async function fetchStatus(controller: AbortController): Promise<Snapshot> {
    let status: Snapshot = null;
    try {
      const raw = await load(controller.signal);
      if (workerState(raw) !== "unknown") status = raw;
    } catch {
      // Gangguan sementara tidak mengunci gate proaktif.
    }
    if (active !== controller) return latest;
    active = null;
    // Hanya status layanan, tanpa teks tugas, argumen izin, nama file atau komentar.
    const flag = (v: unknown) => typeof v === "boolean" ? (v ? "on" : "off") : "unknown";
    stamp = Date.now();
    summary = status
      ? `Assistant=${workerState(status)}, VTuber=${flag(status.vtuberRunning)}, Pet=${flag(status.petRunning)}`
      : "";
    const env = status?.environment;
    if (env) {
      summary += `, Lumimi=${env.version}, OS=${env.os}/${env.arch}, mode=${env.mode}, desktop=${flag(env.desktop)}, grants=${status?.allowlist?.length ?? 0}`;
      const ready = status?.tools?.filter(tool => tool.availability === "ready").map(tool => tool.name);
      if (ready?.length) summary += `, ready=${ready.join(",")}`;
    }
    for (const listener of listeners) listener(status);
    return status;
  }

  function refresh() {
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    latest = fetchStatus(controller).finally(() => clearTimeout(timeout));
    return latest;
  }

  return {
    summary: () => Date.now() - stamp < 10_000 ? summary : "",
    read: () => active ? latest : refresh(),
    refresh,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const workerStatus = createWorkerStatus(signal =>
  transport.getJson<AssistantStatus>("/api/assistant/status", { signal, cache: "no-store" }),
);
