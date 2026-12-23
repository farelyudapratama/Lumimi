/**
 * companion-concurrency.test.ts — Fase 3 rework arsitektur (§6, §32–34
 * ARSITEKTUR-TARGET): MERGE saat thinking, stale/generation protection,
 * epoch model-load, precedence proactive vs input user.
 *
 * Harness: AgentBrain diinstansiasi langsung (pola llm-roles.test.ts);
 * window/document/fetch di-mock per-harness dan DIPULIHKAN di afterAll
 * (bun test berbagi satu proses). fetch mock = deferred yang dikendalikan
 * test; balasan memakai directive ([EMOTION:…]) supaya Pass-2 director
 * tidak menambah fetch baru.
 */
import { describe, test, expect, afterAll } from "bun:test";
import { AgentBrain } from "../src/client/agent/brain";
import { options } from "../src/client/transport/daily";
import { currentAffinity, saveAffinity } from "../src/client/agent/affinity";

/** Mock Response SSE untuk /api/chat-stream: satu delta lalu done. */
function sseResponse(reply: string): any {
  const enc = new TextEncoder();
  const frames = [
    `data: ${JSON.stringify({ type: "delta", text: reply })}\n\n`,
    `data: ${JSON.stringify({ type: "done", ok: true, reply })}\n\n`,
  ];
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const f of frames) c.enqueue(enc.encode(f));
      c.close();
    },
  });
  return { ok: true, status: 200, body, json: async () => ({ reply }) };
}

type Deferred = {
  promise: Promise<any>;
  resolve: (v: any) => void;
  reject: (e: any) => void;
};
const defer = (): Deferred => {
  let resolve!: (v: any) => void;
  let reject!: (e: any) => void;
  const promise = new Promise<any>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const g = globalThis as any;
const ORIG = { window: g.window, document: g.document, fetch: g.fetch };
afterAll(() => {
  g.window = ORIG.window;
  g.document = ORIG.document;
  g.fetch = ORIG.fetch;
});

const PROFILE = {
  emotions: ["senang", "normal"],
  nativeExpressions: [],
  accessories: [],
  properties: [],
  gestures: ["nod"],
  motionCatalog: [],
  userNote: "",
  sheet: null,
  roleIds: {},
  paramRange: {},
} as any;

function makeHarness(
  opts: {
    rejectOnAbort?: boolean;
    /** Respons /api/mode untuk gate proactive (§17–18). */
    mode?: { active: string; assistant?: { busy?: boolean } };
    /** /api/mode melempar → uji fail-open. */
    modeFails?: boolean;
    worker?: { busy?: boolean; pendingApprovals?: unknown[] };
    workerFails?: boolean;
    workerDelay?: number;
    /** Jeda sebelum /api/mode dijawab → uji think menggulingkan gate. */
    modeDelay?: number;
    /** Keadaan toggle #toggle-brain (default: nyala). */
    brainOn?: boolean;
  } = {},
) {
  const calls: Array<{ url: string; init?: any; d: Deferred }> = [];
  const speakLog: Array<{ text: string; onDone?: () => void; opts?: any }> = [];
  const chatLog: Array<{ role: string; text: string }> = [];
  const capsDeferreds: Deferred[] = [];
  let locks = 0;
  let unlocks = 0;

  g.window = {
    __live2dAgent: {
      isReady: () => true,
      speak: (text: string, onDone?: () => void, opts?: any) =>
        speakLog.push({ text, onDone, opts }),
      lockAI: () => {
        locks++;
      },
      unlockAI: () => {
        unlocks++;
      },
      setGazeIntent: () => {},
      setAIPose: () => {},
      setExpression: () => {},
      playMotion: () => false,
      playGesture: () => false,
      setAccessory: () => {},
      getCapabilityProfile: () => {
        const d = defer();
        capsDeferreds.push(d);
        return d.promise;
      },
    },
    __addChat: (role: string, text: string) => chatLog.push({ role, text }),
    __appEvents: { idleSpeak: true, quietMs: 0 },
  };
  g.document = {
    // Gate proactive membaca toggle Mode Otak dari DOM — elemen yang sama
    // dengan submitUtterance di app.js.
    getElementById: (id: string) =>
      id === "toggle-brain" ? { checked: opts.brainOn ?? true } : null,
  };
  g.fetch = async (url: string, init?: any) => {
    // Endpoint companion memory/intent (fitur 2026-10-04): dijawab netral —
    // tanpa memori, intent chat — supaya alur think() identik dengan dulu.
    if (url.includes("/api/companion/memory/extract"))
      return { ok: true, json: async () => ({ entries: [], added: 0 }) };
    if (url.includes("/api/companion/memory"))
      return { ok: true, json: async () => ({ entries: [] }) };
    if (url.includes("/api/companion/intent"))
      return { ok: true, json: async () => ({ isTask: false, task: "" }) };
    if (url.includes("/api/assistant/status")) {
      if (opts.workerFails) throw new Error("status offline");
      if (opts.workerDelay) await new Promise((r) => setTimeout(r, opts.workerDelay));
      return { ok: true, json: async () => ({ running: true, ...opts.worker }) };
    }
    if (url.includes("/api/mode")) {
      if (opts.modeFails) throw new Error("server restart");
      if (opts.modeDelay) await new Promise((r) => setTimeout(r, opts.modeDelay));
      const mode =
        opts.mode ?? { active: "stage", assistant: { busy: false } };
      return { ok: true, json: async () => mode };
    }
    // Pass-2 director (selalu dipakai untuk reply 1-segmen) dijawab otomatis
    // supaya tiap balasan chat = tepat satu fetch /api/chat yang dikendalikan
    // test.
    if (url.includes("/api/animate-text")) {
      return {
        ok: true,
        json: async () => ({ emotion: "normal", gesture: null, motion: null }),
      };
    }
    const d = defer();
    calls.push({ url, init, d });
    if (opts.rejectOnAbort && init?.signal) {
      init.signal.addEventListener("abort", () =>
        d.reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      );
    }
    return d.promise;
  };

  const brain = new AgentBrain();
  (brain as any).capProfile = PROFILE; // skip loadProfile di jalur think

  return {
    brain,
    calls,
    speakLog,
    chatLog,
    capsDeferreds,
    get locks() {
      return locks;
    },
    get unlocks() {
      return unlocks;
    },
    chatCalls: () => calls.filter((c) => c.url.includes("/api/chat")),
    resolveChat: (i: number, reply: string) =>
      calls[i].d.resolve(sseResponse(reply)),
    tick: (ms = 0) => new Promise((r) => setTimeout(r, ms)),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

describe("Reaksi paket karakter", () => {
  test("menunggu jawaban hanya setelah pertanyaan selesai, bukan saat dipotong", async () => {
    const h = makeHarness();
    const log: string[] = [];
    g.window.__live2dAgent.playPackReaction = (kind: string) => log.push(kind);
    const ask = () => (h.brain as any).playSegments(
      [{ text: "Kamu bagaimana?", actions: {} }], "companion", { chatFull: true },
    );
    ask();
    expect(log).toEqual([]);
    h.speakLog[0].onDone?.();
    await h.tick(210);
    expect(log).toEqual(["question"]);
    ask();
    h.speakLog[1].opts.onPreempted();
    h.speakLog[1].onDone?.();
    await h.tick(210);
    expect(log).toEqual(["question"]);
  });

  test("idle visual mengikuti gate mode, otak dan worker", async () => {
    expect(await makeHarness({ mode: { active: "vtuber" } }).brain.allowIdleReaction()).toBe(false);
    expect(await makeHarness({ brainOn: false }).brain.allowIdleReaction()).toBe(false);
    expect(await makeHarness({ worker: { busy: true } }).brain.allowIdleReaction()).toBe(false);
    expect(await makeHarness().brain.allowIdleReaction()).toBe(true);
  });
});

/** Selesaikan seluruh chain segmen: panggil onDone tiap segmen sampai
 *  tidak ada segmen baru (jeda antar segmen 180ms). */
async function drainChain(h: ReturnType<typeof makeHarness>) {
  let i = 0;
  for (;;) {
    h.speakLog[i]?.onDone?.();
    const before = h.speakLog.length;
    await h.tick(200);
    if (h.speakLog.length === before || i++ > 10) break;
  }
}

describe("Satu sesi Chat dan Pet", () => {
  test("afinitas: hanya balasan sukses yang aktif mengubah skor karakter", async () => {
    const h = makeHarness();
    const data = new Map<string, string>();
    let model = "a";
    g.window.__live2dAgent.modelKey = () => model;
    g.window.localStorage = {
      getItem: (key: string) => data.get(key),
      setItem: (key: string, value: string) => data.set(key, value),
    };
    const a = currentAffinity();
    const config = { enabled: true, automatic: true, bold: true, score: 76 };
    saveAffinity(a.key, config);
    const pending = h.brain.think("aku sayang kamu");
    await settle();
    expect(JSON.parse(h.calls[0].init.body).system).toContain("menggoda dengan berani");
    expect(currentAffinity().value.score).toBe(76);
    const pet = h.brain.think("thanks", false, "pet", "pet-affinity");
    await settle();
    h.resolveChat(0, "Jawaban lama");
    h.resolveChat(1, "Sama-sama.");
    await Promise.all([pending, pet]);
    expect(currentAffinity().value.score).toBe(79);
    const next = h.brain.think("I love you", false, "pet", "pet-affinity-2");
    await settle();
    model = "b";
    h.resolveChat(2, "Hai");
    await next;
    expect(currentAffinity().value.enabled).toBe(false);
    model = "a";
    expect(currentAffinity().value.score).toBe(79);
    const manual = h.brain.think("I hate you", false, "pet", "pet-affinity-3");
    await settle();
    saveAffinity(a.key, { ...config, score: 50 });
    h.resolveChat(3, "Oke");
    await manual;
    expect(currentAffinity().value.score).toBe(50);
    h.brain.clearSession();
  });

  test("Pet menerima konteks Chat satu kali dan tidak memakai suara panggung", async () => {
    const h = makeHarness();
    g.window.__live2dAgent.isReady = () => false;
    const first = h.brain.think("Pilihannya kopi atau teh");
    await settle();
    h.resolveChat(0,"Kamu pilih yang mana?");
    await first;
    g.window.__live2dAgent.isReady = () => true;
    const second = h.brain.think("Yang kedua",false,"pet","pet-1");
    await settle();
    expect(JSON.parse(h.calls[1].init.body).messages.map((m:any)=>m.content)).toEqual([
      "Pilihannya kopi atau teh", "Kamu pilih yang mana?", "Yang kedua"
    ]);
    h.resolveChat(1,"Teh.");
    await second;
    expect(h.brain.history.at(-1)?.content).toBe("Teh.");
    expect(h.speakLog).toHaveLength(0);
    h.brain.clearSession();
  });

  test("clear saat Pet menunggu menjaga referensi dan menolak jawaban lama",async()=>{
    const h=makeHarness();
    const history=h.brain.history;
    const pending=h.brain.think("halo",false,"pet","pet-2");
    await settle();
    h.brain.clearSession();
    h.resolveChat(0,"Jawaban lama");
    await pending;
    expect(h.brain.history).toBe(history);
    expect(history).toHaveLength(0);
    expect(h.brain.isBusy()).toBe(false);
    expect(h.speakLog).toHaveLength(0);
  });
});

describe("Chat saat model atau API belum siap", () => {
  test("chat teks tanpa model dan retry tanpa duplikasi pesan", async () => {
    const h = makeHarness();
    g.window.__live2dAgent.isReady = () => false;
    (h.brain as any).capProfile = null;
    let message = "";
    let retry: (() => void) | undefined;
    g.window.__chatRecovery = (text = "", callback?: () => void) => {
      message = text;
      retry = callback;
    };
    const first = h.brain.think("halo");
    await settle();
    expect(h.capsDeferreds).toHaveLength(0);
    h.calls[0].d.resolve(new Response('data: {"type":"done","ok":false,"status":429,"error":"limit"}\n\n'));
    await first;
    expect(message).toContain("429");
    expect(h.speakLog).toHaveLength(0);
    retry!();
    await settle();
    expect(message).toBe("");
    const prompts = h.chatCalls().map(call => JSON.parse(call.init.body).messages);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toEqual(prompts[0]);
    h.calls[1].d.resolve(new Response('data: {"type":"done","ok":true,"reply":"hai"}\n\n'));
    await settle();
    expect(h.chatLog).toEqual([{ role: "agent", text: "hai" }]);
    expect(h.speakLog).toHaveLength(0);
    expect(h.brain.isBusy()).toBe(false);
  });
});

describe("§6 MERGE — pesan baru saat masih mikir", () => {
  test("request lama di-abort, dua teks masuk satu fetch, satu balasan", async () => {
    const h = makeHarness();
    const b = h.brain as any;
    const p1 = h.brain.think("Pesan A");
    await settle();
    expect(h.chatCalls().length).toBe(1);

    b.think("Pesan B"); // pesan baru SAAT masih mikir
    await settle();
    expect(h.chatCalls().length).toBe(2); // bukan 3 — tidak ada fetch ganda
    expect(h.calls[0].init.signal.aborted).toBe(true); // fetch lama dibatalkan

    const body = JSON.parse(h.calls[1].init.body);
    expect(body.messages.map((m: any) => m.content)).toEqual([
      "Pesan A",
      "Pesan B",
    ]); // A+B berurutan di satu request (merge stateless)

    // Balasan telat dari fetch lama (nekat balik setelah abort) → dibuang.
    h.resolveChat(0, "[EMOTION:senang] Balasan STALE yang telat.");
    await settle();
    expect(h.speakLog.some((s) => s.text.includes("STALE"))).toBe(false);
    expect(h.chatLog.some((c) => c.text.includes("STALE"))).toBe(false);

    // Balasan fetch baru → satu-satunya yang diputar.
    h.resolveChat(1, "[EMOTION:senang] Balasan GABUNGAN untuk keduanya.");
    await settle();
    expect(h.speakLog.filter((s) => s.text.includes("GABUNGAN")).length).toBe(1);
    for (const s of h.speakLog) s.onDone?.(); // selesaikan chain
    await h.tick(200); // jeda antar segmen 180ms
    expect(b.busy).toBe(false); // hanya generasi terbaru yang me-reset
    expect(b._reactiveState().gen).toBe(2);
    // Tidak ada pesan error fallback — merge bukan error.
    expect(h.chatLog.some((c) => c.text.includes("Maaf, aku"))).toBe(false);
    await p1;
  });

  test("race double-entry mati: busy diset sinkron sebelum await", async () => {
    const h = makeHarness();
    const b = h.brain as any;
    b.think("Pertama");
    b.think("Kedua"); // satu tick, tanpa jeda — dulu bisa lolos bareng
    await settle();
    // Retrieve memori menambah satu await sebelum fetch chat: think pertama
    // kini gugur di gen-guard SEBELUM fetch chat dimulai (tidak ada request
    // sia-sia yang di-abort) — tetap SATU fetch menjawab KEDUA teks.
    expect(h.chatCalls().length).toBe(1);
    expect((b.busy = b.busy)).toBe(true); // masih thinking
    h.resolveChat(0, "[EMOTION:senang] jawaban final.");
    await settle();
    const body = JSON.parse(h.chatCalls()[0].init.body);
    expect(body.messages.some((m: any) => m.content === "Pertama")).toBe(true);
    expect(body.messages.some((m: any) => m.content === "Kedua")).toBe(true);
    expect(h.speakLog.some((s) => s.text.includes("harus dibuang"))).toBe(false);
    expect(h.speakLog.some((s) => s.text.includes("jawaban final"))).toBe(true);
  });
});

describe("§18 precedence — proactive tunduk pada input user", () => {
  test("reactEvent saat think busy → skip; think menggulingkan reactEvent", async () => {
    const h = makeHarness();
    const b = h.brain as any;
    b.think("Pertanyaan user");
    await settle();
    expect(h.chatCalls().length).toBe(1);

    // Event proactive datang saat user thinking → tidak boleh ada fetch baru.
    b.reactEvent("idle");
    await settle();
    expect(h.chatCalls().length).toBe(1);

    // Sebaliknya: reactEvent jalan duluan → think user menggulingkannya.
    const h2 = makeHarness();
    const b2 = h2.brain as any;
    b2.reactEvent("idle");
    await settle();
    expect(h2.chatCalls().length).toBe(1);
    b2.think("Halo, tanya sesuatu");
    await settle();
    expect(h2.chatCalls().length).toBe(2);
    expect(h2.calls[0].init.signal.aborted).toBe(true);
    h2.resolveChat(0, "[EMOTION:senang] balasan event yang telat.");
    h2.resolveChat(1, "[EMOTION:senang] balasan untuk user.");
    await settle();
    expect(h2.speakLog.some((s) => s.text.includes("balasan event"))).toBe(false);
    expect(h2.speakLog.some((s) => s.text.includes("balasan untuk user"))).toBe(true);
    expect(h2.chatLog.some((c) => c.text.includes("Maaf, aku"))).toBe(false);
  });
});

describe("§32 stop — request menggantung tidak membekukan brain", () => {
  test("tidak ada timer total: request menggantung tetap menunggu sampai di-stop", async () => {
    const h = makeHarness({ rejectOnAbort: true });
    const b = h.brain as any;
    b.think("Pertanyaan yang menjemput");
    await h.tick(60);
    expect(b.busy).toBe(true);
    expect(h.calls[0].init.signal.aborted).toBe(false);
  });

  test("stop() membatalkan giliran → busy lepas, tidak ada pesan error palsu", async () => {
    const h = makeHarness({ rejectOnAbort: true });
    const b = h.brain as any;
    b.think("Pertanyaan yang menjemput");
    await h.tick(10);
    b.stop();
    await h.tick(20);
    expect(h.calls[0].init.signal.aborted).toBe(true);
    expect(b.busy).toBe(false);
    expect(h.chatLog.some((c) => c.text.includes("Maaf, aku"))).toBe(false);
  });
});

describe("§34 epoch — profil model lama tidak menimpa model baru", () => {
  test("loadProfile selesai setelah invalidate → hasil dibuang", async () => {
    const h = makeHarness();
    const b = h.brain as any;
    b.capProfile = null; // paksa jalur loadProfile
    const p = b.loadProfile();
    await settle();
    expect(h.capsDeferreds.length).toBe(1);
    b.invalidateCapabilityProfile(); // model berganti di tengah menunggu
    h.capsDeferreds[0].resolve(PROFILE); // profil model LAMA telat datang
    await p;
    expect(b.capProfile).toBe(null); // tidak menimpa — epoch sudah berganti

    // Load berikutnya (model baru) minta profil segar.
    const p2 = b.loadProfile();
    await settle();
    expect(h.capsDeferreds.length).toBe(2);
    h.capsDeferreds[1].resolve(PROFILE);
    await p2;
    expect(b.capProfile).toEqual(PROFILE);
  });
});

describe("§17–18 policy gate proactive", () => {
  test("jeda sapaan saat menunggu balasan mencegah ucapan terlambat", async () => {
    const h = makeHarness();
    const before = options.silentUntil;
    try {
      const pending = h.brain.reactEvent("idle");
      await settle();
      expect(h.chatCalls()).toHaveLength(1);
      options.silentUntil = Date.now() + 60000;
      h.resolveChat(0, "Masih di sana?");
      await pending;
      expect(h.speakLog).toHaveLength(0);
      expect(h.brain.isBusy()).toBe(false);
    } finally {
      options.silentUntil = before;
    }
  });
  test("balasan proaktif streaming (SSE) → diputar sebagai speech proactive", async () => {
    const h = makeHarness();
    const p = h.brain.reactEvent("idle");
    await h.tick(10);
    h.resolveChat(0, "Hai, masih di sana?");
    await p;
    await settle();
    expect(h.chatCalls().length).toBe(1);
    expect(h.speakLog.some((s) => s.text.includes("Hai, masih di sana?"))).toBe(true);
    expect((h.brain as any).busy).toBe(false);
  });

  test("mode aktif vtuber → event idle ditekan, tanpa LLM/speech, busy lepas", async () => {
    const h = makeHarness({ mode: { active: "vtuber", assistant: { busy: false } } });
    await h.brain.reactEvent("idle");
    await settle();
    expect(h.chatCalls().length).toBe(0);
    expect(h.speakLog.length).toBe(0);
    expect((h.brain as any).busy).toBe(false);
  });

  for (const worker of [{ busy: true }, { busy: false, pendingApprovals: [{ id: "a" }] }]) {
    test("status Worker menahan proaktif meski placeholder mode kosong " + JSON.stringify(worker), async () => {
      const h = makeHarness({ worker });
      await h.brain.reactEvent("idle");
      expect(h.calls).toHaveLength(0);
      expect(h.speakLog).toHaveLength(0);
      expect(h.brain.isBusy()).toBe(false);
    });
  }

  test("status gagal → fail-open, input user tetap menang saat status lambat", async () => {
    const failed = makeHarness({ workerFails: true });
    const first = failed.brain.reactEvent("idle");
    await settle();
    expect(failed.chatCalls()).toHaveLength(1);
    failed.resolveChat(0, "hai");
    await first;
    const h = makeHarness({ workerDelay: 50 });
    const idle = h.brain.reactEvent("idle");
    await settle();
    const input = h.brain.think("Halo");
    await settle();
    expect(h.chatCalls()).toHaveLength(1);
    h.resolveChat(0, "halo");
    await Promise.all([idle, input]);
    expect(h.chatCalls()).toHaveLength(1);
  });

  test("Mode Otak mati → ditekan walau mode stage & worker idle (§18 Brain OFF)", async () => {
    const h = makeHarness({ brainOn: false });
    await h.brain.reactEvent("idle");
    await settle();
    expect(h.chatCalls().length).toBe(0);
    expect((h.brain as any).busy).toBe(false);
  });

  test("semua lolos → event jalan; bicara bersambung kelas companion_proactive (tier 1)", async () => {
    const h = makeHarness(); // stage + worker idle + brain nyala
    const p = h.brain.reactEvent("idle");
    await settle();
    expect(h.chatCalls().length).toBe(1);
    h.resolveChat(0, "[EMOTION:senang] Hai, lama tidak bicara!");
    await settle();
    expect(h.speakLog.length).toBe(1);
    expect(h.speakLog[0].opts?.cls).toBe("companion_proactive");
    await drainChain(h);
    expect((h.brain as any).busy).toBe(false);
    await p;
  });

  test("/api/mode tak terbaca → fail-open (event tetap boleh jalan)", async () => {
    const h = makeHarness({ modeFails: true });
    const p = h.brain.reactEvent("idle");
    await settle();
    expect(h.chatCalls().length).toBe(1);
    h.resolveChat(0, "[EMOTION:normal] Tetap jalan.");
    await settle();
    expect(h.speakLog.length).toBe(1);
    await drainChain(h);
    await p;
  });

  test("think datang saat gate masih menunggu → think menang, event senyap", async () => {
    const h = makeHarness({ modeDelay: 150 });
    const b = h.brain as any;
    b.reactEvent("idle"); // gate menunggu /api/mode 150ms
    await settle();
    expect(h.chatCalls().length).toBe(0); // belum sampai LLM
    b.think("Pesan user penting"); // datang di tengah gate → gen naik
    await settle();
    expect(h.chatCalls().length).toBe(1); // hanya fetch think
    expect(JSON.parse(h.calls[0].init.body).messages.at(-1).content).toBe(
      "Pesan user penting",
    );
    h.resolveChat(0, "[EMOTION:senang] Balasan untuk user.");
    await settle();
    expect(h.speakLog.some((s) => s.text.includes("Balasan untuk user"))).toBe(true);
    expect(h.speakLog.every((s) => s.opts?.cls !== "companion_proactive")).toBe(true);
    await drainChain(h);
    expect(b.busy).toBe(false);
    expect(b._reactiveState().gen).toBe(2);
  });
});

describe("selesai alami — kontrak chain tidak regresi (Fase 2)", () => {
  test("satu think penuh: reply diputar, lockAI/unlockAI seimbang", async () => {
    const h = makeHarness();
    const b = h.brain as any;
    const p = h.brain.think("Hai apa kabar?");
    await settle();
    expect(h.chatCalls().length).toBe(1);
    h.resolveChat(0, "[EMOTION:senang] Hai juga! Kabar baik nih.");
    await settle();
    expect(h.locks).toBe(1);
    expect(h.speakLog.length).toBe(1);
    expect(h.speakLog[0].opts?.cls).toBe("companion");
    // Balasan dua kalimat dipecah per segmen — drain semuanya sampai akhir
    // chain (unlockAI sekali-saja, kontrak Fase 2).
    await drainChain(h);
    expect(h.unlocks).toBe(1); // unlock SEKALI di akhir chain
    expect(b.busy).toBe(false);
    expect(b._reactiveState().gen).toBe(1);
    await p;
  });
});
