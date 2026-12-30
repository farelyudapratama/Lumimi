import { agendaCommand, listenAgenda } from "../transport/daily";
import { transport } from "../transport";
import * as i18n from "../i18n";
import { advance, localZone, wallTime } from "./agenda-time";

// Pet memuat penerjemah dari entry i18n.js terpisah.
function language() {
  return typeof window === "undefined" ? i18n : (window.__i18n ?? i18n);
}
function t(key: string, vars?: Record<string, string>): string {
  return language().t(key, vars);
}

export interface AgendaItem {
  id: string;
  title: string;
  due: number | null;
}

type Command =
  { kind: "list" } | { kind: "help"; example?: string } | { kind: "add"; title: string; due: number | null; weekday?: number; weekly?: boolean; daily?:boolean };

const weekdays = ["minggu", "senin", "selasa", "rabu", "kamis", "jumat", "sabtu",
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const namedDay = new RegExp(`\\b(?:(setiap|tiap|every|on)\\s+)?(?:hari\\s+)?(${weekdays.join("|")})\\b`, "i");

/** Tawaran draf saja. Jangan menebak waktu atau menyimpan komitmen dari obrolan. */
export function commitmentDraft(text: string): string | null {
  const line = text.trim();
  if (line.length > 240 || /[?\n\r]/.test(line)) return null;
  const match = /^(?:(?:aku|saya|gue|gw) (?:harus|perlu|mesti)|i (?:need to|have to|must))\s+(.+)$/i.exec(line);
  if (!match) return null;
  const title = match[1].replace(/[.!]+$/, "").trim();
  if (!/\S+\s+\S+/.test(title) || /^(?:tidak|bukan|nggak|gak|not|never)\b/i.test(title)) return null;
  return title;
}

function durationMs(amount: string, unit: string): number {
  const scale = /^(jam|h)/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1;
  return Number(amount) * scale * 1000;
}

/** Hanya permintaan eksplisit. Jangan salah ambil percakapan biasa sebagai tugas. */
export function parseAgenda(text: string, now: number): Command | null {
  const line = text
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();
  if (
    /^(?:(?:cek|lihat|buka|show(?: my)?) )?(?:agenda|daftar tugas|my tasks)(?: hari ini| today)?$/i.test(line)
  )
    return { kind: "list" };

  if (/^(?:catat|note|todo|tambah tugas|add task):?$/i.test(line))
    return { kind: "help", example: "agenda.noteExample" };
  const note = /^(?:tolong )?(?:catat(?:in|kan)?|tambah tugas|todo|add task|note)(?:\s*:\s*|\s+)(.+)$/i.exec(
    line,
  );
  if (note) return { kind: "add", title: note[1].trim(), due: null };

  const focus =
    /^(?:mulai |start )?(?:fokus|focus|timer)(?: (?:selama |for )?(\d{1,4})\s*(menit|mnt|min(?:ute)?s?|jam|hours?|detik|sec(?:ond)?s?))?$/i.exec(
      line,
    );
  if (focus) {
    const delay = durationMs(focus[1] ?? "25", focus[2] ?? "menit");
    if (delay <= 0) return { kind: "help", example: "agenda.timerExample" };
    const title = /^timer/i.test(line) ? t("agenda.timerDone") : t("agenda.break");
    return { kind: "add", title, due: now + delay };
  }

  const request =
    /^(?:tolong )?(?:ing[ae]t(?:in|kan)(?: aku| saya| gue| gw)?|remind me|pengingat)\b[,:]?\s*(.*)$/i.exec(
      line,
    );
  if (!request) return null;
  // Pisahkan tanggal lebih dahulu supaya “29 jam 9” tidak dibaca sebagai durasi.
  const date = /\b(?:(?:tanggal|on)\s+)?(\d{4})-(\d{2})-(\d{2})\b/i.exec(request[1]);
  const body = date ? request[1].replace(date[0], " ") : request[1];
  // Format pendek seperti 03/04 ambigu antarbahasa.
  if (/\b\d{1,4}[-/]\d{1,2}\b/.test(body)) return { kind: "help" };
  const relative =
    /\b(?:(?:dalam|in)\s+)?(\d{1,4})\s*(menit|mnt|min(?:ute)?s?|jam|hours?|detik|sec(?:ond)?s?)(?:\s+lagi)?\b/i;
  const clock =
    /\b(?:(besok|tomorrow)\s+)?(?:jam|pukul|at)\s*(\d{1,2})(?:[:.](\d{2}))?(?:\s*(pagi|siang|sore|malam|am|pm))?\b/i;
  const interval = relative.exec(body);
  const time = interval ?? clock.exec(body);
  if (!time) return { kind: "help" };
  const tomorrowAtEnd = !interval && !time[1] && /\s+(besok|tomorrow)$/i.test(body);
  const task = tomorrowAtEnd ? body.replace(/\s+(besok|tomorrow)$/i, "") : body;
  const daily = /\b(?:(?:tiap|setiap) hari|every day|daily)\b/i;
  const remaining = task.replace(time[0], " ");
  const everyDay = daily.test(remaining);
  if (everyDay && (date || interval || tomorrowAtEnd || time[1])) return {kind:"help"};
  const rest = remaining.replace(daily, " ");
  const day = namedDay.exec(rest);
  if (day && everyDay) return {kind:"help"};
  if (date && (day || interval || time[1] || tomorrowAtEnd)) return { kind: "help" };
  if (/\b(?:today|hari ini|tiap)\b/i.test(day ? rest.replace(day[0], "") : rest))
    return { kind: "help" };
  if (day && (interval || time[1] || tomorrowAtEnd || /\b(?:depan|next|lalu|last|ini|this)\b/i.test(rest)))
    return { kind: "help" };
  const title = (day ? rest.replace(day[0], " ") : rest)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[,:\s-]*(?:(?:untuk|buat|to)\s+)?/i, "")
    .trim();
  // Minta klarifikasi bila ada dua waktu atau tanggal yang belum didukung.
  if (
    (!title && !everyDay && !/^(setiap|tiap|every)$/i.test(day?.[1] ?? "")) ||
    relative.test(title) ||
    clock.test(title) ||
    /\b(?:besok|tomorrow|lusa|setiap|every|minggu depan|next week|senin|selasa|rabu|kamis|jumat|sabtu|minggu|tanggal|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
      title,
    )
  )
    return { kind: "help" };

  let due: number;
  if (interval) {
    if (/[.\d,:-]$/.test(body.slice(0, time.index))) return { kind: "help" };
    due = now + durationMs(time[1], time[2]);
  } else {
    if (/^[:.]\d/.test(body.slice(time.index + time[0].length))) return { kind: "help" };
    const [, tomorrow, hour, minute, period] = time;
    let h = Number(hour);
    const m = Number(minute ?? 0);
    if (h > 23 || m > 59 || (period && (h === 0 || h > 12))) return { kind: "help" };
    if (period) {
      h %= 12;
      if (/^(?:siang|sore|malam|pm)$/i.test(period)) h += 12;
    }
    const target = new Date(now);
    if (date) {
      const [year, month, dayOfMonth] = date.slice(1).map(Number);
      target.setFullYear(year, month - 1, dayOfMonth);
      target.setHours(h, m, 0, 0);
      if (target.getFullYear() !== year || target.getMonth() !== month - 1 ||
          target.getDate() !== dayOfMonth || target.getHours() !== h ||
          target.getMinutes() !== m || target.getTime() <= now) return { kind: "help" };
      return { kind: "add", title, due: target.getTime(), weekday: target.getDay() };
    }
    target.setHours(h, m, 0, 0);
    if (day) {
      const weekday = weekdays.indexOf(day[2].toLowerCase()) % 7;
      target.setDate(target.getDate() + (weekday - target.getDay() + 7) % 7);
      if (target.getTime() <= now) target.setDate(target.getDate() + 7);
      if (target.getHours() !== h || target.getMinutes() !== m) return { kind: "help" };
      return { kind: "add", title, due: target.getTime(), weekday, weekly: /^(setiap|tiap|every)$/i.test(day[1] ?? "") };
    }
    if (tomorrow || tomorrowAtEnd || target.getTime() <= now) target.setDate(target.getDate() + 1);
    due = target.getTime();
  }
  return due > now ? { kind: "add", title, due, ...(everyDay ? {daily:true} : {}) } : { kind: "help" };
}

const prefix = "lumimi.agenda.v1.";

/** Satu kejadian saja. Pengguna tetap menentukan durasi akhir di Calendar. */
export function calendarDraft(title: string, due: number) {
  const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const query = new URLSearchParams({action:"TEMPLATE", text:title, dates:`${utc(due)}/${utc(due + 30 * 60_000)}`});
  return `https://calendar.google.com/calendar/render?${query}`;
}

// Satu key per entri agar Chat dan Pet bisa menambah tugas bersamaan.
export function agendaItems(storage: Storage): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const item = JSON.parse(storage.getItem(key) ?? "null");
      if (
        item &&
        typeof item.id === "string" &&
        key === prefix + item.id &&
        typeof item.title === "string" &&
        (item.due === null || Number.isFinite(item.due))
      ) {
        items.push(item);
      }
    } catch {
      /* Entri rusak tidak memblokir agenda lain. */
    }
  }
  return items.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.id.localeCompare(b.id));
}

export function agendaTime(due: number): string {
  return new Date(due).toLocaleString(language().getLang() === "id" ? "id-ID" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export type Repeat = "none" | "daily" | "weekdays" | "weekly";
export type Entry = AgendaItem & {
  kind: "focus" | "timer" | "note" | "reminder";
  scheduled: number | null;
  localTime?: string | null;
  zone?: string | null;
  days?: number[] | null;
  delivery?: boolean | null;
  recurrence: Repeat;
  state: "open" | "done";
  created: number;
  updated: number;
  revision: number;
};
export type Journal = {
  items: Entry[];
  events: Array<{ id: string; at: number; operation?: string }>;
  skipped?: number;
  imported?: number;
  importedIds?: string[];
};
type Mutation =
  | { op: "save" | "done" | "undo" | "remove"; item: Entry; operation?: string }
  | { op: "clear" }
  | { op: "import"; items: Entry[] };

const browserKey = "lumimi.daily.v2";
const migrated = "lumimi.daily.imported";
let journal: Journal = { items: [], events: [] };
let version = 0;
let initial: Promise<void> | undefined;
const views = new Set<(data: Journal, overdue: Entry[]) => void>();
export const currentAgenda = () => journal;
export const isFocusing = () =>
  journal.items.some((i) => i.state === "open" && i.kind === "focus" && (i.due ?? 0) > Date.now());
export const openItems = (items: Entry[]) =>
  items
    .filter((i) => i.state === "open")
    .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.created - b.created);

export function asEntry(item: AgendaItem, now = Date.now()): Entry {
  const stamp = Number(item.id.split("-")[0]);
  const created = Number.isSafeInteger(stamp) && stamp > 0 && stamp <= now ? stamp : now;
  return {
    ...item,
    kind: item.due === null ? "note" : "reminder",
    scheduled: item.due,
    state: "open",
    recurrence: "none",
    revision: 0,
    created,
    updated: now,
  };
}

export function validateEntry(value: any): Entry {
  if (
    !value ||
    typeof value.id !== "string" ||
    !value.id ||
    value.id.length > 160 ||
    typeof value.title !== "string" ||
    !value.title.trim() ||
    value.title.length > 2000 ||
    !(value.due === null || (Number.isSafeInteger(value.due) && value.due > 0 && value.due < 253402300800000))
  )
    throw new Error("invalid");
  const entry = { ...asEntry(value), ...value };
  if (
    entry.scheduled !== null &&
    (!Number.isSafeInteger(entry.scheduled) || entry.scheduled <= 0 || entry.scheduled >= 253402300800000)
  )
    throw Error("invalid");
  if ((entry.scheduled === null) !== (entry.due === null)) throw Error("invalid");
  if (entry.zone != null) {
    if (typeof entry.zone !== "string" || !entry.zone || entry.zone.length > 100) throw Error("invalid");
    wallTime(entry.due ?? Date.now(), entry.zone);
  }
  if (entry.days != null && (!Array.isArray(entry.days) || entry.days.length > 7 ||
      entry.days.some((d:unknown)=>typeof d!=="number" || !Number.isInteger(d) || d<0 || d>6) ||
      new Set(entry.days).size !== entry.days.length)) throw Error("invalid");
  if (
    !["note", "reminder", "focus", "timer"].includes(entry.kind) ||
    !["open", "done"].includes(entry.state) ||
    (entry.kind === "note") !== (entry.due === null) ||
    !["none", "daily", "weekdays", "weekly"].includes(entry.recurrence) ||
    (entry.recurrence !== "none" &&
      (entry.kind !== "reminder" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.localTime)))
  )
    throw new Error("invalid");
  return entry;
}

export function complete(item: Entry, now: number): Entry {
  if (item.recurrence === "none" || item.scheduled === null) return { ...item, state: "done" };
  const due = advance(item,now);
  return { ...item, due, scheduled: due };
}

function legacyKeys() {
  return Object.keys(localStorage).filter((key) => key.startsWith(prefix));
}
export function clearLegacy() {
  for (const key of legacyKeys()) localStorage.removeItem(key);
}
export function readLegacy() {
  const items: Entry[] = [];
  const keys = legacyKeys();
  for (const key of keys) {
    try {
      const raw = JSON.parse(localStorage.getItem(key)!);
      if (prefix + raw.id === key)
        items.push(validateEntry(asEntry({ id: raw.id, title: raw.title, due: raw.due })));
    } catch {
      /* Laporkan jumlah entri rusak setelah impor. */
    }
  }
  return { items, broken: keys.length - items.length };
}

function browserData(): Journal {
  const saved = localStorage.getItem(browserKey);
  return saved ? JSON.parse(saved) : { items: [], events: [] };
}

export function applyBrowser(data: Journal, cmd: Mutation, now: number): Journal {
  if (cmd.op === "clear") return { items: [], events: [], importedIds: data.importedIds };
  function checkFocus(item: Entry) {
    const active = (i: Entry) => i.kind === "focus" && i.state === "open" && i.due! > now;
    if (active(item) && data.items.some((i) => i.id !== item.id && active(i))) throw Error("focus");
  }
  if (cmd.op === "import") {
    data = { ...data, items: [...data.items] };
    const ids = new Set([...(data.importedIds ?? []), ...data.items.map((i) => i.id)]);
    let imported = 0;
    for (const item of cmd.items) {
      if (ids.has(item.id)) continue;
      checkFocus(item);
      ids.add(item.id);
      data.items.push({ ...validateEntry(item), revision: 1 });
      imported++;
    }
    return { ...data, importedIds: [...ids], imported, skipped: cmd.items.length - imported };
  }
  const item = validateEntry(cmd.item);
  const prev = data.items.find((i) => i.id === item.id);
  if (cmd.op === "done" && data.events.some((e) => e.operation === cmd.operation)) return data;
  if (item.revision !== (prev?.revision ?? 0) || (!prev && cmd.op !== "save")) throw new Error("conflict");
  if (cmd.op !== "remove") checkFocus(item);
  if (cmd.op === "undo" && !data.events.some((e) => e.id === item.id && e.operation === cmd.operation))
    throw Error("conflict");
  data.items = data.items.filter((i) => i.id !== item.id);
  if (cmd.op === "remove") data.events = data.events.filter((e) => e.id !== item.id);
  else {
    if (cmd.op === "done") data.events.push({ id: item.id, at: now, operation: cmd.operation });
    if (cmd.op === "undo") data.events = data.events.filter((e) => e.operation !== cmd.operation);
    data.items.push({ ...item, updated: now, revision: item.revision + 1 });
  }
  return data;
}

let timer: number | undefined;
function render() {
  clearTimeout(timer);
  const now = Date.now();
  const timed = openItems(journal.items).filter((i) => i.due !== null);
  const due = timed.filter((i) => i.due! <= now);
  for (const view of views) view(journal, due);
  const next = timed.find((i) => i.due! > now);
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const at =
    transport.isEmbedded() && (window as any).__TAURI__?.event?.listen
      ? midnight.getTime()
      : Math.min(next?.due ?? Infinity, midnight.getTime(), now + 60000);
  timer = window.setTimeout(render, Math.max(50, at - now));
}

async function refresh() {
  const gen = ++version;
  const data = transport.isEmbedded() ? await agendaCommand<Journal>({ op: "list" }) : browserData();
  if (gen === version) {
    journal = data;
    render();
  }
}

export async function changeAgenda(cmd: Mutation) {
  let result: Journal;
  try {
    if (transport.isEmbedded()) result = await agendaCommand<Journal>(cmd);
    else {
      const write = () => {
        const data = applyBrowser(browserData(), cmd, Date.now());
        localStorage.setItem(browserKey, JSON.stringify(data));
        return data;
      };
      result = navigator.locks ? await navigator.locks.request(browserKey, write) : write();
    }
  } catch (error) {
    await refresh().catch(() => {});
    throw error;
  }
  if (cmd.op === "clear") clearLegacy();
  await refresh();
  return result;
}

export async function delivery(item:Entry, op:"claim"|"confirm") {
  return agendaCommand<{accepted:boolean;pet?:boolean}>({op,id:item.id,scheduled:item.scheduled,due:item.due});
}

function boot() {
  if(initial)return initial;
  if (!observing) {
    observing = true;
    const onChange = () => void refresh().catch(() => window.dispatchEvent(new Event("daily:error")));
    listenAgenda(onChange);
    window.addEventListener("storage", (e) => {
      if (!e.key || e.key === browserKey) onChange();
    });
    window.addEventListener("focus", onChange);
    window.addEventListener("pageshow", onChange);
    document.addEventListener("visibilitychange", onChange);
  }
  return (initial ??= (async () => {
    if (!localStorage.getItem(migrated)) {
      const { items, broken } = readLegacy();
      if (items.length || broken) {
        const out = await changeAgenda({ op: "import", items });
        window.dispatchEvent(
          new CustomEvent("daily:migrated", {
            detail: { count: out.imported, skipped: out.skipped, broken },
          }),
        );
      }
      localStorage.setItem(migrated, "1");
    }
    await refresh();
  })().catch(() => {
    initial=undefined;
    try {
      if (!localStorage.getItem(migrated)) {
        journal = { items: readLegacy().items, events: [] };
        render();
      }
    } catch {
      /* Akses profil WebView juga bisa gagal. */
    }
    window.dispatchEvent(new Event("daily:error"));
    throw new Error("storage");
  }));
}

let observing = false;
export function watchAgenda(view: (data: Journal, due: Entry[]) => void) {
  views.add(view);
  void boot()
    .then(render)
    .catch(() => {});
  return () => { views.delete(view); };
}

export async function handleAgenda(text: string): Promise<string | null> {
  const cmd = parseAgenda(text, Date.now());
  if (!cmd) return null;
  if (cmd.kind === "help") {
    if (/\b(besok pagi|tomorrow morning)\b/i.test(text)) {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      date.setHours(8, 0, 0, 0);
      window.dispatchEvent(
        new CustomEvent("daily:pick", {
          detail: {
            title: text
              .replace(
                /^(?:tolong )?(?:ing[ae]t(?:in|kan)(?: aku| saya| gue| gw)?|remind me|pengingat)\s*/i,
                "",
              )
              .replace(/besok pagi|tomorrow morning/i, "")
              .trim(),
            due: date.getTime(),
          },
        }),
      );
      return t("daily.pick");
    }
    return t(cmd.example ?? "agenda.example");
  }
  try {
    try {
      await boot();
    } catch {
      if (cmd.kind !== "list" || !journal.items.length || localStorage.getItem(migrated))
        throw Error("storage");
    }
    if (cmd.kind === "list") {
      const list = openItems(journal.items);
      return list.length
        ? list.map((i) => "• " + i.title + (i.due === null ? "" : " · " + agendaTime(i.due))).join("\n")
        : t("agenda.empty");
    }
    if (
      /\b(?:jam|pukul|at)\s*\d/i.test(text) &&
      !/\b(besok|tomorrow)\b/i.test(text) &&
      !cmd.daily && cmd.weekday === undefined && cmd.due !== null &&
      new Date(cmd.due).toDateString() !== new Date().toDateString()
    ) {
      window.dispatchEvent(new CustomEvent("daily:pick", { detail: { title: cmd.title, due: cmd.due } }));
      return t("daily.pick");
    }
    const item = asEntry({ id: Date.now() + "-" + crypto.randomUUID(), title: cmd.title || t("agenda.defaultTitle"), due: cmd.due });
    if (/^(?:(?:mulai|start) )?(?:focus|fokus|timer)\b/i.test(text.trim())) {
      item.kind = /timer/i.test(text) ? "timer" : "focus";
      if (item.kind === "focus" && isFocusing()) return t("daily.already");
    }
    if (item.kind === "reminder") {
      window.dispatchEvent(new CustomEvent("daily:pick", {detail:{
        title:item.title, due:item.due, zone:localZone(),
        recurrence:cmd.weekly ? "weekly" : cmd.daily ? "daily" : "none"
      }}));
      return t("agenda.review");
    }
    await changeAgenda({ op: "save", item });
    return item.due === null
      ? t("agenda.saved", { title: item.title })
      : t("agenda.set", { title: item.title, time: agendaTime(item.due) }) + (cmd.weekly ? ` · ${t("daily.weekly")}` : "");
  } catch (err) {
    return t(String(err).includes("focus") ? "daily.already" : "agenda.storage");
  }
}
