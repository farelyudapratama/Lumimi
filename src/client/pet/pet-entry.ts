/**
 * pet-entry — pin Desktop Pet: model + indra + punch-through + sentuhan.
 *
 * Halaman static/pet.html tinggal markup; SEMUA logika di sini (bundle
 * static/js/pet.js, entry ke-5 src/build.ts). Modul murni (senses/hit/punch/
 * touch/swing/react) diuji bun test; file ini penebar kabel DOM/IPC-nya.
 *
 * Dua sumber sampel kursor:
 * - Embedded (shell Lumimi): event push `pet://cursor` dari thread native
 *   (pet_native.rs, GetAsyncKeyState = keadaan tombol GLOBAL — bebas
 *   feedback loop saat jendela digeser). SATU-SATUNYA sumber touch/punch
 *   di shell; DOM tak dipakai untuk itu (klik-tembus ON memang tak
 *   menyampai event DOM, dan drag jendela mengubah client koordinat).
 * - Dev browser (tanpa shell): DOM pointer events → detektor tetap hidup
 *   (reaksi boop/pat jalan), tanpa pindah-jendela (butuh koordinat fisik).
 *
 * Gaze + sway + swing = rAF lokal, TANPA IPC per-frame (aturan arsitektur).
 */
import { ambientStyle, connectPeer, greetingBlock, maySuggest, micActive, postPeer, voiceStyle } from "../agent/daily-session";
import { listenOptions, options } from "../transport/daily";
import { handleAgenda, watchAgenda, delivery, changeAgenda, complete, type Entry } from "../shell/agenda";
import { agendaCommand, petWorker } from "../transport/daily";
import { followWriteGuard } from "../shell/write-monitor";
import { capabilityRequest } from "../agent/capabilities";
import { transport, initLoopback } from "../transport";
import { createSenses } from "./senses";
import { expandAABB, nativeToClient, type AABB } from "./hit";
import { createPunchController } from "./punch";
import { createTouchDetector, type TouchEvent } from "./touch";
import { initialSwingState, swingStep } from "./swing";
import { REACTION_VERBS, pickLine, resolveExpressionForVerb, resolveMotionForVerb } from "./react";
import {
  IDLE_ACTIONS,
  IDLE_EMOTIONS,
  createDozeGovernor,
  idleFrameLimit,
  localDecision,
  requestDecision,
  type DecideRequest,
} from "./brain";
import { createBudget, fetchProactiveLine, PET_SYSTEM_PROMPT } from "./proactive";
import { buildRoleWriter, type RoleWriter } from "./roles";
import { AudioLipSync } from "../speech/lip-sync";
import {
  chatReply,
  directorSegments,
  ttsBlob,
  type ChatTurn,
  type DirectorCapabilities,
} from "./chat";
import { mountMicrophone } from "../speech/microphone";
import { enabled, topics, styleHint, refine, screenplay } from "../agent/conversation";
import { greetingAdvice } from "../agent/decisions";
import { bondEmotion, currentAffinity, affinityStyle } from "../agent/affinity";

/** Sistem prompt percakapan pet (lebih longgar dari komentar proaktif). */
const PET_CHAT_SYSTEM =
  "Kamu adalah pet desktop kecil yang tinggal di layar pemakai — hangat, " +
  "playful, dan ringkas. Balas 1–2 kalimat pendek tanpa format. " +
  "Jika user meminta tugas berat (coding, riset panjang), sarankan lembut " +
  "untuk memakai mode Assistant di app utama.";

const w = window as any;
const t = (k: string, v?: Record<string, unknown>) =>
  w.__i18n ? w.__i18n.t(k, v) : k;

// ── Kontrak halaman (pet.html hanya markup) ─────────────────────────────
// Flag diminta SEBELUM modul view dieksekusi: script klasik ini jalan lebih
// dulu daripada module live2d-view.mjs (module = deferred).
w.__live2dRendererRequested = true;
w.__live2dStageSize = () => ({ w: window.innerWidth, h: window.innerHeight });
if (!w.__live2dViewWait) {
  w.__live2dViewWait = new Promise((res: (v: unknown) => void) => {
    w.__live2dViewReadyResolve = res;
  });
}

const el = (id: string) => document.getElementById(id);
const bubbleEl = el("bubble") as HTMLElement | null;
const bubbleText = el("bubble-text") as HTMLElement | null;

let bubbleTimer = 0;
function bubble(text: string, ms = 3500, reason = ""): void {
  if (!bubbleEl || !bubbleText) return;
  bubbleEl.querySelector(".reminder-actions")?.remove();
  el("bubble-reason")!.textContent = reason;
  bubbleText.textContent = text;
  bubbleEl.style.display = "block";
  window.clearTimeout(bubbleTimer);
  bubbleTimer = window.setTimeout(() => {
    if (bubbleEl) bubbleEl.style.display = "none";
  }, ms);
}

const state = {
  model: null as any,
  clickThrough: false,
  clickThroughSupported: false,
  /** Rotasi sway idle (rad) — swing menumpuk di atasnya. */
  swayT: 0,
  swing: initialSwingState(),
  /** Akselerasi pivot (px/s²) — dari pergeseran kursor fisik saat digrab. */
  winAx: 0,
  lastPhysX: 0,
  lastPhysT: 0,
  lastPhysVx: null as number | null,
  lastReaction: "",
  lastMotion: "",
  lastExpression: "",
  /** Posisi fisik kursor saat grab mulai (acuan pindah jendela). */
  dragPhys: null as { x: number; y: number } | null,
  /** Native stream hidup? (fallback DOM bila tidak). */
  nativeSeen: -Infinity,
  nativeHeartbeat: false,
  // ── fase 2: otak ──
  /** Timestamp sampel sentuh terakhir (grab/boop/pat/klik tombol). */
  lastTouchT: 0,
  doze: "awake" as "awake" | "doze",
  roleWriter: null as RoleWriter | null,
  brainIter: 0,
  nextDecideAt: 0,
  lateNightShown: "",
  // ── fase 3: suara ──
  speaking: false,
  history: [] as ChatTurn[],
  /** Audio aktif + lip-sync (untuk provider mulut framework). */
  ttsAudio: null as HTMLAudioElement | null,
  lip: null as AudioLipSync | null,
};

// ── Indra ────────────────────────────────────────────────────────────────
const senses = createSenses();
const touch = createTouchDetector();

// ── Tauri window API jendela pet (null di dev browser) ──────────────────
function petWin(): any | null {
  try {
    const ta = w.__TAURI__;
    return ta?.window?.getCurrentWindow?.() ?? null;
  } catch {
    return null;
  }
}

// Origin jendela (fisik) + scaleFactor, cache 120 ms — dibaca ulang segera
// setelah jendela dipindah (drag) supaya konversi kursor tak basi.
let winCache: { o: { x: number; y: number }; s: number; at: number } | null = null;
async function winOrigin(force = false): Promise<{ o: { x: number; y: number }; s: number } | null> {
  const win = petWin();
  if (!win) return null;
  const now = performance.now();
  if (!force && winCache && now - winCache.at < 120) return winCache;
  try {
    const [pos, s] = await Promise.all([win.outerPosition(), win.scaleFactor()]);
    const scale = typeof s === "number" && s > 0 ? s : 1;
    winCache = { o: { x: pos.x, y: pos.y }, s: scale, at: now };
    return winCache;
  } catch {
    return null;
  }
}

// ── Punch-through ────────────────────────────────────────────────────────
let ignoreSeq = 0;
let ignoreNow = false;
async function setIgnoreCursor(on: boolean): Promise<void> {
  const seq = ++ignoreSeq;
  const win = petWin();
  if (!win) return;
  try {
    // Sensor native mungkin hilang di sela polling. Tolak ON jika status
    // capability atau heartbeat Linux telah kadaluarsa.
    if (on && (!state.clickThroughSupported || !Number.isFinite(state.nativeSeen) ||
        (state.nativeHeartbeat && performance.now() - state.nativeSeen > 1500))) {
      state.clickThrough = false;
      punch.openInput();
      void transport.postJson("/api/pet/clickthrough", {on: false}).catch(() => {});
      return;
    }
    await win.setIgnoreCursorEvents(on);
    if (seq === ignoreSeq) ignoreNow = on;
  } catch {
    if (on) {
      state.clickThrough = false;
      state.clickThroughSupported = false;
      void transport.postJson("/api/pet/clickthrough", {on: false}).catch(() => {});
      try { await win.setIgnoreCursorEvents(false); } catch {}
    }
  }
}
const punch = createPunchController({
  setIgnore: (on) => void setIgnoreCursor(on),
  getBounds: () => modelBounds(),
  getClickThrough: () => state.clickThrough,
  enterPad: 4,
  exitPad: 24,
});

function modelBounds(): AABB | null {
  const m = state.model;
  if (!m) return null;
  try {
    return m.getBounds() as AABB;
  } catch {
    return null;
  }
}

/** bounds + pad untuk hit sentuhan (grab lebih longgar dari punch). */
function insideModel(x: number, y: number): boolean {
  const b = modelBounds();
  if (!b) return false;
  const e = expandAABB(b, 8);
  return x >= e.x && x <= e.x + e.width && y >= e.y && y <= e.y + e.height;
}

// ── Reaksi ───────────────────────────────────────────────────────────────
let petPath="";
function reactTo(verb: string): void {
  const m = state.model;
  if (!m) return;
  const mood=bondEmotion(currentAffinity(petPath).value);
  const verbs = mood==="sedih" && ["boop","pat","greet"].includes(verb) ? ["shy","touch"] :
    mood==="senang" && verb==="boop" ? ["happy","surprised","touch"] : REACTION_VERBS[verb] ?? [verb];
  // Variasikan hanya pilihan yang benar-benar tersedia untuk reaksi ini.
  const groups = verbs.map(v => resolveMotionForVerb(m.internalModel?.motionManager?.definitions, v));
  const group = groups.find(g => g && g !== state.lastMotion) ?? groups.find(Boolean);
  if (group) {
    state.lastMotion = group;
    m.motion(group, -1, 2);
  }
  const expressions = verbs.map(v => resolveExpressionForVerb(m.expressions, v));
  const expr = expressions.find(e => e && e !== state.lastExpression) ?? expressions.find(Boolean);
  if (expr) {
    state.lastExpression = expr;
    void m.expression(expr);
  }
  const key = mood==="sedih" && ["boop","pat"].includes(verb) ? "affinity.space" :
    mood==="senang" && verb==="pat" ? "affinity.pat" : `pet.touch.${verb}`;
  const line = pickLine([t(key)], state.lastReaction);
  if (line && line !== key) {
    state.lastReaction = line;
    bubble(line);
  }
}

// ── Umpan swing + pindah jendela saat digrab ────────────────────────────
function feedSwing(physX: number, nowMs: number): void {
  if (state.lastPhysT) {
    const dt = Math.max(1, nowMs - state.lastPhysT) / 1000;
    const vx = (physX - state.lastPhysX) / dt; // px/s
    if (state.lastPhysVx !== null) {
      const ax = (vx - state.lastPhysVx) / dt; // px/s²
      state.winAx += (ax - state.winAx) * 0.5; // EMA — kursor native berisik
    }
    state.lastPhysVx = vx;
  }
  state.lastPhysX = physX;
  state.lastPhysT = nowMs;
}

/** Pindahkan jendela pet mengikuti kursor (delta fisik layar). */
async function moveWindowByCursor(phys: { x: number; y: number }): Promise<void> {
  const win = petWin();
  if (!win || !state.dragPhys) return;
  const ndx = phys.x - state.dragPhys.x;
  const ndy = phys.y - state.dragPhys.y;
  if (!ndx && !ndy) return;
  try {
    const o = await winOrigin(true);
    if (!o) return;
    const P = w.__TAURI__?.window?.PhysicalPosition;
    const pos = P ? new P(o.o.x + ndx, o.o.y + ndy) : { x: o.o.x + ndx, y: o.o.y + ndy };
    await win.setPosition(pos);
  } catch {}
}

// ── Event sentuh → reaksi / drag jendela ────────────────────────────────
function handleTouchEvents(events: TouchEvent[], phys: { x: number; y: number } | null): void {
  for (const ev of events) {
    state.lastTouchT = performance.now();
    switch (ev.kind) {
      case "grab":
        state.dragPhys = phys;
        state.winAx = 0;
        state.lastPhysT = 0;
        state.lastPhysVx = null;
        reactTo("grab");
        break;
      case "drag":
        if (phys) {
          feedSwing(phys.x, performance.now());
          void moveWindowByCursor(phys);
        }
        break;
      case "boop":
        reactTo("boop");
        break;
      case "pat":
        reactTo("pat");
        break;
      case "release":
        state.dragPhys = null;
        if (ev.grabbed) reactTo("wave"); // lepas — sapa kecil, ayun dari fisika
        break;
    }
  }
}

// ── Jalur sampel utama ───────────────────────────────────────────────────
function onSample(x: number, y: number, down: boolean, tNow: number, phys: { x: number; y: number } | null): void {
  senses.feed({ x, y, down, t: tNow });
  const controls = document.elementFromPoint(x, y)?.closest("#pet-ui, #mic-panel, #pet-worker, .reminder-actions");
  if (controls) punch.openInput();
  else punch.feed(x, y);
  const events = touch.feed(x, y, down && (touch.isGrabbing() || (!controls && insideModel(x, y))), tNow);
  if (events.length) handleTouchEvents(events, phys);
}

async function listenNativeCursor(): Promise<void> {
  const listen = w.__TAURI__?.event?.listen;
  if (typeof listen !== "function") return;
  try {
    await listen("pet://sensor-lost", () => {
      state.clickThrough = false;
      state.clickThroughSupported = false;
      state.nativeSeen = -Infinity;
      punch.openInput();
      void setIgnoreCursor(false);
      paintThrough(false);
    });
    await listen("pet://cursor", (e: { payload: { x: number; y: number; localX?: number; localY?: number; down: boolean; heartbeat?: boolean } }) => {
      void (async () => {
        state.nativeSeen = performance.now();
        state.nativeHeartbeat = e.payload.heartbeat === true;
        const wo = await winOrigin();
        const p = e.payload;
        if (!wo) return;
        const c = nativeToClient(p, wo.o, wo.s);
        onSample(c.x, c.y, !!p.down, performance.now(), { x: p.x, y: p.y });
      })();
    });
  } catch {
    // event tidak tersedia (shell lama) — jalur DOM fallback
  }
}

/** DOM fallback (dev browser ATAU shell tanpa event native): gaze selalu;
 *  touch hanya bila native tidak terlihat dalam 1 dtk terakhir. */
function listenDomPointer(): void {
  window.addEventListener("pointermove", (e) => {
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    w.__live2dView?.setLookTarget?.(nx, -ny);
    if (performance.now() - state.nativeSeen > 1000) {
      onSample(e.clientX, e.clientY, e.buttons % 2 === 1, performance.now(), null);
    }
  });
  window.addEventListener("pointerdown", (e) => {
    if (performance.now() - state.nativeSeen > 1000) {
      onSample(e.clientX, e.clientY, true, performance.now(), null);
    }
  });
  window.addEventListener("pointerup", (e) => {
    if (performance.now() - state.nativeSeen > 1000) {
      onSample(e.clientX, e.clientY, false, performance.now(), null);
    }
  });
}

// ── Loop frame: sway + swing (SEMUA lokal — tak ada IPC per-frame) ───────
function startFrameLoop(): void {
  let last = performance.now();
  const ticker = w.__live2dView?.view?.pixiApp?.ticker;
  const originalLimit = ticker?.maxFPS ?? 0;
  let limit = 0;
  const tick = (): void => {
    const now = performance.now();
    const idle = now - Math.max(senses.lastSampleMs() ?? 0, state.lastTouchT);
    const cap = idleFrameLimit(idle, state.doze === "doze", state.speaking || waiting ||
      touch.isGrabbing() || micActive());
    if (limit !== cap) {
      limit = cap;
      if (ticker) ticker.maxFPS = cap ? Math.min(originalLimit || cap, cap) : originalLimit;
    }
    if (cap && now - last < 1000 / cap - 1) {
      requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const m = state.model;
    if (m) {
      state.swayT += dt;
      // Swing disuapi akselerasi HANYA saat digrab; setelah lepas ayun
      // mereda sendiri oleh redaman (zeta) — tanpa dorongan baru.
      const st = swingStep(state.swing, {
        axPx: touch.isGrabbing() ? state.winAx : 0,
        heightPx: m.height ?? 400,
        dt,
      });
      state.swing = { phi: st.phi, omega: st.omega };
      m.rotation = Math.sin(state.swayT * 0.9) * 0.012 + st.shownAngle;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ── Poll state server (sumber kebenaran klik-tembus) ─────────────────────
function paintThrough(on: boolean): void {
  const b = el("b-through");
  if (!b) return;
  b.classList.toggle("active", on);
  b.textContent = on ? t("petWindow.ctOn") : t("petWindow.ctOff");
}

function startClickThroughPoll(): void {
  const refresh = async () => {
    if (!transport.isEmbedded()) return;
    try {
      const st = await transport.getJson<{ running: boolean; clickThrough: boolean; clickThroughSupported?: boolean }>("/api/pet/state");
      state.clickThroughSupported = st.running && st.clickThroughSupported === true;
      const b = el("b-through");
      if (b) b.hidden = !state.clickThroughSupported;
      const on = state.clickThroughSupported && !!st.clickThrough;
      if (on !== state.clickThrough) {
        state.clickThrough = on;
        applyClickThroughBaseline(on);
      }
      paintThrough(on);
    } catch {
      // Capability tidak diketahui / koneksi terputus: pulihkan input.
      state.clickThroughSupported = false;
      const b = el("b-through");
      if (b) b.hidden = true;
      if (state.clickThrough) {
        state.clickThrough = false;
        applyClickThroughBaseline(false);
      }
    }
  };
  void refresh();
  setInterval(refresh, 1500);
  setInterval(() => {
    if (state.nativeHeartbeat && state.clickThrough && performance.now() - state.nativeSeen > 1500) {
      state.clickThrough = false;
      state.clickThroughSupported = false;
      punch.openInput();
      void setIgnoreCursor(false);
      void transport.postJson("/api/pet/clickthrough", {on: false}).catch(() => {});
      paintThrough(false);
    }
  }, 300);
}

/** Baseline ignore saat klik-tembus berubah: ON → menembus penuh (lubang
 * punch akan membuka sendiri saat kursor di atas model); OFF → normal. */
function applyClickThroughBaseline(on: boolean): void {
  if (on) punch.force(true);
  else punch.openInput();
}

// ── Boot ─────────────────────────────────────────────────────────────────
function absUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return transport.apiUrl(String(path).replace(/^\/+/, ""));
}

async function petModelArg(): Promise<string | null> {
  const q = new URLSearchParams(location.search).get("model");
  if (q) return q;
  if (transport.isEmbedded()) {
    const m = await transport.invoke<string>("pet_model");
    if (m) return m;
  }
  return null;
}

async function boot(): Promise<void> {
  await transport.initLoopback().catch(() => null);
  const status = el("status");
  if (status) status.textContent = t("petWindow.loadingModel");
  let path = await petModelArg();
  if (!path) {
    const selection = "lumimi.pet.model." + transport.httpBase();
    window.addEventListener("storage", e => {
      if (e.key !== selection) return;
      if (e.newValue) location.reload();
      else void closePet();
    });
    try {
      const models = await transport.modelList();
      const selected = localStorage.getItem(selection) || localStorage.getItem("live2d_last_model");
      const name = selected && models.includes(selected) ? selected : models[0];
      if (name) {
        const dp = await transport.getJson<{ path?: string }>(
          "/api/model/path?name=" + encodeURIComponent(name),
        );
        path = dp.path ?? null;
      }
    } catch {}
  }
  if (!path) {
    if (status) status.textContent = t("petWindow.noModel");
    return;
  }
  await w.__live2dViewWait;
  petPath=path;
  state.model = await w.__live2dView.loadModel(absUrl(path));
  const m = state.model;
  const nat = m.getBounds();
  const natW = nat.width / m.scale.x;
  const natH = nat.height / m.scale.y;
  const s = Math.min((window.innerWidth * 0.9) / natW, (window.innerHeight * 0.92) / natH);
  m.scale.set(s);
  m.x = (window.innerWidth - natW * s) / 2;
  m.y = (window.innerHeight - natH * s) / 2 - window.innerHeight * 0.03;
  if (status) status.hidden = true;
  // Role writer (doze/mata) — baca param + rentang MILIK model (role space).
  try {
    state.roleWriter = buildRoleWriter(
      (m.getParameterIds?.() ?? []) as string[],
      m.internalModel?.coreModel?.getModel?.(),
      m.internalModel?.coreModel,
    );
  } catch {}
  // Sumber mulut: framework menulis param dari provider ini (role-resolved).
  w.__live2dView?.setLipsyncProvider?.(lipsyncProvider);
  startFrameLoop();
  startBrainLoop();
  startDozeLoop();
  startProactiveLoop();
}

// ── fase 2: otak idle (behavior/decide + siklus lokal) ──────────────────
const DECIDE_EVERY_MS = 6000;
const GAZE_DEFAULTS = ["face-user", "glance", "think", "lookaway-down", "up"];

/** Gaze target dari nama intent (normalisasi −1..1). */
function applyGaze(name: string | null | undefined): void {
  switch (name) {
    case "face-user":
      w.__live2dView?.setLookTarget?.(0, 0);
      break;
    case "glance": {
      const r = Math.random();
      w.__live2dView?.setLookTarget?.((r - 0.5) * 1.4, (Math.random() - 0.5) * 0.8);
      break;
    }
    case "think":
      w.__live2dView?.setLookTarget?.(-0.5, 0.35);
      break;
    case "lookaway-down":
      w.__live2dView?.setLookTarget?.(0.55, -0.5);
      break;
    case "up":
      w.__live2dView?.setLookTarget?.(0, 0.8);
      break;
    default:
      break;
  }
  void GAZE_DEFAULTS; // kosakata iklankan di capabilities, di sini hanya subset umum
}

function busyNow(): boolean {
  return (
    touch.isGrabbing() ||
    performance.now() - state.lastTouchT < 5000 || // baru saja digodain
    state.doze === "doze" ||
    state.speaking ||
    micActive()
  );
}

function lipsyncProvider(): number | null {
  const a = state.ttsAudio;
  if (a && state.lip && !a.paused && !a.ended) return state.lip.sample();
  return null;
}

let voiceGeneration = 0;
let pendingId = "";
let waiting = false;
let acknowledge: (() => void) | undefined;
let releaseAudio: (() => void) | undefined;
function interruptVoice() {
  voiceGeneration++;
  state.ttsAudio?.pause();
  el("b-stop")!.hidden = true;
  el("b-wave")!.hidden = false;
  releaseAudio?.();
  releaseAudio = undefined;
  state.speaking = false;
  postPeer("petSpeaking", pendingId, "off");
}

function resetVoice() {
  if (pendingId && waiting) postPeer("cancel", pendingId);
  interruptVoice();
  waiting = false;
  pendingId = "";
  if (bubbleEl) bubbleEl.style.display = "none";
}

const channelReady = connectPeer(msg => {
  if (msg.type === "topic") {
    if (!msg.text) topics.clear();
    else if (enabled("vary")) topics.remember(msg.text);
    return;
  }
  if (msg.type === "mic" || msg.type === "resetVoice") {
    if (msg.type === "resetVoice") microphone.cancel();
    resetVoice();
    return;
  }
  if (msg.type === "interrupt") {
    if (!msg.id) topics.clear();
    if (msg.id) microphone.cancel();
    interruptVoice();
    if (pendingId !== msg.id) {pendingId = ""; waiting = false;}
  }
  if (!pendingId || msg.id !== pendingId) return;
  if (msg.type === "ack") acknowledge?.();
  if (msg.type === "error" || msg.type === "reply") waiting = false;
  if (msg.type === "error") {
    bubble(msg.text || t("pet.voice.fail"), 7000);
    pendingId = "";
  }
  if (msg.type === "reply" && msg.text) {
    interruptVoice();
    const gen = voiceGeneration;
    const script = enabled("emotion") ? screenplay(msg.text, directorCaps().emotions) : null;
    const clean = script?.map(s => s.text).join(" ") ?? msg.text;
    if (enabled("vary")) topics.remember(clean);
    bubble(clean, 8500);
    if (!state.model) return;
    if (script) { void speakSegments(script); return; }
    void directorSegments(transport.postJson.bind(transport), msg.text, directorCaps()).then(segs => {
      if (gen === voiceGeneration && pendingId === msg.id) void speakSegments(segs);
    });
  }
});
window.addEventListener("pagehide", () => {
  if (pendingId) postPeer("cancel", pendingId);
  interruptVoice();
});
window.addEventListener("daily:pick", event => postPeer("pick", "", JSON.stringify((event as CustomEvent).detail)));
const settingsReady = listenOptions();

type Spoken = { text: string; actions: { motion?: string | null; emotion?: string | null } };
function speakSegment(seg: Spoken): Promise<void> {
  return new Promise((resolve) => {
    const m = state.model;
    if (!m) return resolve();
    const gen = voiceGeneration;
    releaseAudio = resolve;
    bubble(seg.text, Math.max(4000, seg.text.length * 180));
    if (seg.actions.motion) m.motion(seg.actions.motion, -1, 2);
    void (async () => {
      const emotion = enabled("emotion") ? bondEmotion(currentAffinity(petPath).value,seg.actions.emotion) : undefined;
      const expr = emotion && resolveExpressionForVerb(m.expressions, emotion);
      if (expr) void m.expression(expr);
      const blob = await ttsBlob(transport.fetch, seg.text, undefined, emotion);
      if (!blob || voiceGeneration !== gen) return resolve(); // TTS gagal — caption bubble tetap tampil
      const audio = state.ttsAudio ?? new Audio();
      if (audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
      audio.src = URL.createObjectURL(blob);
      state.ttsAudio = audio;
      state.lip = state.lip ?? new AudioLipSync();
      state.lip.reset();
      if (!state.lip.attach(audio)) state.lip = null;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      try { await audio.play(); } catch { resolve(); }
    })();
  });
}

async function speakSegments(segs: Spoken[]): Promise<void> {
  if (micActive()) return;
  const gen = voiceGeneration;
  el("b-stop")!.hidden = false;
  el("b-wave")!.hidden = true;
  postPeer("petSpeaking", pendingId, "on");
  state.speaking = true;
  try {
    for (const s of segs) {
      if (gen !== voiceGeneration) return;
      await speakSegment(s);
    }
  } finally {
    if (gen === voiceGeneration) {
      state.speaking = false;
      el("b-stop")!.hidden = true;
      el("b-wave")!.hidden = false;
      postPeer("petSpeaking", pendingId, "off");
    }
  }
}

let memoryRevision = 0;
window.addEventListener("daily:memory-revised", () => memoryRevision++);
window.addEventListener("daily:settings", () => { if (options.pauseMemory) memoryRevision++; });
async function extractMemoryTurn(): Promise<void> {
  // Fail-soft: ekstraksi memori jangka panjang dari giliran ini.
  try {
    await transport.postJson("/api/companion/memory/extract", { turns: state.history.slice(-2) });
  } catch {}
}

async function memoryContext(q: string): Promise<string> {
  try {
    const m = await transport.getJson<{ entries?: { text?: string }[] }>(
      "/api/companion/memory?limit=3&q=" + encodeURIComponent(q),
    );
    const lines = (m?.entries ?? []).map((e) => String(e.text ?? "")).filter(Boolean);
    return lines.length ? "Konteks kenangan: " + lines.join("; ") : "";
  } catch {
    return "";
  }
}

function directorCaps(): DirectorCapabilities {
  const m = state.model;
  const defs = (m?.internalModel?.motionManager?.definitions ?? {}) as Record<string, unknown[]>;
  return {
    emotions: ["senang", "sedih", "malu", "kaget", "normal"],
    motions: Object.keys(defs)
      .filter((g) => (defs[g] || []).length > 0)
      .map((id) => ({ id, description: "" })),
  };
}

async function runVoiceTurn(text: string): Promise<void> {
  const gen = voiceGeneration;
  const revision = memoryRevision;
  const remember = !options.pauseMemory;
  bubble(t("pet.voice.think"), 15000);
  const local = (await capabilityRequest(text)) ?? await handleAgenda(text);
  if (gen !== voiceGeneration) return;
  if (local) {
    bubble(local, 8500);
    return;
  }
  await Promise.all([settingsReady,channelReady]);
  if (gen !== voiceGeneration) return;
  if (options.ai === "agenda") { bubble(t("daily.aiOff"), 6000); return; }
  const id = pendingId = crypto.randomUUID();
  const connected = await new Promise<boolean>(resolve => {
    acknowledge = () => resolve(true);
    postPeer("ping", id);
    setTimeout(() => resolve(false), 1200);
  });
  if (pendingId !== id) return;
  acknowledge = undefined;
  if (connected) {
    waiting = true;
    postPeer("input", id, text);
    return;
  }
  pendingId = "";
  if (transport.isEmbedded()) { bubble(t("pet.voice.fail"), 5000); return; }
  // Preview Pet mandiri di browser dev, tanpa jendela utama.
  const mem = await memoryContext(text);
  if (gen !== voiceGeneration) return;
  const system = PET_CHAT_SYSTEM + voiceStyle() + styleHint() + (mem ? "\n" + mem : "");
  const turns: ChatTurn[] = [...state.history.slice(-11), { role: "user", content: text }];
  const reply = await chatReply(transport.fetch, system, turns, mem);
  if (gen !== voiceGeneration) return;
  if (!reply) {
    bubble(t("pet.voice.fail"), 4000);
    return;
  }
  const edited = await refine(reply, transport.fetch, new AbortController().signal, enabled("rewrite"));
  if (gen !== voiceGeneration) return;
  const script = enabled("emotion") ? screenplay(edited, directorCaps().emotions) : null;
  const clean = script?.map(s => s.text).join(" ") ?? edited;
  if (enabled("vary")) topics.remember(clean);
  state.history = [...turns, { role: "assistant", content: clean }];
  const segs = script ?? await directorSegments(transport.postJson.bind(transport), clean, directorCaps());
  if (gen !== voiceGeneration) return;
  await speakSegments(segs);
  if (remember && !options.pauseMemory && revision === memoryRevision) void extractMemoryTurn();
}

const microphone = mountMicrophone({
  interrupt: resetVoice,
  submit(text) {
    state.lastTouchT = performance.now();
    void runVoiceTurn(text).catch(() => bubble(t("pet.voice.fail"), 6000));
  },
});

function startBrainLoop(): void {
  setInterval(async () => {
    const m = state.model;
    if (!m || busyNow() || document.hidden || waiting) return;
    const now = performance.now();
    if (now < state.nextDecideAt) return;
    const k = senses.state(now);
    const defs = (m.internalModel?.motionManager?.definitions ?? {}) as Record<string, unknown[]>;
    const motions = Object.keys(defs).filter((g) => (defs[g] || []).length > 0);
    const req: DecideRequest = {
      state: { idleMs: Math.round(k.sinceInputMs) },
      capabilities: {
        actions: [...IDLE_ACTIONS],
        emotions: [...IDLE_EMOTIONS],
        gazes: GAZE_DEFAULTS,
        motions: motions.map((id) => ({ id, description: "" })),
      },
    };
    // Jangan tumpuk permintaan bila keputusan lama masih ditunggu.
    state.nextDecideAt = Infinity;
    const gen = voiceGeneration;
    let d = greetingBlock()
      ? null : await requestDecision(transport.postJson.bind(transport), req).catch(()=>null);
    state.nextDecideAt = performance.now()+DECIDE_EVERY_MS;
    if(gen!==voiceGeneration || m!==state.model || busyNow() || document.hidden || waiting)return;
    const usedEngine = !!d;
    if (!d) d = localDecision(state.brainIter++);
    // Terapkan (semua lokal — framework yang mengeksekusi).
    applyGaze(d.gaze ?? (d.action === "settle" ? "face-user" : "glance"));
    if (d.motion && motions.includes(d.motion)) m.motion(d.motion, -1, 1);
    if (d.emotion && d.emotion !== "normal") {
      const expr = resolveExpressionForVerb(m.expressions, d.emotion);
      if (expr) void m.expression(expr);
    }
    if (!usedEngine && d.action === "micro-fidget") {
      // fidget halus tanpa klip: golekan pandang sebentar (gaze framework
      // yang men-ease; tanpa SET param mentah).
      applyGaze("glance");
    }
    state.nextDecideAt = performance.now() + (d.holdMs ?? DECIDE_EVERY_MS);
  }, DECIDE_EVERY_MS);
}

// ── fase 2: doze (mata lempem via role space; framework blink digerbangi) ─
function startDozeLoop(): void {
  const gov = createDozeGovernor({
    onEnter: () => {
      w.__live2dView?.setBlinkGate?.(() => false);
      bubble(t("petWindow.doze"), 2500);
    },
    onExit: () => {
      w.__live2dView?.setBlinkGate?.(null);
      // pulihkan mata ke default milik model (dev 0 = pose istirahat).
      state.roleWriter?.setDev("eyeLOpen", 0);
      state.roleWriter?.setDev("eyeROpen", 0);
    },
  });
  setInterval(() => {
    const k = senses.state(performance.now());
    state.doze = gov.update(performance.now(), k.sinceInputMs > 0 ? k.sinceInputMs : null);
    if (state.doze === "doze") {
      // tulis ulang tiap frame saat tidur (sticky terhadap framework).
      state.roleWriter?.setDev("eyeLOpen", -1);
      state.roleWriter?.setDev("eyeROpen", -1);
    }
  }, 1000);
}

// ── fase 2: komentar proaktif ber-budget ─────────────────────────────────
const BUDGET_KEY = "lumimi.pet.proactive.stamps";

function startProactiveLoop(): void {
  let variation=0;
  const budget = createBudget({
    now: () => Date.now(),
    load: () => {
      try {
        const raw = localStorage.getItem(BUDGET_KEY);
        return raw ? JSON.parse(raw) as { stamps: number[] } : null;
      } catch { return null; }
    },
    save: (s) => {
      try { localStorage.setItem(BUDGET_KEY, JSON.stringify(s)); } catch {}
    },
  });
  setInterval(async () => {
    if (state.doze === "doze" || busyNow()) return;
    const now = performance.now();
    const k = senses.state(now);
    const sinceTouch = state.lastTouchT ? now - state.lastTouchT : null;
    if (!budget.canFire(sinceTouch, k.sinceInputMs > 0 ? k.sinceInputMs : null)) return;
    // Event: larut malam sekali per malam; sisanya idle panjang.
    const hour = new Date().getHours();
    let event = "idle_long";
    if (hour >= 23 || hour < 4) {
      const today = new Date().toDateString();
      if (state.lateNightShown === today) return;
      event = "late_night";
    }
    const mode = await transport.modeGet().catch(() => null);
    if (!mode || waiting || !await maySuggest("pet", mode.active, busyNow())) return;
    if (event === "late_night") state.lateNightShown = new Date().toDateString();
    const reason = t(event === "late_night" ? "greet.night" : "greet.idle");
    const gen = voiceGeneration;
    budget.record();
    const greeting = await greetingAdvice("pet",event);
    if (greeting === null || gen !== voiceGeneration || busyNow() || waiting || greetingBlock()) return;
    const line = await fetchProactiveLine(transport.fetch, event, greeting + affinityStyle(currentAffinity(petPath).value) + ambientStyle(hour, variation++) + voiceStyle() +
      (enabled("vary") ? topics.hint(true) : ""));
    if (!await maySuggest("pet",(await transport.modeGet().catch(()=>null))?.active ?? "",busyNow()) ||
        gen !== voiceGeneration || busyNow() || waiting) return;
    if (line) {
      if (enabled("vary") && topics.duplicate(line)) return;
      if (enabled("vary")) {
        topics.remember(line);
        postPeer("topic", "", line.slice(0, 500));
      }
      bubble(line, 6000, reason);
      state.lastReaction = line;
    } else {
      // LLM gagal → sapa kaleng sebagai fallback (degradasi aman).
      const lines = [
        t("petWindow.idle1"), t("petWindow.idle2"), t("petWindow.idle3"),
        t("petWindow.idle4"), t("petWindow.idle5"), t("petWindow.idle6"),
      ].filter((l) => l && !l.startsWith("petWindow."));
      const line2 = pickLine(enabled("vary") ? lines.filter(l => !topics.duplicate(l)) : lines, state.lastReaction);
      if (line2) {
        if (enabled("vary")) topics.remember(line2);
        state.lastReaction = line2;
        bubble(line2, 6000, reason);
      }
    }
  }, 60_000);
}

// ── Tombol bar ───────────────────────────────────────────────────────────
async function closePet(): Promise<void> {
  microphone.cancel();
  resetVoice();
  try {
    await transport.postJson("/api/pet/close", {});
  } catch {}
  const win = petWin();
  if (win) {
    try { await win.destroy(); } catch {}
  }
  window.close();
}

function wireButtons(): void {
  el("b-wave")?.addEventListener("click", () => reactTo("greet"));
  el("b-stop")?.addEventListener("click", resetVoice);
  const bThrough = el("b-through");
  bThrough?.addEventListener("click", async () => {
    if (!state.clickThroughSupported) return;
    try {
      const d = await transport.postJson<{ clickThrough: boolean }>("/api/pet/clickthrough", {
        on: !bThrough.classList.contains("active"),
      });
      state.clickThrough = !!d.clickThrough;
      applyClickThroughBaseline(state.clickThrough);
      paintThrough(state.clickThrough);
    } catch {}
  });
  if (bThrough) bThrough.hidden = true;
  el("b-close")?.addEventListener("click", () => void closePet());
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") void closePet();
  });
}

let announced = new Set<string>();
followWriteGuard();
async function setupWorker(){
  if(!transport.isEmbedded()||typeof BroadcastChannel==="undefined")return;
  const port=await initLoopback();
  if(!port)return;
  const channel=new BroadcastChannel("lumimi.worker."+port);
  const panel=document.getElementById("pet-worker")!;
  const review=document.getElementById("pet-worker-view") as HTMLButtonElement;
  const stop=document.getElementById("pet-worker-stop") as HTMLButtonElement;
  let task="";
  channel.onmessage=event=>{
    if(typeof event.data!=="string"||!event.data.startsWith("{"))return;
    let status;
    try{status=JSON.parse(event.data);}catch{return;}
    task=typeof status.task==="string"?status.task:"";
    panel.hidden=!task || !["busy","approval"].includes(status.state);
    const progress=typeof status.progress==="string" && /^\d+\/\d+$/.test(status.progress)?status.progress:"";
    review.textContent=[t(status.state==="approval"?"worker.review":"worker.view"),progress,task].filter(Boolean).join(" · ");
  };
  channel.postMessage("status");
  review.onclick=async()=>{if(!await petWorker("review",task))alert(t("handoff.unavailable"));};
  stop.onclick=async()=>{
    stop.disabled=true;
    try{if(!await petWorker("stop",task))alert(t("worker.stopError"));}
    finally{stop.disabled=false;}
  };
  window.addEventListener("pagehide",()=>channel.close(),{once:true});
}
void setupWorker();
async function remindPet(fresh:Entry[]) {
  if (!bubbleEl) return;
  const accepted:Entry[] = [];
  for (const item of fresh) {
    if (!transport.isEmbedded() || (await delivery(item,"claim")).accepted) accepted.push(item);
  }
  if (!accepted.length) return;
  const first = accepted[0];
  bubble(t("agenda.due",{title:accepted.map(i=>i.title).join(" · ")}),30000);
  const actions = document.createElement("div");
  actions.className = "reminder-actions";
  const add = (key:string, run:()=>Promise<unknown>) => {
    const button = document.createElement("button");
    button.textContent = t(key);
    button.onclick = async event => {
      event.stopPropagation();
      button.disabled = true;
      try {
        await run();
        if (actions.isConnected) bubbleEl.style.display="none";
      } catch { bubble(t("agenda.storage"),7000); }
    };
    actions.append(button);
  };
  if (accepted.length === 1) {
    add("agenda.done",()=>changeAgenda({op:"done",item:complete(first,Date.now()),operation:crypto.randomUUID()}));
    add("agenda.snooze",()=>changeAgenda({op:"save",item:{...first,due:Date.now()+600000}}));
  }
  if (transport.isEmbedded()) add("agenda.open",()=>agendaCommand({op:"openAgenda"}));
  bubbleEl.append(actions);
  if (transport.isEmbedded()) for (const item of accepted) await delivery(item,"confirm");
}
watchAgenda((_items, due) => {
  const key = (item:Entry)=>JSON.stringify([item.id,item.due]);
  const fresh = due.filter(item => !announced.has(key(item)));
  announced = new Set(due.map(key));
  if (fresh.length) void remindPet(fresh).catch(()=>bubble(t("agenda.uncertain"),7000));
});

wireButtons();
void listenNativeCursor();
listenDomPointer();
startClickThroughPoll();
void boot().catch((e) => {
  // Fail-loud: jendela pet kosong tanpa petunjuk adalah kegagalan senyap.
  w.__petBootError = String((e as Error)?.stack || (e as Error)?.message || e);
  console.error("[pet] boot gagal:", e);
  const status = el("status");
  if (status) status.textContent = t("sys.errGeneric", { msg: (e as Error)?.message });
});
