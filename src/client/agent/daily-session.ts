import { initLoopback, transport } from "../transport";
import { backgroundPaused } from "../shell/write-monitor";
import { activity, options, sessionCommand } from "../transport/daily";
import { isFocusing } from "../shell/agenda";
import { workerOccupied, workerStatus } from "./worker-status";
import type { StoredTurn } from "./companion-memory";

export type Source = "chat" | "pet";
type Snapshot = { epoch: number; generation: number; turns: StoredTurn[]; summary: string };
type Message = {
  type: "pick" | "error" | "ping" | "input" | "reply" | "cancel" | "interrupt" | "ack" | "petSpeaking" | "mic" | "resetVoice" | "topic";
  id: string;
  text?: string;
};
type Peer = (message: Message) => void;
let peer: BroadcastChannel | null = null;
let petSpeaking = false;
let localMic = false;
let peerMicUntil = 0;
let latest = "";

export function micActive() {
  return localMic || peerMicUntil > Date.now();
}

export function setMicActive(active: boolean, monitoring = false) {
  localMic = active;
  postPeer("mic", "", active ? monitoring ? "monitor" : "on" : "off");
}

export async function connectPeer(receive: Peer) {
  if (typeof BroadcastChannel === "undefined") return;
  // Origin WebView bisa sama pada dua instalasi. Bedakan proses lewat port terverifikasi.
  const port = transport.isEmbedded() ? await initLoopback() : null;
  if (transport.isEmbedded() && !port) return;
  peer = new BroadcastChannel("lumimi.companion.live" + (port ? "." + port : ""));
  peer.onmessage = (event) => {
    const msg = event.data as Message;
    if (!msg || typeof msg.id !== "string") return;
    if (msg.type === "petSpeaking") petSpeaking = msg.text === "on";
    if (msg.type === "mic") {
      const previous = peerMicUntil;
      peerMicUntil = msg.text === "off" ? 0 : Date.now() + 5000;
      if (msg.text === "monitor" || (previous > Date.now() && msg.text !== "speech") || !peerMicUntil) return;
    }
    receive(msg);
  };
}
export function postPeer(type: Message["type"], id: string, text?: string) {
  peer?.postMessage({ type, id, text });
}
export function interruptPeer(id: string) {
  latest = id;
  postPeer("interrupt", id);
}
export function petReply(id: string, text: string) {
  if (id === latest) postPeer("reply", id, text);
}

/** Pengurutan IPC mempertahankan begin A sebelum begin B walau A segera di-Stop. */
export class SessionLink {
  private epoch = 0;
  private generation = 0;
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private send: (cmd: Record<string, unknown>) => Promise<Snapshot> = sessionCommand) {}
  run(op: string, fields: Record<string, unknown> = {}) {
    const call = this.tail.then(async () => {
      const result = await this.send({ op, epoch: this.epoch, generation: this.generation, ...fields });
      this.epoch = result.epoch;
      this.generation = result.generation;
      return result;
    });
    this.tail = call.catch(() => {});
    return call;
  }
}

export function inQuietHours(date: Date, start: string, end: string) {
  if (!start || !end || start === end) return false;
  const now = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/** Gaya pilihan pengguna berlaku di kedua jendela, termasuk ketika rig belum siap. */
export function voiceStyle(tone = options.tone) {
  if (tone === "brief")
    return "\nJawab langsung dan ringkas. Hindari basa-basi dan pertanyaan penutup otomatis.";
  if (tone === "warm")
    return "\nGunakan bahasa santai dan hangat. Ikuti emosi percakapan tanpa memaksakan keceriaan.";
  return "";
}

export function ambientStyle(hour: number, variation: number) {
  const period =
    hour < 5 || hour >= 22
      ? "malam larut"
      : hour < 11
        ? "pagi"
        : hour < 16
          ? "siang"
          : hour < 19
            ? "sore"
            : "malam";
  const motif = [
    "Sampaikan satu pengamatan ringan.",
    "Beri dukungan singkat tanpa pertanyaan.",
    "Ajak mengobrol dengan satu pertanyaan ringan.",
  ];
  return (
    "\nWaktu lokal " +
    period +
    ". " +
    motif[variation % motif.length] +
    " Jangan mengarang aktivitas pengguna atau mengulang sapaan terakhir."
  );
}

export function greetingBlock(now = new Date()) {
  if (backgroundPaused()) return "paused";
  if (!options.suggestions) return "off";
  if (now.getTime() < options.silentUntil) return "paused";
  if (isFocusing()) return "focus";
  if (inQuietHours(now, options.quietStart, options.quietEnd)) return "quiet";
  if (options.ai === "agenda") return "agenda";
  return null;
}

function blocked(source: Source, mode: string, speaking: boolean) {
  return (
    mode !== (source === "pet" ? "pet" : "stage") ||
    speaking ||
    micActive() ||
    petSpeaking ||
    greetingBlock() !== null
  );
}

export async function maySuggest(source: Source, mode: string, speaking = false) {
  if (blocked(source, mode, speaking)) return false;
  if (workerOccupied(await workerStatus.read())) return false;
  if (
    options.activity &&
    transport.isEmbedded() &&
    ["presentation", "work"].includes((await activity()) ?? "")
  )
    return false;
  return !blocked(source, mode, speaking);
}
