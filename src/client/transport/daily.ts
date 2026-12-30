import { invoke, transport } from "./index";

export type DailyOptions = {
  ai: "agenda" | "local" | "configured";
  localId: string;
  pauseMemory: boolean;
  suggestions: boolean;
  silentUntil: number;
  quietStart: string;
  quietEnd: string;
  activity: boolean;
  briefing: boolean;
  goal: number;
  learnRoutines: boolean;
  tone: "default" | "brief" | "warm";
};

const defaults: DailyOptions = {
  ai: "configured",
  localId: "",
  pauseMemory: false,
  suggestions: true,
  silentUntil: 0,
  quietStart: "",
  quietEnd: "",
  activity: false,
  briefing: true,
  goal: 0,
  learnRoutines: false,
  tone: "default",
};
export const options = { ...defaults };
type Request = Record<string, unknown>;

async function ipc<T>(name: string, cmd: Request): Promise<T> {
  // Teruskan kegagalan domain ke UI. Jangan mencoba adapter lain setelah gagal menulis.
  const host = (window as any).__TAURI__;
  return (host.core?.invoke ?? host.invoke)(name, { cmd });
}

export async function sessionCommand<T>(cmd: Request) {
  const response=await ipc<T>("companion_session", {...cmd, private: options.pauseMemory});
  if ((response as any)?.storageError) window.dispatchEvent(new Event("conversation:storage-error"));
  return response;
}
export function petWorker(action:"stop"|"review",task:string){
  return invoke<boolean>("pet_worker",{action,task});
}
export function agendaCommand<T>(cmd: Request) {
  return ipc<T>("agenda_command", cmd);
}
export function listenAgenda(refresh: () => void) {
  if (transport.isEmbedded()) {
    const listen = (window as any).__TAURI__.event?.listen;
    if (listen) void listen("agenda-changed", refresh).catch(() => window.setInterval(refresh, 30000));
  }
}

function settings<T>(cmd: Request) {
  return ipc<T>("companion_settings", cmd);
}
export function decisionCommand<T>(kind: string, data: Request = {}) {
  return settings<T>({ ...data, op: "decision", kind });
}
export function viewerVisits(character: string, clear: boolean) {
  return settings<boolean>({op:"viewerVisits",character,clear});
}
export type DesktopPrefs = { tray: boolean; shortcuts: boolean; notifications: boolean };
export type DesktopInfo = {
  supported?: boolean;
  platform?: "linux" | "windows";
  capabilities?: { startup: boolean; tray: boolean; shortcuts: boolean; notifications: boolean };
  prefs: DesktopPrefs;
  startup: boolean;
  ram: number;
  available: number;
  cores: number;
};
export function desktopInfo() {
  return ipc<DesktopInfo>("desktop_control", { op: "get" });
}
export function saveDesktop(prefs: DesktopPrefs, startup: boolean) {
  return ipc<DesktopInfo>("desktop_control", { op: "save", prefs, startup });
}
export function desktopAction(op: "capture" | "exit" | "notify", text?: string) {
  return ipc<boolean>("desktop_control", { op, text });
}
export function localModels(baseUrl: string) {
  return settings<Array<{ id: string; context: number | null }>>({ op: "models", baseUrl });
}
export function testLocal(baseUrl: string, model: string) {
  return settings<{ id: string; ms: number; streaming: boolean; tools: boolean }>({
    op: "probe",
    baseUrl,
    model,
    save: true,
  });
}
export async function getDailyConfig() {
  const cfg = transport.isEmbedded()
    ? await settings<any>({ op: "get" })
    : await transport.getJson("/api/config");
  Object.assign(options, defaults, cfg.companion);
  return cfg;
}
let saving = Promise.resolve();
export function updateOptions(patch: Partial<DailyOptions>) {
  const pending = saving.then(() => saveOptions({ ...options, ...patch }));
  saving = pending.catch(() => {});
  return pending;
}
export async function saveOptions(next: DailyOptions) {
  const saved = transport.isEmbedded()
    ? await settings<DailyOptions>({ op: "save", options: next })
    : (await transport.postJson("/api/config", { action: "saveCompanion", options: next })).companion;
  Object.assign(options, next, saved);
  window.dispatchEvent(new Event("daily:settings"));
  try { localStorage.setItem("lumimi.settings.revision", crypto.randomUUID()); } catch {}
}
export async function activity() {
  if (!transport.isEmbedded() || !options.activity) return null;
  return settings<string | null>({ op: "activity" }).catch(() => null);
}

export type PersonalMemory = { id: string; source?: string; origin?: string; text: string; updatedAt?: number };
export async function memoryCommand(request: Request): Promise<PersonalMemory[]> {
  const result = transport.isEmbedded()
    ? await settings<any>({ op: "memory", request })
    : request.op === "list"
      ? await transport.getJson("/api/companion/memory?review=1")
      : await transport.postJson("/api/companion/memory", request);
  if (!Array.isArray(result.entries)) throw new Error("memory");
  if (request.op === "edit" || request.op === "forget") {
    window.dispatchEvent(new Event("daily:memory-revised"));
    try { localStorage.setItem("lumimi.memory.revision", crypto.randomUUID()); } catch {}
  }
  return result.entries;
}

export function listenOptions() {
  window.addEventListener("storage", (event) => {
    if (event.key === "lumimi.memory.revision") window.dispatchEvent(new Event("daily:memory-revised"));
    if (event.key === "lumimi.settings.revision") {
      void getDailyConfig()
        .then(() => window.dispatchEvent(new Event("daily:settings")))
        .catch(() => {});
    }
  });
  return getDailyConfig().catch(() => null);
}
