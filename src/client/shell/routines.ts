import { asEntry, type Journal, type Entry } from "./agenda";

/** Tujuh tanggal kalender lokal, termasuk hari ini. Selisih durasi bisa berubah saat DST. */
export function weeklyStats(data: Journal, now: number, goal: number, learn: boolean) {
  const dates = new Map<string, number>();
  const day = new Date(now);
  day.setHours(12, 0, 0, 0);
  for (let n = 0; n < 7; n++) {
    dates.set(day.toDateString(), 0);
    day.setDate(day.getDate() - 1);
  }
  const items = new Map(data.items.map((i) => [i.id, i]));
  const habits = new Map<string, Set<string>>();
  const open = new Set(data.items.filter((i) => i.state === "open").map((i) => i.title.trim().toLowerCase()));
  for (const e of data.events) {
    if (e.at > now) continue;
    const key = new Date(e.at).toDateString();
    if (!dates.has(key)) continue;
    dates.set(key, dates.get(key)! + 1);
    if (!learn) continue;
    const item = items.get(e.id);
    if (!item || item.recurrence !== "none" || item.kind === "focus" || item.kind === "timer") continue;
    const title = item.title.trim().toLowerCase();
    if (open.has(title)) continue;
    const days = habits.get(title) ?? new Set<string>();
    days.add(key);
    habits.set(title, days);
  }
  const counts = [...dates.values()];
  const repeated = [...habits].filter(([, days]) => days.size >= 3).sort((a, b) => b[1].size - a[1].size)[0];
  return {
    today: counts[0],
    total: counts.reduce((sum, n) => sum + n, 0),
    days: counts.filter((n) => n > 0).length,
    met: goal > 0 ? counts.filter((n) => n >= goal).length : 0,
    suggestion: repeated
      ? data.items.find((i) => i.title.trim().toLowerCase() === repeated[0])?.title
      : undefined,
  };
}

export function newRoutine(id: string, title: string, hour: number, now: number): Entry {
  const date = new Date(now);
  date.setHours(hour, 0, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return {
    ...asEntry({ id, title, due: date.getTime() }, now),
    recurrence: "daily",
    localTime: String(hour).padStart(2, "0") + ":00",
  };
}

/** Perubahan judul atau penyegaran sesudah sleep tidak mengirim pengingat kedua. */
export function newDeadlines(due: Entry[], previous: Set<string>) {
  const current = new Set(due.map((i) => JSON.stringify([i.id, i.due])));
  return { current, count: [...current].filter((k) => !previous.has(k)).length };
}
