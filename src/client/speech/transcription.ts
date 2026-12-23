import { transport } from "../transport";
import { sttText } from "../pet/chat";
import type { Recording } from "../pet/voice";

export type MicConfig = {
  provider?: string;
  endpoint?: string;
  apiKey?: string;
  device?: string;
  model?: string;
  language?: string;
  autoSend?: boolean;
  silenceMs?: number;
  maxMs?: number;
  vadThreshold?: number;
};

export function transcriptionRoute(cfg: MicConfig, native: boolean) {
  switch (cfg.provider || "auto") {
    case "auto":
    case "local": return native ? "local" : "browser";
    case "browser": return "browser";
    case "openai":
      if (!cfg.apiKey?.trim() || cfg.apiKey.startsWith("MASUKKAN")) return null;
      return "openai:" + encodeURIComponent(cfg.endpoint || "");
    default: return null;
  }
}

export function rms(buf: Float32Array | null) {
  if (!buf?.length) return 0;
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

export function resampleTo16k(data: Float32Array, rate: number) {
  if (!data.length || rate === 16000) return data;
  const ratio = rate / 16000;
  const out = new Float32Array(Math.max(1, Math.floor(data.length / ratio)));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio, a = Math.floor(pos), frac = pos - a;
    out[i] = data[a] * (1 - frac) + data[Math.min(a + 1, data.length - 1)] * frac;
  }
  return out;
}

export function shouldAutoStop(now: number, rec: {
  spokeOnce: boolean; lastVoiceAt: number; startedAt: number; silenceMs: number; maxMs: number;
}) {
  if (rec.spokeOnce && now - rec.lastVoiceAt >= rec.silenceMs) return "silence";
  if (now - rec.startedAt >= rec.maxMs) return "max";
  return null;
}

let cached: { key: string; worker: Worker } | undefined;
let idleTimer = 0;

export async function transcribe(
  audio: Recording, cfg: MicConfig, route: string, signal: AbortSignal, loading: (on: boolean, mb?: number) => void,
) {
  signal.throwIfAborted();
  if (route !== "browser") return sttText(transport.fetch, audio.wav, route, signal);
  const model = cfg.model || "Xenova/whisper-base";
  const key = JSON.stringify([model, cfg.device]);
  loading(true);
  clearTimeout(idleTimer);
  if (cached?.key !== key) {
    cached?.worker.terminate();
    cached = { key, worker: new Worker("js/whisper-worker.js", { type: "module" }) };
  }
  const { worker } = cached;
  // Inferensi WASM bisa memblokir thread. Batal harus tetap bisa menghentikannya.
  return new Promise<string>((resolve, reject) => {
    const discard = () => {
      worker.terminate();
      if (cached?.worker === worker) cached = undefined;
    };
    const fail = () => {
      signal.removeEventListener("abort", fail);
      discard();
      reject(signal.reason ?? new Error("Whisper"));
    };
    signal.addEventListener("abort", fail, { once: true });
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (signal.aborted) return;
      if (data.type === "progress") return loading(true, data.mb);
      if (data.type === "ready") return loading(false);
      if (data.type !== "result") return fail();
      signal.removeEventListener("abort", fail);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      idleTimer = window.setTimeout(discard, 120000);
      resolve(data.text);
    };
    const samples = resampleTo16k(audio.samples, audio.sampleRate);
    worker.postMessage({ model, device: cfg.device, language: cfg.language, samples }, [samples.buffer]);
  });
}
