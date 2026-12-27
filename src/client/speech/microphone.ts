import { micActive, postPeer, setMicActive } from "../agent/daily-session";
import { enabled } from "../agent/conversation";
import { createRecorder, type Recorder } from "../pet/voice";
import { transport } from "../transport";
import { rms, shouldAutoStop, transcribe, transcriptionRoute, type MicConfig } from "./transcription";

type Phase = "closed" | "checking" | "ready" | "opening" | "listening" | "testing" | "converting" | "failed";
type PetHooks = { interrupt: () => void; submit: (text: string) => void };

export function micError(name: string) {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError": return "mic.denied";
    case "NotFoundError":
    case "OverconstrainedError": return "mic.missing";
    case "NotReadableError":
    case "AbortError": return "mic.busy";
    default: return "mic.failed";
  }
}

export function dictation(draft: string, text: string, auto: boolean) {
  const space = draft && !/\s$/.test(draft) ? " " : "";
  return { value: draft + space + text, send: auto && !draft };
}

export function liveCapture(route: string | null, interrupt: () => void) {
  let started = false, voiced = 0, next = 0, busy = false;
  return (now: number, voice: boolean, partial: () => Promise<void>) => {
    voiced = voice ? voiced + 1 : 0;
    if (!started && voiced >= 2) {
      started = true;
      interrupt();
      next = now + 900;
    }
    if (!started || !voice || busy || now < next || (route !== "local" && route !== "browser")) return;
    next = now + 1500;
    busy = true;
    void partial().catch(() => {}).finally(() => { busy = false; });
  };
}

export function mountMicrophone(pet?: PetHooks) {
  const t = window.__i18n!.t;
  const button = document.getElementById(pet ? "b-talk" : "btn-mic")!;
  const panel = document.getElementById("mic-panel")!;
  const input = document.getElementById("bubble-input") as HTMLTextAreaElement | null;
  panel.innerHTML = `
    <label class="mic-source"><span></span><select id="mic-source"></select></label>
    <label class="mic-language"><span></span><select id="mic-language"></select></label>
    <div id="mic-route"></div>
    <label class="mic-auto"><input type="checkbox" id="mic-auto"><span></span></label>
    <div class="mic-reading" hidden><meter min="0" max="1" value="0"></meter><span aria-hidden="true"></span></div>
    <div id="mic-status" role="status"></div>
    <div class="mic-actions">
      <button id="mic-start"></button><button id="mic-test"></button><button id="mic-cancel"></button>
    </div>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const source = get<HTMLSelectElement>("#mic-source");
  source.add(new Option(t("mic.default"), ""));
  const language = get<HTMLSelectElement>("#mic-language");
  const auto = get<HTMLInputElement>("#mic-auto");
  const routeLabel = get("#mic-route"), status = get("#mic-status");
  const meter = get<HTMLMeterElement>("meter"), time = get(".mic-reading span");
  const start = get<HTMLButtonElement>("#mic-start"), test = get<HTMLButtonElement>("#mic-test");
  const cancel = get("#mic-cancel");
  get(".mic-source span").textContent = t("mic.source");
  get(".mic-language span").textContent = t("mic.language");
  get(".mic-auto span").textContent = t("mic.auto");
  meter.setAttribute("aria-label", t("mic.level"));
  button.setAttribute("aria-controls", panel.id);
  let phase: Phase = "closed";
  let cfg: MicConfig = {};
  let route: string | null = null;
  let session = new AbortController();
  let preview: AbortController | undefined;
  let recorder: Recorder | undefined;
  let monitor = 0, timeout = 0, heartbeat = 0;
  let preferred = "", listId = 0;
  try {
    preferred = localStorage.getItem("lumimi.mic.source") || "";
    auto.checked = localStorage.getItem("lumimi.mic.auto") === "true";
  } catch {}

  function paint(next: Phase, message = "") {
    if (!pet && phase === "listening" && next !== phase) window.__live2dAgent?.stopPackReaction?.("listen");
    phase = next;
    const setup = next === "ready" || next === "failed";
    const live = next === "listening" || next === "testing";
    panel.hidden = next === "closed";
    button.setAttribute("aria-expanded", String(!panel.hidden));
    button.classList.toggle("recording", live);
    get(".mic-source").hidden = next !== "ready";
    get(".mic-language").hidden = next !== "ready" || route !== "browser";
    get(".mic-auto").hidden = next !== "ready" || !!pet || cfg.autoSend === false;
    get(".mic-reading").hidden = !live;
    routeLabel.hidden = next !== "ready" && next !== "listening";
    status.textContent = message;
    start.hidden = !setup && !live;
    start.textContent = t(live ? "mic.finish" : next === "failed" ? "mic.retry" : pet ? "mic.talk" : "mic.record");
    test.hidden = !setup || next === "failed";
    test.textContent = t("mic.test");
    cancel.textContent = t(setup ? "mic.close" : "mic.cancel");
    if (!panel.hidden && panel.contains(document.activeElement) && !document.activeElement?.getClientRects().length) {
      (start.hidden ? cancel : start).focus();
    }
  }

  function release() {
    preview?.abort();
    preview = undefined;
    clearTimeout(timeout);
    clearInterval(monitor);
    clearInterval(heartbeat);
    recorder?.cancel();
    recorder = undefined;
    if (heartbeat) setMicActive(false);
    heartbeat = 0;
    session.abort();
    session = new AbortController();
  }

  function close(focus = false) {
    if (panel.hidden) return;
    release();
    paint("closed");
    if (focus) button.focus();
  }

  async function devices() {
    const id = ++listId;
    const items = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || [];
    if (panel.hidden || listId !== id) return;
    const options = [new Option(t("mic.default"), "")];
    for (const item of items) {
      if (item.kind === "audioinput" && item.deviceId && item.deviceId !== "default") {
        options.push(new Option(item.label || t("mic.number", { n: options.length }), item.deviceId));
      }
    }
    if (preferred && !options.some(o => o.value === preferred)) {
      options.push(new Option(t("mic.previous"), preferred));
    }
    source.replaceChildren(...options);
    source.value = preferred;
  }

  async function open() {
    release();
    const { signal } = session;
    paint("checking", t("mic.check"));
    cancel.focus();
    void devices();
    timeout = window.setTimeout(() => { release(); paint("failed", t("mic.connection")); }, 10000);
    try {
      const [config, media] = await Promise.all([
        transport.getJson<{ stt: MicConfig }>("/api/config", { signal }),
        transport.getJson("/api/media/status", { signal }).catch(() => null),
      ]);
      if (signal.aborted) return;
      clearTimeout(timeout);
      cfg = config.stt || {};
      route = transcriptionRoute(cfg, !!media?.stt?.available);
      routeLabel.textContent = "";
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return paint("failed", t("mic.unsupported"));
      if (!route) return paint("failed", t("mic.config"));
      if (route === "browser") {
        routeLabel.textContent = t("mic.browser");
        const languages = new Set(["auto", "indonesian", "english", cfg.language || "auto"]);
        language.replaceChildren(...Array.from(languages, lang => new Option(
          ["auto", "indonesian", "english"].includes(lang) ? t("mic.lang." + lang) : lang, lang,
        )));
        language.value = cfg.language || "auto";
        try {
          const saved = localStorage.getItem("lumimi.mic.language");
          if (saved && languages.has(saved)) language.value = saved;
        } catch {}
      }
      else if (route === "local") routeLabel.textContent = t("mic.local");
      else routeLabel.textContent = t("mic.cloud", { host: new URL(cfg.endpoint?.trim() || "https://api.openai.com").host });
      paint("ready", t(pet ? "mic.petHint" : "mic.hint"));
      if (document.activeElement === cancel) start.focus();
    } catch {
      if (!signal.aborted) { release(); paint("failed", t("mic.connection")); }
    }
  }

  function recover(key: string) {
    release();
    paint("ready", t(key));
    void devices();
    start.focus();
  }

  async function finish() {
    if (phase === "testing") return recover("mic.testDone");
    if (phase !== "listening" || !recorder || !route) return;
    preview?.abort();
    const { signal } = session;
    clearInterval(monitor);
    paint("converting", t("mic.converting"));
    timeout = window.setTimeout(() => recover("mic.timeout"), 180000);
    let loading = false;
    try {
      const audio = await recorder.stop();
      if (signal.aborted) return;
      if (!audio || rms(audio.samples) < 0.001) return recover("mic.silent");
      const text = await transcribe(audio, { ...cfg, language: language.value }, route, signal, (on, mb) => {
        loading = on;
        clearTimeout(timeout);
        timeout = window.setTimeout(() => recover("mic.timeout"), 180000);
        status.textContent = mb ? t("mic.progress", { mb }) : t(on ? "mic.loading" : "mic.converting");
      });
      if (signal.aborted) return;
      if (!text) return recover("mic.silent");
      close();
      if (pet) pet.submit(text);
      else if (input) {
        const result = dictation(input.value, text, cfg.autoSend !== false && auto.checked);
        input.value = result.value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        if (result.send) document.getElementById("btn-bubble")?.click();
      }
    } catch {
      if (!signal.aborted) recover(loading ? "mic.downloadFailed" : "mic.transcribeFailed");
    }
  }

  async function capture(testOnly: boolean, signal: AbortSignal) {
    if (signal.aborted) return;
    const live = !testOnly && enabled("liveMic");
    const interrupt = () => {
      window.__live2dAgent?.stopSpeaking?.();
      pet?.interrupt();
    };
    setMicActive(true, live);
    heartbeat = window.setInterval(() => setMicActive(true, live), 1500);
    if (!live) interrupt();
    const tick = liveCapture(route, () => {
      interrupt();
      postPeer("mic", "", "speech");
    });
    let peak = 0, lastVoiceAt = 0, nextNod = 0;
    const rec = recorder = createRecorder({
      deviceId: preferred, testOnly,
      onDisconnect: () => recover("mic.missing"),
      onSamples: data => { peak = Math.max(peak, rms(data)); },
    });
    timeout = window.setTimeout(() => recover("mic.denied"), 45000);
    // Windows bisa membiarkan dialog izin terbuka setelah pengguna membatalkan.
    const cancelled = new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    await Promise.race([rec.start(), cancelled]);
    if (signal.aborted) return;
    clearTimeout(timeout);
    const startedAt = performance.now();
    const maxMs = testOnly ? 10000 : Math.min(30000, Math.max(1000, Number(cfg.maxMs) || 30000));
    const silenceMs = Math.max(300, Number(cfg.silenceMs) || 1500);
    meter.value = 0;
    time.textContent = "";
    paint(testOnly ? "testing" : "listening", t(testOnly ? "mic.testing" : "mic.listening"));
    start.focus();
    monitor = window.setInterval(() => {
      const now = performance.now();
      if (live) tick(now, peak > (cfg.vadThreshold ?? 0.015), async () => {
        const audio = rec.snapshot();
        if (!audio || signal.aborted || !route) return;
        const ctrl = preview = new AbortController();
        const text = await transcribe(audio, { ...cfg, language: language.value }, route, ctrl.signal, () => {});
        if (text && !signal.aborted && !ctrl.signal.aborted && phase === "listening") {
          status.textContent = text.slice(-180) + " …";
        }
      });
      if (peak > (cfg.vadThreshold ?? 0.015)) {
        lastVoiceAt = now;
        // Pakai ambang suara lokal yang sama; tes mikrofon tidak memicu reaksi.
        if (!pet && !testOnly && phase === "listening" && now >= nextNod) {
          nextNod = now + 7000 + Math.random() * 2500;
          window.__live2dAgent?.playPackReaction?.("listen");
        }
      }
      meter.value = Math.min(1, peak * 5);
      peak = 0;
      time.textContent = `${Math.floor((now - startedAt) / 1000)} / ${Math.ceil(maxMs / 1000)} s`;
      if (shouldAutoStop(now, { startedAt, lastVoiceAt, spokeOnce: !testOnly && !!lastVoiceAt, silenceMs, maxMs })) {
        void finish();
      }
    }, 100);
    await cancelled;
  }

  async function begin(testOnly: boolean) {
    if (phase !== "ready") return;
    const { signal } = session;
    paint("opening", t("mic.permission"));
    cancel.focus();
    try {
      if (navigator.locks) {
        await navigator.locks.request("lumimi.mic." + transport.httpBase(), { ifAvailable: true }, async lock => {
          if (signal.aborted) return;
          if (!lock) return recover("mic.inUse");
          await capture(testOnly, signal);
        });
      } else if (micActive()) recover("mic.inUse");
      else await capture(testOnly, signal);
    } catch (e) {
      if (!signal.aborted) recover(micError((e as Error).name));
    }
  }

  function toggle() {
    if (phase === "closed") void open();
    else if (phase === "listening" || phase === "testing") void finish();
    else close(true);
  }
  button.addEventListener("click", toggle);
  cancel.onclick = () => close(true);
  start.onclick = () => {
    if (phase === "failed") void open();
    else if (phase === "ready") void begin(false);
    else void finish();
  };
  test.onclick = () => void begin(true);
  source.onchange = () => {
    preferred = source.value;
    try { localStorage.setItem("lumimi.mic.source", preferred); } catch {}
  };
  language.onchange = () => {
    try { localStorage.setItem("lumimi.mic.language", language.value); } catch {}
  };
  auto.onchange = () => {
    try { localStorage.setItem("lumimi.mic.auto", String(auto.checked)); } catch {}
  };
  navigator.mediaDevices?.addEventListener?.("devicechange", () => { if (!panel.hidden) void devices(); });
  window.addEventListener("storage", e => {
    if (e.key !== "lumimi.mic.source") return;
    preferred = e.newValue || "";
    if (!panel.hidden) void devices();
  });
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || panel.hidden || e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close(true);
  }, true);
  window.addEventListener("pagehide", () => close());
  paint("closed");
  return {
    toggle, cancel: () => close(), reset: () => { close(); postPeer("resetVoice", ""); },
    isBusy: micActive, isRecording: () => phase === "listening" || phase === "testing",
  };
}
