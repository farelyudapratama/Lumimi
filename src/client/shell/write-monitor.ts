import { invoke } from "../transport";
import { t } from "../i18n";
import { workerStatus } from "../agent/worker-status";

export type WriteSample = {
  rows: { key: string; name: string; bytes: number }[];
  missing: number;
  logical: boolean;
};
const quarter = 900_000;
const day = 86_400_000;
const limit = 50_000_000;

/** Selisih per identitas proses, tidak menjumlahkan kembali riwayat PID lama. */
export class WriteMonitor {
  private previous = new Map<string,number>();
  private last?: number;
  private idle = 0;
  private windowBytes = 0;
  private consecutive = 0;
  elapsed = 0;
  total = 0;
  rate: number | null = null;
  paused = false;
  missed = 0;
  sources = new Map<string,number>();

  interrupt() {
    this.idle = this.windowBytes = this.consecutive = 0;
    this.rate = null;
  }

  resume() {
    this.paused = false;
    this.interrupt();
  }

  record(now: number, sample: WriteSample, idle: boolean) {
    const delta = this.last === undefined ? 0 : now - this.last;
    this.last = now;
    const current = new Map<string,number>();
    const valid = delta > 0 && delta <= 90_000;
    let bytes = 0;
    this.missed += sample.missing;
    for (const row of sample.rows) {
      current.set(row.key, row.bytes);
      const old = this.previous.get(row.key);
      if (!valid || old === undefined || row.bytes < old) continue;
      const write = row.bytes - old;
      bytes += write;
      const name = this.sources.has(row.name) || this.sources.size < 32 ? row.name : "…";
      this.sources.set(name, (this.sources.get(name) ?? 0) + write);
    }
    for (const key of this.previous.keys()) if (!current.has(key)) this.missed++;
    this.previous = current;
    if (!valid) { this.interrupt(); return; }
    this.total += bytes;
    this.elapsed += delta;
    if (!idle || sample.missing) { this.interrupt(); return; }
    this.idle += delta;
    this.windowBytes += bytes;
    if (this.idle >= quarter) {
      this.rate = this.windowBytes * day / this.idle;
      this.consecutive = this.rate >= limit ? this.consecutive + 1 : 0;
      if (this.consecutive >= 2) this.paused = true;
      this.idle = this.windowBytes = 0;
    }
  }
}

let paused = false;
let channel: BroadcastChannel | undefined;
export function backgroundPaused() { return paused; }

/** Pet tidak menyimpan salinan status ke localStorage. */
export function followWriteGuard() {
  if (typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel("lumimi.io-guard");
  channel.onmessage = e => { if (typeof e.data === "boolean") paused = e.data; };
  channel.postMessage("state");
}

export function writePanel() {
  const panel = document.createElement("details");
  const title = document.createElement("summary");
  title.textContent = t("io.title");
  const summary = document.createElement("p");
  summary.style.whiteSpace = "pre-line";
  const note = document.createElement("p");
  const notice = document.createElement("aside");
  notice.id = "io-notice";
  notice.setAttribute("role","status");
  const label = document.createElement("span");
  const resume = document.createElement("button");
  resume.type = "button";
  resume.className = "mini-btn";
  resume.textContent = t("io.resume");
  notice.append(label, resume);
  notice.hidden = true;
  document.body.append(notice);
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "mini-btn";
  reset.textContent = t("io.reset");
  panel.append(title, summary, note, reset);
  let stats = new WriteMonitor();
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("lumimi.io-guard");
    channel.onmessage = e => { if (e.data === "state") channel?.postMessage(paused); };
  }
  const sync = () => {
    paused = stats.paused;
    channel?.postMessage(paused);
    notice.hidden = !paused && (stats.rate ?? 0) < 40_000_000;
    label.textContent = t(paused ? "io.pause" : "io.warning");
    resume.hidden = !paused;
  };
  resume.onclick = () => { stats.resume(); sync(); };
  reset.onclick = () => {
    stats = new WriteMonitor();
    stats.paused = paused;
    summary.textContent = t("io.wait");
    sync();
  };
  let inputAt = performance.now();
  const input = () => { inputAt = performance.now(); };
  for (const event of ["pointerdown","keydown","wheel"]) window.addEventListener(event, input, {passive:true});
  const sample = async () => {
    const current = stats;
    const [data, worker] = await Promise.all([invoke<WriteSample>("sample_writes"), workerStatus.read()]);
    if (stats !== current) return;
    if (!data) {
      stats.interrupt();
      summary.textContent = t("io.unavailable");
      sync();
      return;
    }
    const now = performance.now();
    const idle = now - inputAt >= 60_000 && !!worker && !worker.busy && !worker.vtuberRunning &&
      !worker.pendingApprovals?.length && !document.body.classList.contains("mode-vtuber");
    stats.record(now, data, idle);
    const rows = [...stats.sources.entries()].sort((a,b) => b[1] - a[1]).slice(0,8);
    summary.textContent = [
      t("io.summary",{seconds:Math.floor(stats.elapsed/1000), bytes:stats.total, count:data.rows.length, missed:stats.missed}),
      stats.rate == null ? t("io.wait") : t("io.rate",{mb:(stats.rate / 1e6).toFixed(2)}),
      ...rows.map(([name,bytes]) => name + " · " + bytes.toLocaleString() + " B"),
    ].join("\n");
    note.textContent = t(data.logical ? "io.logical" : "io.linux");
    sync();
  };
  let inFlight = false;
  function tick() {
    if (inFlight) return;
    inFlight = true;
    void sample().finally(() => { inFlight = false; });
  }
  tick();
  window.setInterval(tick,30_000);
  return panel;
}
