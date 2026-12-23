/** Preferensi lokal per karakter. Tidak menyimpan isi percakapan. */
export type Affinity = {
  enabled: boolean;
  automatic: boolean;
  bold: boolean;
  score: number;
};

const clamp = (score: number) => Math.max(0, Math.min(100, Math.round(score)));

export function normalizeAffinity(raw?: Partial<Affinity> | null): Affinity {
  return {
    enabled: raw?.enabled === true,
    automatic: raw?.automatic === true,
    bold: raw?.bold === true,
    score: typeof raw?.score === "number" && Number.isFinite(raw.score) ? clamp(raw.score) : 50,
  };
}

export function affinityLevel(score: number) {
  return score <= 20 ? "cold" : score < 40 ? "distant" : score <= 60 ? "neutral"
    : score < 80 ? "warm" : "close";
}

export function affinityStyle(a: Affinity): string {
  if (!a.enabled) return "";
  const tone = {
    cold: a.bold
      ? "Sedang kesal. Boleh menolak ajakan dengan tegas, memotong rayuan atau meminta ruang secara blak-blakan."
      : "Jaga jarak. Jawab singkat, dingin namun sopan, terutama saat diajak bermesraan.",
    distant: "Masih canggung. Bersikap hati-hati, tidak cepat akrab.",
    neutral: "Sedang saling mengenal. Ramah, santai, biarkan kedekatan tumbuh perlahan.",
    warm: "Sudah akrab. Tunjukkan perhatian dan selipkan candaan personal bila sesuai.",
    close: a.bold
      ? "Sangat dekat. Boleh berinisiatif mengungkapkan rasa sayang atau menggoda dengan berani jika suasana dan hubungan mendukung."
      : "Sangat dekat. Tunjukkan kasih sayang dengan lembut dan tulus sesuai hubungan.",
  }[affinityLevel(a.score)];
  return `\nGaya hubungan karakter: ${tone} Ikuti persona dan konteks. Hormati penolakan dan batas pengguna. Jangan menghina, memaksa, menuntut balasan, atau menyebut skor. Tetap bantu permintaan praktis.\n`;
}

// Hanya ungkapan langsung yang berdiri sendiri. Kutipan, negasi, curhat,
// penolakan dan pesan ambigu tidak dijadikan penilaian sentimen.
export function affinityDelta(text: string): number {
  const line = text.toLowerCase().trim().replace(/[.!…❤️🥰😊💕\s]+$/gu, "").replace(/\s+/g, " ");
  if (/^(?:(?:aku|gue|gw|saya) )?(?:sayang|suka|kangen|cinta) (?:kamu|lo|lu|sama kamu|sama lo|sama lu)$|^i (?:love|miss|like) you$/.test(line)) return 6;
  if (/^(?:makasih|terima kasih|thanks|thank you|maaf|sorry)(?: ya| banget| so much| udah nemenin(?: aku| gue| gw)?| sudah menemani(?:ku| aku)?)?$/.test(line)) return 3;
  if (/^(?:(?:aku|gue|gw|saya) )?benci (?:kamu|lo|lu|sama kamu|sama lo|sama lu)$|^i hate you$/.test(line)) return -8;
  if (/^(?:kamu|lu|lo) (?:bodoh|tolol|goblok|brengsek)(?: banget)?$|^you(?:'re| are) (?:stupid|an idiot)$/.test(line)) return -6;
  return 0;
}

function activeKey() {
  const bridge = typeof window !== "undefined" && window.__live2dAgent;
  const model = bridge && bridge.isReady?.() && bridge.modelKey?.();
  return model ? `lumimi.affinity.v1:${model}` : "";
}

export function currentAffinity() {
  const key = activeKey();
  let raw = "";
  try {
    if (key) raw = window.localStorage.getItem(key) || "";
    return { key, raw, value: normalizeAffinity(raw ? JSON.parse(raw) : null) };
  } catch {
    return { key, raw, value: normalizeAffinity() };
  }
}

export function saveAffinity(key: string, value: Affinity): boolean {
  if (!key || key !== activeKey()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(normalizeAffinity(value)));
    window.dispatchEvent?.(new Event("affinity:changed"));
    return true;
  } catch {
    return false;
  }
}

export function affinityTurn(text: string, allowUpdate: boolean) {
  const { key, raw, value } = currentAffinity();
  const delta = value.enabled && value.automatic && allowUpdate ? affinityDelta(text) : 0;
  const next = { ...value, score: clamp(value.score + delta) };
  return {
    style: affinityStyle(next),
    commit() {
      if (next.score === value.score) return;
      // Perubahan slider, reset, dan pindah karakter saat streaming harus menang.
      const current = currentAffinity();
      if (current.key === key && current.raw === raw) saveAffinity(key, next);
    },
  };
}
