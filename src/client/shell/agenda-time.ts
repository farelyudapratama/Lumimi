import type { Entry } from "./agenda";

const day = 86400000;
const formatters = new Map<string,Intl.DateTimeFormat>();
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function wallTime(ms: number, zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", { timeZone:zone, year:"numeric", month:"2-digit",
      day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" });
    if (formatters.size >= 32) formatters.clear();
    formatters.set(zone,formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Tentukan waktu absolut dari tanggal lokal. Saat jam mundur pilih kejadian
 * pertama. Saat jam melompat maju gunakan menit valid berikutnya. */
export function fromWall(input: string, zone: string) {
  const target = Date.parse(input + ":00Z");
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0,16) !== input)
    throw Error("invalid");
  const offset = (ms:number) => Date.parse(wallTime(ms,zone) + ":00Z") - ms;
  const offsets = [...new Set([offset(target-day),offset(target),offset(target+day)])];
  for (let n=0; n<=1440; n++) {
    const stamp = target+n*60000;
    const candidates = offsets.map(o=>stamp-o).filter(ms=>ms+offset(ms)===stamp);
    if (candidates.length) return { due:Math.min(...candidates), shifted:n>0 };
  }
  throw Error("invalid");
}

function midnight(ms:number, zone:string) {
  return Date.parse(wallTime(ms,zone).slice(0,10)+"T00:00Z");
}

function daySet(item:Entry, first:number) {
  if (item.recurrence === "weekly") return item.days?.length ? item.days : [new Date(first).getUTCDay()];
  return item.recurrence === "weekdays" ? [1,2,3,4,5] : [0,1,2,3,4,5,6];
}

export function advance(item:Entry, now:number) {
  const zone = item.zone || localZone();
  const start = midnight(item.scheduled!,zone);
  const days = daySet(item,start);
  const after = Math.max(start+day,midnight(now,zone));
  for (let n=0; n<=7; n++) {
    const date = new Date(after+n*day);
    if (!days.includes(date.getUTCDay())) continue;
    const {due} = fromWall(date.toISOString().slice(0,10)+"T"+item.localTime,zone);
    if (due > now) return due;
  }
  throw Error("invalid");
}

export function missedCount(item:Entry, now:number) {
  if (item.state !== "open" || item.due===null || item.due > now || item.scheduled===null) return 0;
  if (item.recurrence==="none" || item.scheduled!==item.due) return 1;
  const zone = item.zone || localZone();
  const start = midnight(item.scheduled,zone);
  const today = midnight(now,zone);
  const days = daySet(item,start);
  const firstDay = new Date(start).getUTCDay();
  const gap = (today-start)/day;
  const count = Math.floor(gap/7)*days.length;
  const extra = days.filter(d=>(d-firstDay+7)%7 < gap%7).length;
  const dueToday = days.includes(new Date(today).getUTCDay()) &&
    fromWall(new Date(today).toISOString().slice(0,10)+"T"+item.localTime,zone).due <= now;
  return count+extra+Number(dueToday);
}
