/**
 * pet/voice — perekam press-to-talk (getUserMedia → AudioWorklet → Float32).
 *
 * TIDAK mengirim audio ke mana pun di sini: hasilnya Uint8Array WAV yang
 * dikirim pemanggil ke /api/stt (whisper in-process loopback 127.0.0.1 —
 * proses lokal, bukan jaringan; provider cloud HANYA bila user memilihnya
 * sadar, aturan repo). AudioWorklet dimuat dari Blob URL agar halaman pet
 * tetap satu file logika tanpa aset tambahan.
 */

import { concatFloat32, encodeWav } from "./wav";

export interface Recorder {
  /** Mulai rekam (mic nyala). Gagal → melempar (pemanggil menampilkan i18n). */
  start(): Promise<void>;
  /** Berhenti + kembalikan WAV PCM16 mono (null bila tak pernah start). */
  stop(): Promise<{ wav: Uint8Array; sampleRate: number } | null>;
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

export function createRecorder(opts: { sampleRate?: number } = {}): Recorder {
  const targetRate = opts.sampleRate ?? 16000;
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let chunks: Float32Array[] = [];
  let on = false;
  let generation = 0;
  let opening = false;

  function release() {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    const previous = ctx;
    ctx = null;
    if (previous) void previous.close().catch(() => {});
    chunks = [];
  }

  return {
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
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        // Pengguna bisa melepas tombol saat izin OS masih terbuka.
        if (own !== generation) {
          input.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = input;
        ctx = new AudioContext({ sampleRate: targetRate });
        url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "application/javascript" }));
        await ctx.audioWorklet.addModule(url);
        if (own !== generation) return;
        const node = new AudioWorkletNode(ctx, "pet-collector");
        node.port.onmessage = (e: MessageEvent) => {
          if (on && own === generation && e.data instanceof Float32Array) chunks.push(e.data);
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
    async stop(): Promise<{ wav: Uint8Array; sampleRate: number } | null> {
      generation++;
      opening = false;
      const rate = ctx?.sampleRate;
      const data = on ? chunks : [];
      on = false;
      release();
      if (!rate || !data.length) return null;
      return { wav: encodeWav(concatFloat32(data), rate), sampleRate: rate };
    },
  };
}
