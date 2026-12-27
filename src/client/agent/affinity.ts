/** Preferensi lokal per karakter. Tidak menyimpan isi percakapan. */
export type Affinity = {
  enabled: boolean;
  automatic: boolean;
  bold: boolean;
  score: number;
  history?: Bond;
  milestones?: boolean;
};
type Level = ReturnType<typeof affinityLevel>;
type Bond = {
  warmth:number; tension:number; level:Level; last:number; first:number; days:number;
  session:number; gain:number; loss:number; trend:number;
  care:number; repair:number; attack:number; milestone:number;
};
const DAY=86_400_000, SESSION=30*60_000;
const finite=(x:unknown)=>typeof x==="number" && Number.isFinite(x) && x>0 ? Math.floor(x) : 0;
const levels=["cold","distant","neutral","warm","close"] as const;
function history(h: Partial<Bond>, score:number):Bond {
  const level=affinityLevel(score);
  const prev=h.level && levels.includes(h.level) ? h.level : level;
  // Pita tiga poin di ambang tahap agar suasana tidak bolak-balik.
  const stable=prev===affinityLevel(Math.max(0,score-3)) || prev===affinityLevel(Math.min(100,score+3));
  return {
    warmth:clamp(finite(h.warmth??50)),tension:Math.min(3,finite(h.tension)),level:stable?prev:level,
    last:finite(h.last),first:finite(h.first),days:finite(h.days),session:finite(h.session),
    gain:finite(h.gain),loss:finite(h.loss),trend:Math.sign(Number(h.trend)||0),
    care:finite(h.care),repair:finite(h.repair),attack:finite(h.attack),milestone:finite(h.milestone),
  };
}

const clamp = (score: number) => Math.max(0, Math.min(100, Math.round(score)));

export function normalizeAffinity(raw?: Partial<Affinity> | null): Affinity {
  const score=typeof raw?.score === "number" && Number.isFinite(raw.score) ? clamp(raw.score) : 50;
  return {
    enabled: raw?.enabled === true,
    automatic: raw?.automatic === true,
    bold: raw?.bold === true,
    score, milestones:raw?.milestones===true,
    history:raw?.history ? history(raw.history,score) : undefined,
  };
}

export function affinityLevel(score: number) {
  return score <= 20 ? "cold" : score < 40 ? "distant" : score <= 60 ? "neutral"
    : score < 80 ? "warm" : "close";
}

export function bondNow(a:Affinity,now=Date.now()){
  const h=history(a.history??{},a.score);
  const gap=h.last ? Math.max(0,now-h.last) : 0;
  const warmth=Math.round(50+(h.warmth-50)*Math.exp(-gap/(3*DAY)));
  const tension=h.attack && now-h.attack>=3*DAY ? 0 : Math.max(0,h.tension-Math.floor(gap/DAY));
  return {...h,warmth,gap,tension,trend:gap>=SESSION?0:h.trend};
}
export function bondEmotion(a:Affinity,emotion?:string|null){
  if (!a.enabled || !a.automatic || !a.history || (emotion && emotion!=="normal")) return emotion;
  const h=bondNow(a);
  if (h.tension) return "sedih";
  return h.warmth>=70 && a.score>=61 ? "senang" : emotion;
}
export function affinityStyle(a: Affinity,now=Date.now()): string {
  if (!a.enabled) return "";
  const h=bondNow(a,now);
  const dynamic=a.automatic && !!a.history;
  const mood=!dynamic ? "" : h.tension ? "Jaga batas dengan tenang, tanpa merayu. Terima upaya berdamai tanpa mengungkit konflik."
    : h.warmth>=70 ? "Suasana hangat. Boleh lebih ekspresif bila cocok." : h.warmth<40 ? "Suasana masih canggung, bersikap lembut." : "";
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
  }[dynamic ? h.level : affinityLevel(a.score)];
  const continuity=dynamic && h.days>=3 ? " Sudah beberapa kali bertemu. Lanjutkan topik hanya bila ada konteks nyata." : "";
  return `\nGaya hubungan karakter: ${dynamic && h.tension ? "" : tone} ${mood}${continuity} Ikuti persona dan konteks. Hormati penolakan dan batas pengguna. Jangan menghina, memaksa, menuntut balasan, membuat pengguna merasa bersalah, atau menyebut skor. Tetap bantu permintaan praktis.\n`;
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

export function currentAffinity(path?:string) {
  const key = path ? "lumimi.affinity.v1:"+path.replace(/[^\p{L}\p{N}_]/gu,"_") : activeKey();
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

export function advanceAffinity(value:Affinity,text:string,now:number,signal?:string):Affinity {
  if (!value.enabled || !value.automatic || !text.trim()) return value;
  const h=bondNow(value,now);
  if (now<h.last) return value;
  if (!h.last || h.gap>=SESSION || now-h.session>=SESSION) {
    h.session=now; h.gain=h.loss=0; h.trend=0;
  }
  if (!h.first) h.first=now;
  if (!h.last || Math.floor(now/DAY)>Math.floor(h.last/DAY)) h.days++;
  const direct=affinityDelta(text);
  // Keputusan semantik tidak boleh menghukum curhat, penolakan, atau kutipan.
  const safe=!/[?？"“”`]|(?:^|\s)(?:tidak|gak|nggak|jangan|bukan|berhenti|dia|not|never|stop|don't|myself|diriku)(?:\s|$)/iu.test(text);
  const apology=/^(?:aku |gue |gw |saya )?(?:maaf|sorry)\b/i.test(text.trim());
  const kind=signal==="joke" ? null : direct<0 ? "attack"
    : apology && (direct>0 || (safe && signal==="repair")) ? "repair"
    : direct>0 || (safe && signal==="care" && /\b(?:kamu|lo|lu|you|thanks|makasih|terima kasih)\b/i.test(text)) ? "care" : null;
  let change=0;
  if (kind && (!h[kind] || now-h[kind]>=600_000)) {
    h[kind]=now;
    if (kind==="attack") {
      change=-Math.min(-direct,Math.max(0,12-h.loss));
      h.loss-=change;
      h.tension=Math.min(3,h.tension+1);
      h.warmth=clamp(h.warmth-22);
    } else {
      const points=kind==="repair" && !h.tension ? 0 : direct || 2;
      change=Math.min(points,Math.max(0,9-h.gain));
      h.gain+=change;
      if (kind==="repair" || now-h.attack>=SESSION) h.tension=Math.max(0,h.tension-1);
      h.warmth=clamp(h.warmth+(kind==="repair" ? 12 : 10));
    }
  }
  if (h.last && h.gap>=SESSION && kind!=="attack") h.warmth=clamp(h.warmth+4);
  h.trend=Math.sign(h.gain-h.loss);
  h.last=now;
  h.milestone=[30,7,3].find(n=>h.days>=n)??0;
  const score=clamp(value.score+change);
  if (!value.history) h.level=affinityLevel(score);
  return {...value,score,history:history(h,score)};
}

export function affinityTurn(text: string, allowUpdate: boolean) {
  const { key, raw, value } = currentAffinity();
  const automatic=value.enabled && value.automatic && allowUpdate && !!key;
  const now=Date.now();
  let next=automatic ? advanceAffinity(value,text,now) : value;
  return {
    automatic,
    classify(signal?:string){if(automatic && signal) next=advanceAffinity(value,text,now,signal);},
    get style() {
      const back=automatic && bondNow(value,now).gap>=3*DAY;
      return affinityStyle(next,now)+(back?"\nBaru bertemu kembali. Boleh menyapa singkat tanpa menuntut alasan absen.\n":"");
    },
    commit() {
      if (!automatic || next===value) return;
      // Perubahan slider, reset, dan pindah karakter saat streaming harus menang.
      const current = currentAffinity();
      if (current.key === key && current.raw === raw && saveAffinity(key,next) && next.milestones &&
        (next.history?.milestone??0)>(value.history?.milestone??0))
        window.dispatchEvent?.(new CustomEvent("affinity:milestone",{detail:next.history!.milestone}));
    },
  };
}
