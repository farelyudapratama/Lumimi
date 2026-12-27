import { concatFloat32, encodeWav } from "./wav";

export type Recording = { wav: Uint8Array; samples: Float32Array; sampleRate: number };

export interface Recorder {
  /** Mulai rekam (mic nyala). Gagal → melempar (pemanggil menampilkan i18n). */
  start(): Promise<void>;
  /** Berhenti + kembalikan WAV PCM16 mono (null bila tak pernah start). */
  stop(): Promise<Recording | null>;
  snapshot(): Recording | null;
  cancel(): void;
  /** Mic sedang nyala? */
  isOn(): boolean;
}

/** Worklet: kumpulkan buffer input, kirim ke main thread (transfer). */
const WORKLET_SRC = `
class PetCollector extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(new Float32Array(ch));
    return true;
  }
}
registerProcessor("pet-collector", PetCollector);
`;

export function createRecorder(opts: {
  sampleRate?: number;
  deviceId?: string;
  onSamples?: (data: Float32Array) => void;
  onDisconnect?: () => void;
  testOnly?: boolean;
} = {}): Recorder {
  const targetRate = opts.sampleRate ?? 16000;
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let chunks: Float32Array[] = [];
  let on = false;
  let generation = 0;
  let opening = false;

  function release() {
    generation++;
    opening = on = false;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    const previous = ctx;
    ctx = null;
    if (previous) void previous.close().catch(() => {});
    chunks = [];
  }

  return {
    cancel: release,
    snapshot() {
      if (!on || !ctx || !chunks.length) return null;
      const rate = ctx.sampleRate;
      const samples = concatFloat32(chunks);
      return { samples, sampleRate: rate, wav: encodeWav(samples, rate) };
    },
    isOn() {
      return on;
    },
    async start(): Promise<void> {
      if (on || opening) return;
      opening = true;
      const own = ++generation;
      let url = "";
      try {
        const input = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1, echoCancellation: true, noiseSuppression: true,
            deviceId: opts.deviceId ? { exact: opts.deviceId } : undefined,
          },
        });
        // Pengguna bisa melepas tombol saat izin OS masih terbuka.
        if (own !== generation) {
          input.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = input;
        for (const track of input.getTracks()) {
          track.onended = () => { if (own === generation) opts.onDisconnect?.(); };
        }
        ctx = new AudioContext({ sampleRate: targetRate });
        if (ctx.state === "suspended") await ctx.resume();
        if (own !== generation) return;
        url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "application/javascript" }));
        await ctx.audioWorklet.addModule(url);
        if (own !== generation) return;
        const node = new AudioWorkletNode(ctx, "pet-collector");
        node.port.onmessage = (e: MessageEvent) => {
          if (!on || own !== generation || !(e.data instanceof Float32Array)) return;
          if (!opts.testOnly) chunks.push(e.data);
          opts.onSamples?.(e.data);
        };
        ctx.createMediaStreamSource(stream).connect(node);
        // Worklet tidak ke destination (mic tidak di-echo ke speaker).
        on = true;
      } catch (e) {
        if (own !== generation) return;
        release();
        throw e;
      } finally {
        if (url) URL.revokeObjectURL(url);
        if (own === generation) opening = false;
      }
    },
    async stop(): Promise<Recording | null> {
      const rate = ctx?.sampleRate;
      const data = on ? chunks : [];
      on = false;
      release();
      if (!rate || !data.length) return null;
      const samples = concatFloat32(data);
      return { wav: encodeWav(samples, rate), samples, sampleRate: rate };
    },
  };
}
