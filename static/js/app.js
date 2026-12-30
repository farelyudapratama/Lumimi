(function () {
  "use strict";

  // i18n: pintas penerjemah runtime — window.__i18n dipasang bundle.js
  // (memuat core i18n) SEBELUM app.js dieksekusi.
  const __t = (key, vars) => (window.__i18n ? window.__i18n.t(key, vars) : key);

  // Fase 7: MOC version hack dihapus — Core 6.0.1 (SDK 5-r.5) memuat moc v4/v5/v6 native.
  // .model3.json → Cubism Core native → PixiJS 8. Tidak ada byte-stamp lagi.

  // server.js honours process.env.PORT, so a hardcoded :8310 silently breaks every
  // fetch the moment the server runs on any other port. Dev (browser): halaman
  // disajikan server yang sama → location.origin benar by construction.
  // Produksi (satu binary): halaman di-embed (origin tauri.localhost) → API
  // harus loopback proses-sendiri; port ditemukan via IPC `server_port`
  // (refreshApiBase, sekali saat boot). Literal hanya fallback file://.
  let API = (typeof location !== 'undefined' && /^https?:$/.test(location.protocol))
    ? location.origin
    : 'http://127.0.0.1:8310';
  // Samakan basis HTTP dengan seam transport (bundle.js): embedded →
  // loopback:port (async IPC sekali, di-cache); dev → tanpa perubahan.
  // Dipanggil fire-forget saat eval + await di boot sebelum fetch pertama.
  let __apiBaseReady = null;
  function refreshApiBase() {
    if (!__apiBaseReady) {
      __apiBaseReady = (async () => {
        try {
          const w = window.__transport;
          if (w && typeof w.initLoopback === 'function') {
            await w.initLoopback();
            const b = w.httpBase();
            if (b) API = b;
          }
        } catch (e) {}
        updateServerBadge(false);
        return API;
      })();
    }
    return __apiBaseReady;
  }
  refreshApiBase();

  // Badge URL server lokal (loopback) — selalu terlihat di kiri-atas
  // panggung; klik = salin URL penuh (OBS Browser Source, CLI, adapter
  // eksternal). Dev: origin halaman; shell Tauri: port dari IPC
  // `server_port` (ditemukan refreshApiBase).
  function updateServerBadge(showCopied) {
    const el = document.getElementById('srv-badge');
    if (!el) return;
    let host = API;
    try { host = new URL(API).host; } catch (e) {}
    el.textContent = showCopied ? __t('cfg.srvCopied') : host;
    el.hidden = false;
  }
  (function wireServerBadge() {
    const el = document.getElementById('srv-badge');
    if (!el || el.__srvWired) return;
    el.__srvWired = true;
    el.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(API);
        el.classList.add('copied');
        updateServerBadge(true);
        setTimeout(() => {
          el.classList.remove('copied');
          updateServerBadge(false);
        }, 1200);
      } catch (e) {}
    });
  })();
  updateServerBadge(false);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const state = {
    model: null,
    blinkEnabled: true,
    idleRAF: null,
    idleEnabled: true,
    aiLock: false,
    speechReserved: false,
    frozen: false,
    frozenTimer: null,
    accessoryValues: {},

    overrides: {},

    cdiInfo: null,

    rawDrive: null,

    rawDrivePrev: null,
    isDragging: false,
    dragTarget: null,
    dragOffset: { x: 0, y: 0 },
    basePos: { x: 0, y: 0 },
    scale: 1,
    talking: false,
    mouthRest: 0,
    mouthTimer: null,
    // Lab Mulut: offset ADD per param (eksperimen). Marks/manual disimpan
    // per model di localStorage, bukan di sini.
    mouthLab: { offsets: {}, modelKey: "" },

    look: {
      ax: 0,
      ay: 0,
      ex: 0,
      ey: 0,
      tax: 0,
      tay: 0,
      tex: 0,
      tey: 0,
      bx: 0,
      by: 0,
      tbx: 0,
      tby: 0,
    },

    aiPose: {
      ax: 0,
      ay: 0,
      ex: 0,
      ey: 0,
      mouthForm: 0,
      bodyX: 0,
      bodyY: 0,
      bodyZ: 0,
      breath: 0.45,
    },

    fidgetT: 0,
    fidgetSeed: Math.random() * 1000,

    // Pandangan berbasis intent: default "menghadap user", alih pandang hanya
    // sebagai ekspresi yang disengaja (mikir, malu, dsb) lalu pulang.
    gazeIntent: null,
    gazeReturnTimer: null,
    lookUserAt: 0,
    aiPoseDirectiveAt: 0,

    lookFrame: { eyeX: 0, eyeY: 0, w: 1, h: 1 },
    idleMotionTimer: null,
    idleBootAt: 0,
    lastIdleActionAt: 0,
    idleCycleIdx: 0,
    idleGazeIdx: 0,
    activeEmotion: "normal",
    activeProperty: "default",
    supportedEmotions: {},

    caps: {
      hasHead: true,
      hasEyes: true,
      hasMouth: true,
      hasBody: false,
      hasBrow: false,
      hasHair: false,
      params: null,
      ids: {},
      motionGroups: [],
    },
    paramRange: {},

    lastSheet: null,

    lastFileSheet: null,

    gesture: { timer: null, nextAt: 0, seed: Math.random() * 1000 },

    motionTaxonomy: null,

    // Manifest model3 terakhir (hasil buildModelSettings — termasuk adopsi
    // klip yatim, in-memory). Sumber registrasi registry native per-klip.
    modelManifest: null,
    // Klip native model aktif (window.__nativeClips.build) — id → (grup,index).
    nativeClips: [],
    // Overlay rename klip native (File → nama; server: native-aliases.json)
    // + meta durasi hasil scan terakhir — dipakai rebuild daftar saat rename.
    nativeAliases: {},
    nativeClipMeta: {},

    clipUntil: 0,
    clipName: null,
    clipStartedAt: 0,

    // Character Runtime produksi — singleton lazy lewat facade
    // getCharacterRuntime(); instance YANG SAMA dipakai Runtime Lab supaya
    // log keputusan lab memperlihatkan keputusan live produksi.
    characterRuntime: null,
    // Routing keputusan behavior → Character Runtime. Default OFF: toggle
    // off = aplikasi persis jalur legacy. Persist di localStorage global
    // "lumimi_runtime_routing" (=== "1").
    runtimeRouting: false,

    emoTarget: {},
    emoCur: {},

    roleEmotions: {},

    impulse: 0,
    energyBoost: 0,

    natW: 0,
    natH: 0,

    fullBody: false,
  };

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  // Bendera routing dibaca segera (fungsi di-hoist dari bagian singleton di
  // bawah) — keputusan behavior tidak boleh jalan dengan state setengah init.
  runtimeRoutingLoad();

  let refreshConfigForm = () => {};

  let refreshSheetUI = () => {};

  function coreModel() {
    return state.model && state.model.internalModel
      ? state.model.internalModel.coreModel
      : null;
  }

  function pokeParam(id, value, weight) {
    const cm = coreModel();
    if (!cm) return;
    try {
      cm.setParameterValueById(id, value, weight === undefined ? 1 : weight);
    } catch (e) {}
  }

  // Tulisan ADITIF untuk offset liveliness — ditambahkan di atas motion +
  // gaze framework (CubismLook), bukan menimpa.
  function pokeAddParam(id, value, weight) {
    const cm = coreModel();
    if (!cm || !cm.addParameterValueById) return;
    try {
      cm.addParameterValueById(id, value, weight === undefined ? 1 : weight);
    } catch (e) {}
  }

  function setSticky(id, value, weight) {
    state.overrides[id] =
      (weight === undefined ? 1 : weight) === 1
        ? value
        : { value, weight: weight === undefined ? 1 : weight };
    pokeParam(id, value, weight);
  }

  function applyOverrides() {
    const cm = coreModel();
    if (!cm) return;
    for (const id in state.overrides) {
      const o = state.overrides[id];
      try {
        if (typeof o === "object")
          cm.setParameterValueById(id, o.value, o.weight);
        else cm.setParameterValueById(id, o, 1);
      } catch (e) {}
    }
  }

  function enumerateParts() {
    const cm = coreModel();
    const out = [];
    try {
      const gm = cm && cm.getModel ? cm.getModel() : cm;
      if (!gm || typeof gm.getPartCount !== "function") return out;
      const n = gm.getPartCount();
      for (let i = 0; i < n; i++) {
        let id = "";
        try {
          id = typeof gm.getPartIds === "function" ? gm.getPartIds()[i] : "";
        } catch (e) {}
        if (!id) continue;
        let def = 1;
        try {
          def = gm.getPartOpacityByIndex ? gm.getPartOpacityByIndex(i) : 1;
        } catch (e) {}
        out.push({
          id,
          min: 0,
          max: 1,
          def,
          group: "Bagian (Parts)",
          label: id,
        });
      }
    } catch (e) {
      console.warn("[inspect] part enumeration failed:", e.message);
    }
    return out;
  }

  function readParam(id) {
    const cm = coreModel();
    if (!cm) return 0;
    try {
      return cm.getParameterValueById(id);
    } catch (e) {
      return 0;
    }
  }

  function stageSize() {
    const el = document.getElementById("stage");
    const w = el ? el.clientWidth : 0;
    const h = el ? el.clientHeight : 0;
    return {
      w: w > 0 ? w : Math.max(280, window.innerWidth - 380),
      h: h > 0 ? h : window.innerHeight,
    };
  }
  const _sz = stageSize();

  // Shim permukaan PIXI yang dipakai app.js (screen/stage/renderer/ticker).
  // Canvas resmi milik modul live2d-view (dieksekusi setelah skrip klasik);
  // shim mencatat state awal lalu meneruskan begitu view siap. Backend tulis
  // (coreModel()) dialihkan ke pending-flush updater order 900 — padanan
  // semantik beforeModelUpdate.
  function makePixi8AppShim(sz) {
    const pendingBg = { v: null };
    const tickerFns = [];
    const shim = {
      __isPixi8Shim: true,
      screen: { width: sz.w, height: sz.h },
      stage: {
        sortableChildren: true,
        children: [],
        addChild(m) { this.children.push(m); },
        removeChild(m) {
          const i = this.children.indexOf(m);
          if (i >= 0) this.children.splice(i, 1);
        },
      },
      renderer: {
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        background: {
          get color() { return pendingBg.v; },
          set color(v) {
            pendingBg.v = v;
            if (window.__live2dView && window.__live2dView.ready)
              window.__live2dView.setBackground(v);
          },
        },
        resize(w, h) {
          shim.screen.width = w;
          shim.screen.height = h;
          if (window.__live2dView && window.__live2dView.ready)
            window.__live2dView.resize(w, h);
        },
      },
      ticker: {
        add(fn) { tickerFns.push(fn); },
        remove(fn) {
          const i = tickerFns.indexOf(fn);
          if (i >= 0) tickerFns.splice(i, 1);
        },
      },
      destroyed: false,
    };
    (function shimLoop() {
      for (const fn of tickerFns) {
        try { fn(); } catch (e) {}
      }
      requestAnimationFrame(shimLoop);
    })();
    // tanda untuk modul view + janji yang ditunggu jalur init model
    window.__live2dRendererRequested = true;
    window.__live2dStageSize = () => ({ w: shim.screen.width, h: shim.screen.height });
    if (!window.__live2dViewWait) {
      window.__live2dViewWait = new Promise(function (res) {
        window.__live2dViewReadyResolve = res;
      });
    }
    return shim;
  }

  // Stack baru satu-satunya jalur: shim permukaan PIXI (screen/stage/
  // renderer/ticker) — canvas resmi milik modul view (js/live2d-view.mjs).
  // Logika karakter TIDAK berubah: backend tulis (coreModel()) dialihkan ke
  // pending-flush updater order 900 — padanan semantik beforeModelUpdate.
  const app = makePixi8AppShim(_sz);

  function fitCanvas() {
    const sz = stageSize();
    app.renderer.resize(sz.w, sz.h);
    const canvas = $("#live2d-canvas");
    canvas.style.width = sz.w + "px";
    canvas.style.height = sz.h + "px";
  }
  fitCanvas();

  // Lebar #stage juga berubah TANPA event window — transisi flex-basis
  // workspace agent (maximize / drag gutter / rail projek). ResizeObserver
  // mengikuti ukuran akhir elemen; tanpa ini canvas & framing tersangkut
  // di ukuran lama dan model terpotong tepi stage.
  function applyStageLayout() {
    fitCanvas();
    if (state.model) {
      // Panel kontrol kini drawer kanan — panggung tidak pernah dipotong,
      // framing selalu pakai lebar penuh stage.
      state.stageArea = { width: app.screen.width };
      frameModel(state.fullBody ? "full" : "upper");
    }
  }
  window.addEventListener("resize", applyStageLayout);
  if (typeof ResizeObserver !== "undefined") {
    let roQueued = false;
    new ResizeObserver(() => {
      if (roQueued) return;
      roQueued = true;
      requestAnimationFrame(() => {
        roQueued = false;
        applyStageLayout();
      });
    }).observe($("#stage"));
  }

  async function resolveAnyModelPath() {
    try {
      await refreshApiBase();
      const [first] = await window.__transport.modelList();
      if (!first) return null;
      const rp = await fetch(
        API + "/api/model/path?name=" + encodeURIComponent(first),
      );
      if (!rp.ok) return null;
      const dp = await rp.json();
      return dp.path || null;
    } catch (e) {
      console.warn("[model] auto-detect failed:", e.message);
      return null;
    }
  }

  function filterAdoptable(onDisk, disabled) {
    const isOff = (n) => {
      if (disabled && typeof disabled.has === "function")
        return disabled.has(n);
      if (Array.isArray(disabled)) return disabled.indexOf(n) !== -1;
      return false;
    };
    return (Array.isArray(onDisk) ? onDisk : []).filter(
      (e) => e && !e.declared && e.File && e.Name && !isOff(e.Name),
    );
  }

  async function buildModelSettings(modelPath) {
    try {
      const parts = String(modelPath || "").split("/");

      if (parts.length < 3 || parts[0] !== "model") return null;
      const folder = parts[1];
      if (!folder) return null;

      const [mRes, eRes, nRes] = await Promise.all([
        fetch(
          API + "/" + modelPath.split("/").map(encodeURIComponent).join("/"),
        ),
        fetch(
          API + "/api/model/expressions?name=" + encodeURIComponent(folder),
        ),
        fetch(API + "/api/model/motions?name=" + encodeURIComponent(folder)),
      ]);
      if (!mRes.ok || !eRes.ok) return null;

      const settings = await mRes.json();
      const info = await eRes.json();
      if (!settings || !settings.FileReferences) return null;

      let disabled = new Set();
      try {
        const aRes = await fetch(
          API +
            "/api/model/expressions-adoption?name=" +
            encodeURIComponent(folder),
        );
        if (aRes.ok) {
          const aInfo = await aRes.json();
          if (Array.isArray(aInfo.disabled)) disabled = new Set(aInfo.disabled);
        }
      } catch (e) {
        /* adopt all on error */
      }

      // Discovery motion (disk) — dipakai untuk durasi klip + adopsi yatim
      // di bawah. Gagal → null, adopsi exp3 tetap jalan.
      let motionsInfo = null;
      try {
        if (nRes && nRes.ok) motionsInfo = await nRes.json();
      } catch (e) {
        motionsInfo = null;
      }
      const mOnDisk =
        motionsInfo && Array.isArray(motionsInfo.motions)
          ? motionsInfo.motions
          : [];
      const clipMeta = {};
      for (const m of mOnDisk) {
        if (m && m.File)
          clipMeta[m.File] = {
            duration:
              typeof m.duration === "number" && m.duration > 0
                ? m.duration
                : undefined,
            loop: m.loop === true,
          };
      }

      const onDisk = Array.isArray(info.expressions) ? info.expressions : [];
      const orphans = filterAdoptable(onDisk, disabled);

      const declared = Array.isArray(settings.FileReferences.Expressions)
        ? settings.FileReferences.Expressions.slice()
        : [];

      const takenNames = new Set(
        declared.map((e) => e && e.Name).filter(Boolean),
      );
      const takenFiles = new Set(
        declared.map((e) => e && e.File).filter(Boolean),
      );

      let added = 0;
      for (const o of orphans) {
        if (takenNames.has(o.Name) || takenFiles.has(o.File)) continue;
        declared.push({ Name: o.Name, File: o.File });
        takenNames.add(o.Name);
        takenFiles.add(o.File);
        added++;
      }
      if (added) settings.FileReferences.Expressions = declared;

      // Adopsi klip motion yatim — padanan adopsi .exp3: file .motion3.json
      // di disk yang tidak dideklarasikan rigger masuk sebagai grup baru
      // (nama grup = stem file, bentrok → akhiran _2). Satu grup = satu klip,
      // jadi tiap klip teralamat exact di registry. Stem yang sudah ada di
      // deklarasi (salinan runtime/, folder nested) dilewati.
      let motionAdded = 0;
      {
        const orphanMotions = mOnDisk.filter(
          (m) => m && !m.declared && m.File && m.Name,
        );
        if (orphanMotions.length) {
          const groups =
            settings.FileReferences.Motions &&
            typeof settings.FileReferences.Motions === "object" &&
            !Array.isArray(settings.FileReferences.Motions)
              ? settings.FileReferences.Motions
              : {};
          const takenGroups = new Set(Object.keys(groups));
          const takenStems = new Set(
            Object.values(groups)
              .flat()
              .map((c) => {
                const f = c && c.File ? String(c.File) : "";
                const base = f.split("/").pop() || "";
                return base.replace(/\.motion3\.json$/i, "").toLowerCase();
              })
              .filter(Boolean),
          );
          for (const o of orphanMotions) {
            const stem = String(o.Name);
            if (takenStems.has(stem.toLowerCase())) continue;
            let group = stem;
            for (let n = 2; takenGroups.has(group); n++) group = stem + "_" + n;
            groups[group] = [{ File: o.File }];
            takenGroups.add(group);
            takenStems.add(stem.toLowerCase());
            motionAdded++;
          }
          if (motionAdded) settings.FileReferences.Motions = groups;
        }
      }

      // Manifest di-stash SETELAH adopsi (klip yatim + durasi disk sudah
      // termasuk) — sumber registrasi registry native per-klip di
      // initMotionRegistry. In-memory saja, tidak pernah ke disk.
      state.modelManifest = settings;
      state.nativeClipMeta = clipMeta;
      state.nativeClips =
        typeof window !== "undefined" && window.__nativeClips
          ? window.__nativeClips.build(
              settings.FileReferences.Motions,
              clipMeta,
              state.nativeAliases,
            )
          : [];

      if (!added && !motionAdded) return null;

      settings.url = new URL(
        modelPath.split("/").map(encodeURIComponent).join("/"),
        API + "/",
      ).href;
      if (added)
        console.log(
          "[exp3] adopted",
          added,
          "undeclared expression file(s) for",
          folder,
          "→ total",
          declared.length,
        );
      if (motionAdded)
        console.log(
          "[motion3] adopted",
          motionAdded,
          "undeclared motion clip(s) for",
          folder,
        );
      return added || motionAdded ? settings : null;
    } catch (e) {
      console.warn("[exp3] adoption skipped:", e.message);
      state.modelManifest = null;
      state.nativeClips = [];
      return null;
    }
  }

  // Renderer tunggal tidak boleh menerima dua pemuatan yang tumpang tindih.
  let modelQueue = Promise.resolve();
  function loadModel(modelPath, notifyPack = false) {
    modelQueue = modelQueue.then(() => switchModel(modelPath, notifyPack));
    return modelQueue;
  }

  async function switchModel(modelPath, notifyPack) {
    window.voiceInput?.reset();
    paintPackStatus(null);
    const panels = $$('.tab-pane:is([data-pane="karakter"], [data-pane="suara"])');
    panels.forEach(panel => panel.inert = true);
    try {
      if (typeof modelPath !== "string" || !modelPath) {
        modelPath = await resolveAnyModelPath();
      }
      state.motionTaxonomy = null;
      // Manifest + klip native model lama basi — buildModelSettings mengisi
      // ulang untuk model baru (in-memory, tak pernah ke disk).
      state.modelManifest = null;
      state.nativeClips = [];
      if (state._clipStopTimer) {
        clearTimeout(state._clipStopTimer);
        state._clipStopTimer = null;
      }
      state.clipUntil = 0;
      state.clipName = null;
      state.clipStartedAt = 0;

      state._zoomTarget = null;
      state._zoomCursor = null;
      state.fullBody = false;
      state.preFull = null;
      const fullButton = $("#btn-fullbody");
      fullButton.classList.add("hidden");
      fullButton.classList.remove("active");
      fullButton.textContent = __t("live.fullBodyBtn");
      if (state.idleRAF) cancelAnimationFrame(state.idleRAF);
      state.idleRAF = null;

      if (state.model) {
        // Speech aktif milik model lama — mati bersama modelnya (checklist
        // transisi §36: speech aktif dihentikan saat konteks berganti).
        stopSpeaking();
        if (haveMotionSystem) {
          motionRuntime.stopAll();
          motionRegistry.clearModelMotions();
          presetMotionCache.clear();
          window.dispatchEvent(new Event("motion:registry"));
        }
        try {
          app.stage.removeChild(state.model);
          // Destroy penuh: tanpa opsi, Container.destroy PIXI tidak
          // membebaskan texture anak-anaknya — tiap ganti model, tekstur GPU
          // model lama menumpuk (basis texture model unik per folder, aman
          // dihancurkan; tidak dibagi dengan model lain).
          state.model.destroy({ children: true, texture: true, baseTexture: true });
        } catch (e) {}
        state.model = null;

        state.overrides = {};

        state.rawDrive = null;
        state.rawDrivePrev = null;
        state.accessoryValues = {};
        state.activeEmotion = "normal";
        state.activeProperty = "default";
        if (state.idleMotionTimer) {
          clearTimeout(state.idleMotionTimer);
          state.idleMotionTimer = null;
        }
        state.idleBootAt = 0;
        state.lastIdleActionAt = 0;
        state.idleCycleIdx = 0;
        state.idleGazeIdx = 0;
        state.lookFrame = { eyeX: 0, eyeY: 0, w: 1, h: 1 };

        state.caps = {};
        state.modelParams = null;

        state.cdiInfo = null;

        state.roleEmotions = {};
        state.supportedEmotions = {};
        state.emoTarget = {};
        state.emoCur = {};
        state.paramRange = {};

        state.lastSheet = null;
        state.lastFileSheet = null;
      }

      try {
        window.__agent &&
          window.__agent.invalidateCapabilityProfile &&
          window.__agent.invalidateCapabilityProfile();
      } catch (e) {}

      if (!modelPath) {
        showNoModelState();
        return;
      }
      state.modelPath = modelPath;
      hideNoModelState();

      // Alias klip native dimuat SEBELUM manifest dibangun supaya id/nama
      // registry langsung memakai rename; gagal = map kosong (garnish).
      state.nativeAliases = await fetchNativeAliases();
      const settings = await buildModelSettings(modelPath);
      // View Pixi 8 memuat model lewat adapter src/live2d (moc native).
      // Manifest hasil adopsi .exp3 yatim (buildModelSettings) DITERUSKAN
      // supaya model dengan deklarasi kosong (mis. lumine/神宫白子) tetap
      // punya ekspresi (in-memory, tidak pernah ke disk).
      await window.__live2dViewWait;
      // Satu-exe: loader butuh URL absolut loopback (halaman ter-embed bukan
      // origin loopback). Tekstur/motion relatif menurun dari URL ini.
      const modelUrl = /^https?:\/\//.test(modelPath)
        ? modelPath
        : API + "/" + String(modelPath).replace(/^\/+/, "");
      state.model = await window.__live2dView.loadModel(modelUrl, settings);
      // Kepemilikan efek: framework memutar blink/breath/gaze/lipsync,
      // app.js tetap pemegang pintu konfigurasi — gate dibaca live updater
      // tiap frame.
      window.__live2dView.setBlinkGate(function () {
        return state.blinkEnabled && !state.frozen;
      });
      window.__live2dView.setBreathGate(function () {
        return (
          state.hasBreath &&
          !state.frozen &&
          !(haveMotionSystem && motionRuntime && motionRuntime.isPlaying())
        );
      });
      window.__live2dView.setLookGate(function () {
        return (
          !state.aiLock &&
          !state.frozen &&
          !(haveMotionSystem && motionRuntime && motionRuntime.isPlaying())
        );
      });
      // Lipsync: sumber nilai tetap di driver (analisis audio TTS lokal /
      // pola sintetis); framework menulis param mulut (role-resolved,
      // skala range aktual). Amplitudo audio NYATA menang selama elemen
      // audio benar-benar diputar — timer estimasi talking boleh telat
      // (audio lebih lambat dari teks×75ms) dan tidak boleh membekukan
      // mulut di tengah suara.
      window.__live2dView.setLipsyncProvider(function () {
        if (state.frozen) return null;
        const lip = state.audioLipSync;
        const audio = state.ttsAudio;
        if (
          lip &&
          lip.active &&
          audio &&
          !audio.paused &&
          !audio.ended
        ) {
          state.speechEnergy = lip.sample();
          return state.speechEnergy;
        }
        if (!state.talking) return null;
        const tNow = performance.now() / 1000;
        const base = 0.35 + 0.4 * Math.abs(Math.sin(tNow * 9));
        const jitter = Math.random() < 0.25 ? 0.25 : 0;
        return Math.min(1, base + jitter);
      });

      state.stageArea = { width: app.screen.width };

      // Pulihkan profil baru dari disk sebelum pengguna dapat mengedit formulir.
      const diskSheet = await fetchSheetFile();
      state.lastSheet = loadCharacterSheet() || diskSheet;
      applyModelConfig(loadModelConfigLocal());
      // Daftar model di drawer menandai model aktif — gambar ulang setelah
      // state.modelPath berubah (hook dipasang wireUI; jalur auto-load boot
      // tidak lewat loadUserModel yang sudah memanggil refreshModels sendiri).
      if (typeof window.__refreshModels === "function") window.__refreshModels();

      console.log("[Live2D] Model loaded:", state.model);
      rememberModel(modelPath);
      window.dispatchEvent(new Event("character:ready"));

      const loaded = state.model;
      startIdle();
      wireInteractions();
      detectModelCapabilities();
      prefetchCdiInfo();
      startIdleMotion();

      loadMotionTaxonomy()
        .then(() => { if (state.model === loaded) initMotionRegistry(notifyPack); })
        // Klip emosi terukur baru tersedia setelah taxonomy dari server —
        // vocabulary supportedEmotions dihitung ulang di sini (detectModel
        // Capabilities berjalan SEBELUM taxonomy datang, jadi daftar klipnya
        // masih kosong di sana).
        .then(() => { if (state.model === loaded) refreshRoleEmotions(); })
        .catch((e) => {
          if (state.model !== loaded) return;
          console.warn("[taxonomy] load error", e);
          initMotionRegistry(notifyPack);
          refreshRoleEmotions();
        });

      refreshUserNoteUI().catch((e) =>
        console.warn("[note] UI refresh failed:", e),
      );

      try {
        refreshConfigForm();
      } catch (e) {
        console.warn("[config] UI refresh failed:", e.message);
      }

      try {
        refreshSheetUI();
      } catch (e) {
        console.warn("[sheet] UI refresh failed:", e.message);
      }
    } catch (err) {
      console.error("[Live2D] Failed to load model:", err);
      if (!state.model) showNoModelState();
      window.showToast?.(__t("sys.errLoadModel", { msg: err.message }), "error");
      window.__refreshModels?.();
    } finally {
      panels.forEach(panel => panel.inert = false);
    }
  }

  function showNoModelState() {
    state.modelPath = "";
    try {
      localStorage.removeItem("live2d_last_model");
      localStorage.removeItem("lumimi.pet.model." + window.__transport.httpBase());
    } catch {}
    window.dispatchEvent(new Event("character:ready"));
    state.lastSheet = state.lastFileSheet = null;
    state.modelConfig = normalizeModelConfig();
    applyStageBackground(state.modelConfig);
    applyCharacterIdentity();
    refreshConfigForm?.();
    const loader = $("#loader");
    if (loader) loader.classList.add("done", "fade-out", "hidden");
    const empty = $("#stage-empty");
    if (empty) empty.classList.remove("hidden");
    console.warn("[model] belum ada model terpasang — empty state ditampilkan");
  }
  function hideNoModelState() {
    const empty = $("#stage-empty");
    if (empty) empty.classList.add("hidden");
  }

  function rememberModel(modelPath) {
    try {
      const seg = String(modelPath).split("/");
      if (seg[0] === "model" && seg[1]) {
        localStorage.setItem("live2d_last_model", characterFolderName());
        localStorage.setItem("lumimi.pet.model." + window.__transport.httpBase(), characterFolderName());
      }
    } catch (e) {
      /* abaikan */
    }
  }

  function startIdle() {
    if (state.idleRAF) cancelAnimationFrame(state.idleRAF);
    state.speechPose = window.LipSync?.SpeechPose ? new window.LipSync.SpeechPose() : null;
    let speakingWeight = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const m = state.model;
      if (!m) {
        state.idleRAF = requestAnimationFrame(tick);
        return;
      }

      state.impulse *= 0.9;
      if (state.impulse < 0.001) state.impulse = 0;
      state.energyBoost *= 0.96;
      if (state.energyBoost < 0.001) state.energyBoost = 0;

      const t = now / 1000;
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const owned = (id) => !state.caps.params || state.caps.params.has(id);
      const liveliness = Math.min(
        2.4,
        (state.talking ? 1 : 0.4) + state.energyBoost,
      );

      // Turunkan ayunan santai secara bertahap agar kepala tidak meloncat
      // saat berganti antara mendengar, bicara, dan jeda antarsegmen.
      speakingWeight += ((state.talking ? 1 : 0) - speakingWeight) * (1 - Math.exp(-dt / 0.2));
      const headXLife = 8 - speakingWeight * 4 + state.impulse * 12;
      const headYLife = 5 - speakingWeight;
      const A1 =
        Math.sin(t * 0.7) * headXLife + Math.sin(t * 1.9) * headXLife * 0.3;
      const A2 =
        Math.sin(t * 0.5 + 1.0) * headYLife +
        Math.sin(t * 2.3) * headYLife * 0.25;
      const E1 = Math.sin(t * 0.35) * 0.35 + Math.sin(t * 1.3 + 0.5) * 0.2;
      const E2 =
        Math.sin(t * 0.45 + 2.0) * 0.22 +
        (state.talking ? Math.sin(t * 3.1) * 0.1 : 0);
      const breath = Math.sin(t * 1.1) * 0.5 + 0.5;
      const tiltLife =
        Math.sin(t * 0.4 + 0.7) * (4 - speakingWeight * 2) + state.impulse * 8;
      const bodyLeanLife = Math.sin(t * 0.6) * 4 + Math.sin(t * 1.4) * 1.5;

      let bAx, bAy, bEx, bEy, bMf, bBx, bBy, bBz;
      // Field ekspresi tambahan (kosakata motion v2). Semua 0 kecuali layer
      // motion (atau aiPose sisa directive) yang membawanya — tanpa sway
      // liveliness supaya alis/senyum tetap kalem saat idle.
      let bAz, bBly, bBry, bBlf, bBrf, bSl, bSr, bMo;
      // Saat layer motion aktif (motionRuntime), POSE DIMILIKI motion:
      // baca langsung aiPose (yang membawa delta motion via applyPoseDelta).
      // Cabang lama hanya punya dua mode (look / aiLock+easing) — di mode
      // normal delta motion diabaikan total, dan di aiLock easing 0.16 tiap
      // frame meredam amplitudo hingga 85% (gerakan cepat sampai terlihat
      // tidak berjalan).
      const motionLayersActive = !!(
        haveMotionSystem &&
        motionRuntime &&
        motionRuntime.isPlaying()
      );
      // Gaze dimiliki framework (CubismLook) — liveliness menyusun offset
      // sway TANPA term gaze (komposisi aditif di atas motion + look).
      if (motionLayersActive) {
        const P = state.aiPose;
        const frozen = !!state.frozen;
        const ft = state.fidgetT + state.fidgetSeed;
        const amp = frozen ? 0 : 0.45 + liveliness * 0.3;
        bAx = (P.ax || 0) + (frozen ? 0 : Math.sin(ft * 0.6) * 2 * amp);
        bAy = (P.ay || 0) + (frozen ? 0 : Math.sin(ft * 0.45) * 1.5 * amp);
        bEx = (P.ex || 0) + (frozen ? 0 : E1 * 0.4);
        bEy = (P.ey || 0) + (frozen ? 0 : E2 * 0.4);
        bMf = P.mouthForm || 0;
        bBx = P.bodyX || 0;
        bBy = P.bodyY || 0;
        bBz = P.bodyZ || 0;
        bAz = P.az || 0;
        bBly = P.browLY || 0;
        bBry = P.browRY || 0;
        bBlf = P.browLF || 0;
        bBrf = P.browRF || 0;
        bSl = P.smileL || 0;
        bSr = P.smileR || 0;
        bMo = P.mouthOpen || 0;
      } else if (!state.aiLock) {
        bAx = A1 * 0.5;
        bAy = A2 * 0.5;
        bEx = E1;
        bEy = E2;
        bMf = 0;
        bBx = bodyLeanLife * 0.4;
        bBy = 0;
        bBz = tiltLife * 0.4;
        bAz = 0;
        bBly = 0;
        bBry = 0;
        bBlf = 0;
        bBrf = 0;
        bSl = 0;
        bSr = 0;
        bMo = 0;
      } else {
        const frozen = !!state.frozen;
        const P = state.aiPose;
        state.fidgetT += dt;
        const ft = state.fidgetT + state.fidgetSeed;
        const amp = frozen ? 0 : 0.57 - 0.35 * speakingWeight + state.energyBoost * 0.3;
        const fx = frozen
          ? 0
          : (Math.sin(ft * 0.6) * 9 + Math.sin(ft * 1.7) * 3) * amp;
        const fy = frozen
          ? 0
          : (Math.sin(ft * 0.45 + 1.3) * 7 + Math.sin(ft * 2.1) * 2.5) * amp;
        bAx = P.ax + fx;
        bAy = P.ay + fy;
        bEx = P.ex + fx * 0.05 + (frozen ? 0 : E1);
        bEy = P.ey + fy * 0.05 + (frozen ? 0 : E2);
        bMf = P.mouthForm;
        bBx =
          P.bodyX +
          (frozen
            ? 0
            : (Math.sin(ft * 0.5) * 5 + Math.sin(ft * 1.1) * 1.5) * amp);
        bBy = P.bodyY;
        bBz =
          P.bodyZ +
          (frozen ? 0 : Math.sin(ft * 0.33 + 0.7) * 5 * amp + tiltLife);
        bAz = P.az || 0;
        bBly = P.browLY || 0;
        bBry = P.browRY || 0;
        bBlf = P.browLF || 0;
        bBrf = P.browRF || 0;
        bSl = P.smileL || 0;
        bSr = P.smileR || 0;
        bMo = P.mouthOpen || 0;
      }

      // Aksen suara mengisi kanal kosong selama gestur percakapan.
      // Klip asli, motion Director, dan preview tetap memegang pose penuh.
      const audio = state.ttsAudio;
      const measured = state.activeLip?.active && audio;
      const energy = measured ? (audio.paused || audio.ended ? 0 : state.speechEnergy) : null;
      const beat = state.speechPose?.step(dt, energy);
      const pose = !state.frozen && (!motionLayersActive || state.stopSpeechGesture) && !state.clipUntil ? beat : null;
      // Gabung sebelum easing agar offset tidak terakumulasi dari frame lalu.
      if (pose) {
        const offset = (role, value) => {
          const id = roleId(role);
          if (!id || (motionLayersActive && (motionRoleIds.has(id) || motionRuntime.packOwner(id)))) return 0;
          return value * refHalfFor(role) * (motionLayersActive ? 0.72 : 1);
        };
        bEx += offset("eyeBallX", pose.gaze);
        bAx += offset("angleX", pose.yaw);
        bAz += offset("angleZ", pose.tilt);
        bAy += offset("angleY", pose.pitch);
        bBx += offset("bodyAngleX", pose.turn);
        bBy += offset("bodyAngleY", pose.rise);
        bBz += offset("bodyAngleZ", pose.roll);
        bBly += offset("browLY", pose.brow);
        bBry += offset("browRY", pose.brow);
      }
      const mGain = MOTION && MOTION.enabled ? MOTION.gain || 1 : 1;
      bAx *= mGain;
      bAy *= mGain;
      bEx *= mGain;
      bEy *= mGain;
      bMf *= mGain;
      bBx *= mGain;
      bBy *= mGain;
      bBz *= mGain;
      bAz *= mGain;
      bBly *= mGain;
      bBry *= mGain;
      bBlf *= mGain;
      bBrf *= mGain;
      bSl *= mGain;
      bSr *= mGain;
      bMo *= mGain;

      const CLIP_IN_MS = 200,
        CLIP_OUT_MS = 350;
      let poseAuthority = 1;
      if (state.clipUntil) {
        const nowMs = performance.now();
        const remain = state.clipUntil - nowMs;
        if (remain > 0) {
          const elapsed = nowMs - (state.clipStartedAt || nowMs);
          poseAuthority = Math.max(0, 1 - elapsed / CLIP_IN_MS);
        } else if (-remain < CLIP_OUT_MS) {
          poseAuthority = Math.min(1, -remain / CLIP_OUT_MS);
        } else {
          state.clipUntil = 0;
          state.clipName = null;
        }
      }

      // Saat layer motion aktif, pose dimiliki motion (lihat cabang di atas)
      // — tulis langsung tanpa lerp supaya amplitudo motion tidak teredam.
      const ease = state.talking ? 0.25 : 0.16;
      const target = (role, vRef) => {
        const id = roleId(role);
        if (!id || !owned(id)) return;
        if (poseAuthority <= 0.001) return;

        const actual = roleClampActual(role, toActual(role, vRef));
        if (motionLayersActive) {
          pokeParam(id, actual, 1);
          return;
        }
        // Di luar aiLock liveliness menulis ADITIF — offset sway
        // ditambahkan di atas motion + gaze framework. Lerp absolut akan
        // mengikis kontribusi gaze framework pada param yang sama.
        // mouthForm tetap SET-lerp (look tak menyentuhnya).
        if (!state.aiLock && role !== "mouthForm") {
          pokeAddParam(id, actual * poseAuthority, 1);
          return;
        }
        const cur = readParam(id);
        pokeParam(id, cur + (actual - cur) * ease * poseAuthority, 1);
      };
      // Penulis deviasi-dari-default: ADITIF (offset dari default model), bukan
      // SET — 0 berarti tak menulis apa pun, jadi blink/lipsync/pose framework
      // tetap pemilik baseline param-nya dan tidak ada akumulasi antar-frame.
      const targetDev = (role, v) => {
        if (!v) return;
        const id = roleId(role);
        if (!id || !owned(id) || poseAuthority <= 0.001) return;
        const offset = devToActual(role, v) - roleDefault(role);
        if (offset) pokeAddParam(id, offset * poseAuthority, 1);
      };
      if (state.caps.hasHead) {
        target("angleX", bAx);
        target("angleY", bAy);
      }
      if (state.caps.hasEyes) {
        target("eyeBallX", clamp(bEx, -1, 1));
        target("eyeBallY", clamp(bEy, -1, 1));
        // Senyum mata = deviasi dari default (targetDev aditif) — bukan SET,
        // supaya blink/pose framework tetap pemilik basenya.
        targetDev("eyeLSmile", clamp(bSl, -1, 1));
        targetDev("eyeRSmile", clamp(bSr, -1, 1));
      }
      if (roleId("mouthForm")) target("mouthForm", clamp(bMf, -1, 1));
      if (roleId("mouthOpenY")) targetDev("mouthOpenY", clamp(bMo, -1, 1));

      // Alis: capability "brow". Sumber: caps.hasBrow (sheet/role map) atau
      // role map langsung — sheet bisa basi, role map selalu dihitung ulang.
      const RI = state.caps.ids || {};
      if (
        state.caps.hasBrow ||
        RI.browLY ||
        RI.browRY ||
        RI.browLForm ||
        RI.browRForm
      ) {
        target("browLY", bBly);
        target("browRY", bBry);
        target("browLForm", bBlf);
        target("browRForm", bBrf);
      }

      if (state.caps.hasBody) {
        target("bodyAngleX", bBx);
        target("bodyAngleY", bBy);
        target("bodyAngleZ", bBz);
        if (roleId("angleZ")) target("angleZ", bAz);
      } else if (roleId("angleZ")) {
        target("angleZ", tiltLife + bAz + (state.aiLock ? bBz * 0.5 : 0));
      }

      // Breath: framework yang menambah napas (aditif, gate
      // hasBreath/frozen/motion-layer lewat setBreathGate).

      if (state.emoCur) {
        const eyeLO = roleId("eyeLOpen"),
          eyeRO = roleId("eyeROpen");
        // Selama bicara, sumbu BUKA mulut milik lipsync (framework menulis
        // dari provider). Template emosi yang membawa mouthOpenY kalau ikut
        // ditulis di sini menimpanya tiap frame (SET setelah framework) →
        // mulut terpaku diam di tengah suara. Bentuk (mouthForm) tetap milik
        // emosi — senyum/sedih tetap terlihat sambil berbicara.
        const mOpenY = roleId("mouthOpenY");
        const mOpenX = roleId("mouthOpenX");
        const lipsyncOwned =
          state.talking ||
          (!!state.ttsAudio &&
            !state.ttsAudio.paused &&
            !state.ttsAudio.ended);
        updateEmotionTargets(owned, eyeLO, eyeRO, lipsyncOwned, mOpenY, mOpenX);
      }

      // Lipsync: framework menulis mulut dari provider (setLipsyncProvider);
      // pembersihan overrides saat bicara selesai tetap jalan di jalur TTS.
      applyOverrides();
      applyRawDrive();
      // Lab Mulut: offset ADD eksperimen — menumpuk di atas lipsync
      // (flush order 900 setelah 450), bukan menimpanya.
      applyMouthLabOffsets();
      // Sinyal selalu-on untuk Character Runtime (Tahap B): saat routing
      // aktif dan runtime ada, umpan speech/lipsync dari state TTS existing
      // lalu tick (R7: expire TTL, resume base, admit antrian). Murah dan
      // di-guard — dipanggil tiap frame.
      if (state.runtimeRouting && state.characterRuntime) {
        try {
          const audio = state.ttsAudio;
          const audioPlaying = !!(audio && !audio.paused && !audio.ended);
          state.characterRuntime.speechActive(
            !!(state.talking || audioPlaying),
          );
          state.characterRuntime.lipsyncActive(
            !!(state.audioLipSync && state.audioLipSync.active && audioPlaying),
          );
          state.characterRuntime.tick();
        } catch (e) {}
      }
      state._tickCount = (state._tickCount || 0) + 1;
      state.idleRAF = requestAnimationFrame(tick);
    };
    state.idleRAF = requestAnimationFrame(tick);
  }

  // ── Perilaku idle: keputusan tertipe, bukan motion acak ─────────────────
  // Dulu idle memutar grup motion ACAK tiap 7 detik (termasuk klip yang bukan
  // idle seperti 'sing'/'scared') sehingga karakter terasa tanpa maksud.
  // Sekarang tiap beberapa detik karakter MEMUTUSKAN satu perilaku mikro lewat
  // role LLM "behavior" (/api/behavior/decide) — tervalidasi ke kemampuan nyata
  // model (Model-Agnostic). Tanpa koneksi role "behavior", server membalas
  // 'settle' dan karakter tenang menghadap user, tidak pernah acak.
  const IDLE_SAFE_VERBS = new Set([
    "neutral",
    "nod",
    "tilt",
    "lookaway",
    "think",
    "sleep",
  ]);

  // Klip yang layak diputar saat idle. HANYA taxonomy dari server (punya
  // confidence + evidence) yang boleh menyumbang; mode name-only tak bisa
  // membedakan idle vs bukan, jadi idle tetap gaze-only supaya klip tak dikenal
  // (default 'neutral' confidence 0.15) tidak diputar sembarangan.
  function idleSafeClips() {
    const T = state.motionTaxonomy;
    if (!T || T.nameOnly || !T.clipMeta) return [];
    const out = [];
    for (const name in T.clipMeta) {
      const m = T.clipMeta[name] || {};
      if (!IDLE_SAFE_VERBS.has(m.verb)) continue;
      if (m.evidence === "no-signal") continue;
      if (typeof m.confidence === "number" && m.confidence < 0.3) continue;
      out.push({ id: name, description: m.verb });
    }
    return out;
  }

  function playIdleClip(id) {
    const T = state.motionTaxonomy;
    const meta = T && T.clipMeta ? T.clipMeta[id] : null;
    if (!meta || !state.model) return false;
    try {
      if (meta.group && typeof meta.index === "number" && meta.index >= 0) {
        state.model.motion(meta.group, meta.index, 1);
      } else {
        state.model.motion(meta.group || id, -1, 1);
      }
    } catch (e) {
      return false;
    }
    const dur =
      (meta.duration && meta.duration > 0 ? meta.duration * 1000 : 2200) + 250;
    state.clipStartedAt = performance.now();
    state.clipUntil = state.clipStartedAt + dur;
    state.clipName = id;
    return true;
  }

  async function decideBehavior() {
    const clips = idleSafeClips();
    const emotions = Object.keys(state.supportedEmotions || {});
    const actions = clips.length
      ? ["settle", "gaze-shift", "micro-fidget", "idle-clip"]
      : ["settle", "gaze-shift", "micro-fidget"];
    const anchor = Math.max(state.lookUserAt || 0, state.lastSpeechAt || 0, state.idleBootAt || 0) || Date.now();
    const body = {
      state: {
        idleMs: Date.now() - anchor,
        lastActionMs: Date.now() - (state.lastIdleActionAt || anchor),
        mood: state.activeEmotion || "normal",
      },
      capabilities: {
        emotions,
        actions,
        gazes: Object.keys(GAZE_INTENTS),
        motions: clips,
      },
      persona: (currentModelConfig() || {}).persona || "",
      characterName: characterName(),
    };
    try {
      const r = await fetch(API + "/api/behavior/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) return { engine: false, decision: null };
      const data = await r.json();
      return {
        engine: !!(data && data.engine),
        decision: (data && data.decision) || null,
      };
    } catch (e) {
      // Server tak terjangkau → perlakukan seperti tanpa mesin: siklus lokal.
      return { engine: false, decision: null };
    }
  }

  // ── Character Runtime produksi (singleton) + routing ────────────────────
  // Satu instance dibagi dua pemakai: jalur produksi (routing keputusan
  // behavior idle) dan Runtime Lab (indikator/inject manual). Bridge di bawah
  // memetakan intent semantik ke eksekutor existing — TIDAK ada penulisan
  // param Live2D langsung di sini. Semua akses di-guard: bundle TS bisa belum
  // termuat (window.__characterRuntime absen → null, jalur legacy tetap jalan).
  function isRuntimeRouting() {
    return !!state.runtimeRouting;
  }

  function runtimeRoutingLoad() {
    try {
      state.runtimeRouting = localStorage.getItem("lumimi_runtime_routing") === "1";
    } catch (e) {
      state.runtimeRouting = false;
    }
  }

  function runtimeRoutingSave(on) {
    state.runtimeRouting = !!on;
    try {
      localStorage.setItem("lumimi_runtime_routing", state.runtimeRouting ? "1" : "0");
    } catch (e) {}
  }

  // Bridge produksi. CATATAN KANAL TUNGGAL: startAction menghentikan motion
  // native yang sedang main (base ikut berhenti) — status base dicatat bridge
  // sendiri dan runtime yang memanggil resumeBase (tidak ada double-resume
  // di sini).
  function makeCharacterBridge() {
    return {
      now() {
        return performance.now();
      },
      startBase(intent) {
        // Rantai fallback: klip emosi cocok → klip idle semantik → klip
        // idle-safe pertama dari taxonomy model.
        let id = playEmotionClip(intent.id);
        if (!id && playIdleClip(intent.id)) id = intent.id;
        if (!id) {
          const safe = idleSafeClips()[0];
          if (safe && playIdleClip(safe.id)) id = safe.id;
        }
        return {
          id: id || intent.id,
          playing: !!id,
          paused: false,
          stopped: false,
        };
      },
      pauseBase(handle) {
        try {
          if (state.model && state.model.stopMotions) state.model.stopMotions();
        } catch (e) {}
        try {
          state.clipUntil = 0; // auto-idle boleh jalan lagi
          state.clipName = null;
        } catch (e) {}
        if (handle) handle.paused = true;
      },
      resumeBase(handle) {
        if (!handle || handle.stopped) return;
        handle.paused = false;
        let id = playEmotionClip(handle.id);
        if (!id && playIdleClip(handle.id)) id = handle.id;
        if (!id) {
          const safe = idleSafeClips()[0];
          if (safe && playIdleClip(safe.id)) id = safe.id;
        }
        if (id) handle.id = id;
      },
      stopBase(handle) {
        try {
          if (state.model && state.model.stopMotions) state.model.stopMotions();
        } catch (e) {}
        try {
          state.clipUntil = 0;
          state.clipName = null;
        } catch (e) {}
        if (handle) {
          handle.paused = false;
          handle.stopped = true;
        }
      },
      startAction(intent) {
        // Satu kanal motion: klip baru menggantikan klip yang sedang main.
        // Rantai: Motion Studio runtime → gesture → klip emosi → klip idle.
        // playGesture void: keberhasilan dideteksi dari perubahan
        // clipName/clipUntil (atau return playMotion).
        const before = state.clipName;
        const until = state.clipUntil;
        let id = null;
        try {
          if (haveMotionSystem && motionRuntime.play(intent.id, { fromLLM: true, priority: 80 }))
            id = intent.id;
        } catch (e) {}
        if (!id) {
          try {
            playGesture(intent.id);
          } catch (e) {}
          if (state.clipName !== before || state.clipUntil > until) id = intent.id;
        }
        if (!id && playEmotionClip(intent.id)) id = intent.id;
        if (!id && playIdleClip(intent.id)) id = intent.id;
        return {
          id: id || intent.id,
          playing: !!id,
          paused: false,
          stopped: false,
        };
      },
      stopAction() {
        try {
          if (state.model && state.model.stopMotions) state.model.stopMotions();
        } catch (e) {}
        try {
          state.clipUntil = 0;
          state.clipName = null;
        } catch (e) {}
        // Tanpa resume — runtime yang memanggil resumeBase.
      },
      setExpression(intent) {
        try {
          if (
            window.__live2dAgent &&
            typeof window.__live2dAgent.setExpression === "function"
          )
            window.__live2dAgent.setExpression(intent.id);
        } catch (e) {}
      },
      clearExpression() {
        try {
          resetEmotion();
        } catch (e) {}
      },
    };
  }

  // Lazy singleton: dibuat sekali dengan bridge produksi, lalu dipakai
  // bersama Runtime Lab (lab memanggil facade ini, bukan create sendiri).
  function getCharacterRuntime() {
    if (state.characterRuntime) return state.characterRuntime;
    if (
      !window.__characterRuntime ||
      typeof window.__characterRuntime.create !== "function"
    )
      return null;
    try {
      const rt = window.__characterRuntime.create();
      rt.attach(makeCharacterBridge());
      state.characterRuntime = rt;
    } catch (e) {
      console.warn(
        "[runtime] gagal membuat Character Runtime:",
        (e && e.message) || e,
      );
      return null;
    }
    return state.characterRuntime;
  }

  function applyBehaviorDecision(d) {
    if (!state.model || !state.idleEnabled || state.aiLock || clipIsPlaying())
      return;
    state.lastIdleActionAt = Date.now();
    // Routing (toggle Runtime Lab): keputusan behavior dinormalkan adapter
    // (behaviorToIntents) → intent semantik → runtime mengarbitrase (R1–R10)
    // → bridge produksi. Fail-safe: error apa pun jatuh ke jalur legacy di
    // bawah, app tetap berperilaku seperti sebelum routing ada.
    if (isRuntimeRouting()) {
      try {
        const factory = window.__characterRuntime;
        const rt = getCharacterRuntime();
        if (rt && factory && typeof factory.behaviorToIntents === "function") {
          const { intents } = factory.behaviorToIntents(d);
          for (const it of intents) {
            try {
              rt.submit(it);
            } catch (e) {}
          }
          return;
        }
      } catch (e) {
        console.warn(
          "[runtime] routing behavior gagal — jatuh ke jalur legacy:",
          (e && e.message) || e,
        );
      }
    }
    const gazeKind = d && d.gaze && GAZE_INTENTS[d.gaze] ? d.gaze : null;
    const hold =
      d && Number.isFinite(d.holdMs) ? clamp(d.holdMs, 800, 8000) : undefined;

    if (d && d.action === "idle-clip") {
      if (d.motion && playIdleClip(d.motion)) return;
      if (playEmotionClip(d.emotion || state.activeEmotion || "normal")) return;
      // Tak ada klip cocok → jatuh ke gaze di bawah.
    }
    if (d && d.action === "settle") {
      setGazeIntent("face-user", { hold: hold || 2500 });
      return;
    }
    // gaze-shift / micro-fidget / fallback → alih pandang yang disengaja.
    setGazeIntent(gazeKind || pickGazeIntent(), hold ? { hold } : undefined);
    if (d && d.action === "micro-fidget")
      state.impulse = Math.min(0.6, (state.impulse || 0) + 0.12);
  }

  // Fallback saat TIDAK ada mesin keputusan (Laya/Jev/koneksi role "behavior"):
  // bergilir PASTI (deterministik, bukan acak) melewati klip idle-safe. Bila
  // model tak punya klip idle-safe (mis. taxonomy name-only), bergilir gaze.
  // Mengembalikan perkiraan durasi tahan (ms) untuk penjadwalan tick berikutnya.
  function cycleIdleFallback() {
    if (!state.model || !state.idleEnabled || state.aiLock || clipIsPlaying())
      return 2500;
    state.lastIdleActionAt = Date.now();
    const clips = idleSafeClips();
    if (clips.length) {
      const i = (state.idleCycleIdx || 0) % clips.length;
      state.idleCycleIdx = i + 1;
      if (playIdleClip(clips[i].id)) {
        const meta =
          (state.motionTaxonomy &&
            state.motionTaxonomy.clipMeta &&
            state.motionTaxonomy.clipMeta[clips[i].id]) ||
          {};
        return meta.duration && meta.duration > 0 ? meta.duration * 1000 : 2500;
      }
    }
    const kinds = Object.keys(GAZE_INTENTS);
    const gi = (state.idleGazeIdx || 0) % kinds.length;
    state.idleGazeIdx = gi + 1;
    setGazeIntent(kinds[gi]);
    return 2500;
  }

  function startIdleMotion() {
    if (state.idleMotionTimer) clearTimeout(state.idleMotionTimer);
    const model = state.model;
    let idleTicks = 0;
    if (!state.idleBootAt) state.idleBootAt = Date.now();
    const tick = async () => {
      state.idleMotionTimer = null;
      let holdMs = 2500;
      if (state.model !== model) return;
      const free = () => state.model === model && state.idleEnabled &&
        !state.speechReserved && !state.aiLock && !state.frozen && !state.talking && !clipIsPlaying() &&
        !motionRuntime?.isPlaying() && !window.voiceInput?.isBusy?.();
      let played = 0;
      if (free() && ++idleTicks % 3 === 0 && window.__modeRuntime?.active === "chat" &&
          motionRegistry?.list().some(a => a.fromPack && a.reaction === "idle")) {
        try {
          if (await window.__agent?.allowIdleReaction?.() && free())
            played = playPackReaction("idle");
        } catch (e) { console.warn("[motion] idle", e); }
      }
      if (played) {
        holdMs = played;
      } else if (free()) {
        const res = await decideBehavior();
        if (free() && res.engine && res.decision) {
          applyBehaviorDecision(res.decision);
          if (Number.isFinite(res.decision.holdMs))
            holdMs = clamp(res.decision.holdMs, 800, 8000);
        } else if (free()) {
          // Tanpa mesin keputusan → siklus motion deterministik.
          holdMs = cycleIdleFallback();
        }
      }
      if (state.model !== model) return; // model diganti selama await
      const rest = 6000 + Math.random() * 7000; // jeda antar-keputusan (jitter)
      state.idleMotionTimer = setTimeout(tick, holdMs + rest);
    };
    // Beri jeda awal supaya taxonomy sempat termuat (loadMotionTaxonomy async);
    // keputusan pertama lalu berjalan dengan pool klip yang sudah siap.
    state.idleMotionTimer = setTimeout(tick, 1500);
  }

  function wireInteractions() {
    const canvas = $("#live2d-canvas");

    if (canvas.__l2dWired) return;
    canvas.__l2dWired = true;

    canvas.addEventListener("mousemove", (e) => {
      if (state.isDragging || !state.model || state.aiLock) return;
      state.lookUserAt = Date.now();
      const m = state.model;

      const eyeLocalX = state.lookFrame.eyeX || m.width / m.scale.x / 2;
      const eyeLocalY = state.lookFrame.eyeY || (m.height / m.scale.y) * 0.22;
      const eye = m.toGlobal({ x: eyeLocalX, y: eyeLocalY });
      const W = app.screen.width,
        H = app.screen.height;

      const MARGIN = 0.15;
      const refX = clamp(eye.x, W * MARGIN, W * (1 - MARGIN));
      const refY = clamp(eye.y, H * MARGIN, H * (1 - MARGIN));

      const upRoom = Math.max(1, refY);
      const downRoom = Math.max(1, H - refY);
      const leftRoom = Math.max(1, refX);
      const rightRoom = Math.max(1, W - refX);

      // Posisi mata memakai ruang panggung; pointer memakai ruang viewport.
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const rawY = (e.clientY - rect.top) * H / rect.height - refY;
      const rawX = (e.clientX - rect.left) * W / rect.width - refX;

      const ny = clamp(-rawY / (rawY < 0 ? upRoom : downRoom), -1, 1);
      const nx = clamp(rawX / (rawX < 0 ? leftRoom : rightRoom), -1, 1);

      // Target gaze diteruskan ke framework (CubismTargetPoint — easing
      // wajah resmi); framework look menggerakkan semua sendi gaze.
      window.__live2dView.setLookTarget(nx, ny);
    });

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    function applyZoomAround(cursor) {
      const m = state.model;
      if (!m) return;
      const cur = m.scale.x;
      const zoomTarget = state._zoomTarget;
      if (!Number.isFinite(zoomTarget)) return;
      const next = cur + (zoomTarget - cur) * 0.25;
      if (Math.abs(zoomTarget - next) < Math.max(0.001, zoomTarget * 0.001)) {
        setScaleAroundPoint(zoomTarget, cursor);
        state._zoomTarget = null;
        return;
      }
      setScaleAroundPoint(next, cursor);
    }
    function setScaleAroundPoint(newScale, cursor) {
      const m = state.model;
      if (!m) return;
      const clamped = Math.max(0.05, Math.min(8, newScale));
      const curW = m.width,
        curH = m.height;

      const wx = cursor ? cursor.x : m.x + curW / 2;
      const wy = cursor ? cursor.y : m.y + curH / 2;
      let local =
        cursor && m.toLocal
          ? m.toLocal({ x: cursor.x, y: cursor.y })
          : null;

      if (
        local &&
        (!Number.isFinite(local.x) ||
          !Number.isFinite(local.y) ||
          Math.abs(local.x) > 1e7 ||
          Math.abs(local.y) > 1e7)
      )
        local = null;
      m.scale.set(clamped);
      if (local) {
        m.x = wx - local.x * clamped;
        m.y = wy - local.y * clamped;
      } else {
        const curW = m.texture ? m.texture.width * clamped : m.width;
        const curH = m.texture ? m.texture.height * clamped : m.height;
        m.x = wx - curW / 2;
        m.y = wy - curH / 2;
      }

      if (
        !Number.isFinite(m.x) ||
        !Number.isFinite(m.y) ||
        Math.abs(m.x) > 1e6 ||
        Math.abs(m.y) > 1e6
      ) {
        frameModel("reset");
        return;
      }
      state.scale = clamped;
      state.basePos.x = m.x;
      state.basePos.y = m.y;
      if ($("#sl-scale")) {
        $("#sl-scale").value = clamped.toFixed(2);
        $("#val-scale").textContent = clamped.toFixed(2);
      }
    }

    let zoomRafId = null;
    let zoomWatchdogId = null;

    const ZOOM_BUCKET_MAX = 0.25;
    const ZOOM_REFILL_PER_MS = 0.0009;
    let zoomBucket = ZOOM_BUCKET_MAX;
    let zoomLastAt = 0;
    function zoomTick() {
      zoomRafId = null;
      if (zoomWatchdogId != null) {
        clearTimeout(zoomWatchdogId);
        zoomWatchdogId = null;
      }
      if (state._zoomTarget == null || !state.model) return;
      applyZoomAround(state._zoomCursor || null);
      scheduleZoomTick();
    }
    function scheduleZoomTick() {
      if (zoomRafId == null) zoomRafId = requestAnimationFrame(zoomTick);
      if (zoomWatchdogId == null) {
        zoomWatchdogId = setTimeout(() => {
          zoomWatchdogId = null;
          zoomTick();
        }, 250);
      }
    }
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!state.model) return;

        const dy =
          e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
        const cur = state.model.scale.x;

        const now = performance.now();
        if (zoomLastAt)
          zoomBucket = Math.min(
            ZOOM_BUCKET_MAX,
            zoomBucket + (now - zoomLastAt) * ZOOM_REFILL_PER_MS,
          );
        zoomLastAt = now;
        const factor = Math.pow(1.0012, -dy);
        const allow = Math.min(Math.abs(Math.log(factor)), zoomBucket);
        zoomBucket -= allow;
        const step = factor > 1 ? Math.exp(allow) : Math.exp(-allow);
        let target =
          (state._zoomTarget != null ? state._zoomTarget : cur) * step;
        state._zoomTarget = Math.max(0.05, Math.min(8, target));
        scheduleZoomTick();
        const rect = canvas.getBoundingClientRect();
        state._zoomCursor = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        };
        if (state._showFullBtn) state._showFullBtn();
      },
      { passive: false },
    );

    canvas.addEventListener("dblclick", () => {
      if (!state.model) return;
      state.model.rotation = 0;
      state.look.tax = state.look.tay = state.look.tex = state.look.tey = 0;
      state.look.bx = state.look.by = state.look.tbx = state.look.tby = 0;
      state.look.ax = state.look.ay = state.look.ex = state.look.ey = 0;
      // Reset juga target gaze framework.
      window.__live2dView.setLookTarget(0, 0);
      frameModel("reset");
    });
  }

  function onPointerDown(e) {
    if (!state.model) return;
    state.isDragging = true;
    state.dragTarget = state.model;
    state.dragOffset.x = e.clientX - state.model.x;
    state.dragOffset.y = e.clientY - state.model.y;
    $("#live2d-canvas").style.cursor = "grabbing";
    if (state._showFullBtn) state._showFullBtn();
  }

  function onPointerMove(e) {
    if (!state.isDragging || !state.dragTarget || !state.model) return;
    state.model.x = e.clientX - state.dragOffset.x;
    state.model.y = e.clientY - state.dragOffset.y;

    state.basePos.x = state.model.x;
    state.basePos.y = state.model.y;
  }

  function onPointerUp() {
    state.isDragging = false;
    state.dragTarget = null;
    $("#live2d-canvas").style.cursor = "grab";
  }

  function setScaleAroundCenter(newScale) {
    const m = state.model;
    if (!m) return;
    const clamped = Math.max(0.05, Math.min(8, newScale));
    const cx = m.x + (m.width * m.scale.x) / 2,
      cy = m.y + (m.height * m.scale.y) / 2;
    m.scale.set(clamped);
    const nw = m.width * clamped,
      nh = m.height * clamped;
    m.x = cx - nw / 2;
    m.y = cy - nh / 2;
    state.scale = clamped;
    state.basePos.x = m.x;
    state.basePos.y = m.y;
    if ($("#sl-scale")) {
      $("#sl-scale").value = clamped.toFixed(2);
      $("#val-scale").textContent = clamped.toFixed(2);
    }
  }

  function frameModel(mode) {
    if (!state.model) return;
    const m = state.model;
    const W = app.screen.width,
      H = app.screen.height;
    // Panel kontrol kini drawer kanan — panggung selalu lebar penuh.
    const stageW = W;

    const validSize = (w, h) =>
      Number.isFinite(w) && Number.isFinite(h) && w > 1 && h > 1;
    let b = m.getBounds();
    let natW = b.width / m.scale.x,
      natH = b.height / m.scale.y;
    if (!validSize(natW, natH)) {
      natW = state.natW;
      natH = state.natH;
      if (!validSize(natW, natH)) return;
    }

    // Rumus framing dipindah ke TS murni (engine/framing.ts — port "port
    // saat disentuh"): upper/full hanya fungsi TINGGI stage, jadi panel kiri
    // diperkecil → karakter tetap sama besar (pan/crop), bukan mengecil.
    // Fallback inline = rumus lama untuk degrade manis bila bundle belum ada.
    const f =
      window.__framing && window.__framing.computeFrame
        ? window.__framing.computeFrame(
            natW,
            natH,
            W,
            H,
            mode === "reset" ? "fit" : mode,
          )
        : null;
    let scale;
    if (f && Number.isFinite(f.scale) && f.scale > 0) {
      scale = f.scale;
    } else if (mode === "full") {
      scale = (H * 0.82) / natH;
    } else if (mode === "upper") {
      scale = Math.min(stageW / natW, H / natH) * 1.05;
    } else {
      scale = Math.min(stageW / natW, H / natH) * 0.9;
    }
    if (!Number.isFinite(scale) || scale <= 0) return;
    m.scale.set(scale);

    state.natW = natW;
    state.natH = natH;

    if (f && Number.isFinite(f.x) && Number.isFinite(f.y)) {
      m.x = f.x;
      m.y = f.y;
    } else {
      b = m.getBounds();
      const bw = validSize(b.width, b.height) ? b.width : natW * scale;
      const bh = validSize(b.width, b.height) ? b.height : natH * scale;
      const ax = stageW / 2;
      m.x = ax - bw / 2;
      m.y = (H - bh) / 2;
    }
    state.basePos.x = m.x;
    state.basePos.y = m.y;
    state.scale = scale;
    if ($("#sl-scale")) {
      $("#sl-scale").value = scale.toFixed(2);
      $("#val-scale").textContent = scale.toFixed(2);
    }
  }

  // Tabel role hidup di src/client/engine/role-mapping.ts (sumber kebenaran
  // tunggal, di-bundle ke window.__roleMapping). Duplikat di guard legacy
  // sudah dikonversi ke bun test — tidak ada lagi "keep in sync" manual.
  const RM =
    typeof window !== "undefined" ? window.__roleMapping : null;
  const ROLE_KEYWORDS = RM ? RM.ROLE_KEYWORDS : {};

  function getOfficialGroups(m) {
    const out = { eyeBlinkIds: [], lipSyncIds: [] };
    if (!m || !m.internalModel) return out;
    const im = m.internalModel;
    try {
      if (Array.isArray(im.eyeBlinkIds) && im.eyeBlinkIds.length)
        out.eyeBlinkIds = im.eyeBlinkIds.slice();
      else if (
        im.settings &&
        typeof im.settings.getEyeBlinkParameters === "function"
      ) {
        out.eyeBlinkIds = im.settings.getEyeBlinkParameters() || [];
      }
    } catch (e) {}
    try {
      if (Array.isArray(im.lipSyncIds) && im.lipSyncIds.length)
        out.lipSyncIds = im.lipSyncIds.slice();
      else if (
        im.settings &&
        typeof im.settings.getLipSyncParameters === "function"
      ) {
        out.lipSyncIds = im.settings.getLipSyncParameters() || [];
      }
    } catch (e) {}
    return out;
  }

  const GROUP_PATTERNS = RM ? RM.GROUP_PATTERNS : {};

  function pickFromGroup(list, patterns) {
    if (RM) return RM.pickFromGroup(list, patterns);
    if (!Array.isArray(list) || !list.length) return null;
    for (const re of patterns) {
      const hit = list.find((id) => typeof id === "string" && re.test(id));
      if (hit) return hit;
    }
    return null;
  }

  function mapRoles(paramSet, official, overrides) {
    if (RM) return RM.mapRoles(paramSet, official, overrides);
    // Fallback lengkap bila bundle belum termuat (test harness vm tanpa
    // bundle) — logika sama, tapi sumber kebenaran tetap modul TS.
    const ids = {};
    if (!paramSet || !paramSet.size) return ids;
    const list = Array.from(paramSet).map((id) => id.toLowerCase());
    const lowerToReal = {};
    Array.from(paramSet).forEach((id, i) => {
      lowerToReal[list[i]] = id;
    });
    for (const role in ROLE_KEYWORDS) {
      // Tier 0: override user (sheet probeApprovals) — paramId wajib dimiliki model.
      const ov = overrides && overrides[role];
      if (ov && paramSet.has(ov)) {
        ids[role] = ov;
        continue;
      }
      if (official && GROUP_PATTERNS[role]) {
        const pool =
          role === "mouthOpenY" ? official.lipSyncIds : official.eyeBlinkIds;

        const owned = (pool || []).filter((id) => paramSet.has(id));
        const picked = pickFromGroup(owned, GROUP_PATTERNS[role]);
        if (picked) {
          ids[role] = picked;
          continue;
        }

        if (owned.length === 1) {
          ids[role] = owned[0];
          continue;
        }
      }

      const canonical = "Param" + role.charAt(0).toUpperCase() + role.slice(1);
      if (paramSet.has(canonical)) {
        ids[role] = canonical;
        continue;
      }

      let foundLower = null;
      for (const kw of ROLE_KEYWORDS[role]) {
        const lk = kw.toLowerCase();
        const hit = list.find((x) => x.includes(lk));
        if (hit) {
          foundLower = hit;
          break;
        }
      }
      if (foundLower) ids[role] = lowerToReal[foundLower];
    }

    if (ids.mouthOpenY && ids.mouthOpenY === ids.mouthForm) {
      const alt = Array.from(paramSet).find(
        (id) =>
          /open/i.test(id) && /mouth|口|嘴/i.test(id) && id !== ids.mouthForm,
      );
      if (alt) ids.mouthOpenY = alt;
      else delete ids.mouthOpenY;
      console.warn(
        "[roles] mouthOpenY aliased onto mouthForm; resolved to",
        ids.mouthOpenY || "(none)",
      );
    }
    return ids;
  }

  const roleId = (role) =>
    (state.caps && state.caps.ids && state.caps.ids[role]) || null;

  const REF_HALF = RM ? RM.REF_HALF : 30;

  const DEGREE_ROLES = RM
    ? RM.DEGREE_ROLES
    : new Set([
        "angleX",
        "angleY",
        "angleZ",
        "bodyAngleX",
        "bodyAngleY",
        "bodyAngleZ",
      ]);
  const refHalfFor = (role) =>
    RM ? RM.refHalfFor(role) : DEGREE_ROLES.has(role) ? REF_HALF : 1;
  function roleRange(role) {
    const id = roleId(role);
    if (!id || !state.paramRange || !state.paramRange[id]) return null;
    return state.paramRange[id];
  }

  function toActual(role, vRef) {
    const RH = refHalfFor(role);
    const r = roleRange(role);
    if (RM) return RM.toActual(role, vRef, r);
    if (!r) return clamp(vRef, -RH, RH);
    const mid = (r.max + r.min) / 2,
      half = (r.max - r.min) / 2;
    return mid + (vRef / RH) * (half || RH);
  }

  // Deviasi-dari-default (0 = pose istirahat milik model, +1 = max, −1 = min)
  // → nilai absolut. Untuk role "efek" (senyum mata, buka mulut) yang 0-nya
  // WAJIB default milik model, bukan midpoint range.
  function devToActual(role, v) {
    const r = roleRange(role);
    if (RM) return RM.devToActual(role, v, r);
    if (!r) return clamp(v, -1, 1);
    const def = roleDefault(role);
    const span = v >= 0 ? r.max - def : def - r.min;
    return def + v * (span || 0);
  }

  function roleClampActual(role, v) {
    const r = roleRange(role);
    if (RM) return RM.roleClampActual(role, v, r);
    if (!r) return clamp(v, -42, 42);
    return clamp(v, r.min, r.max);
  }

  function pokeRoleNorm(role, t) {
    const id = roleId(role);
    if (!id) return false;
    const r = roleRange(role);
    const v = RM ? RM.normToRange(t, r) : r ? r.min + clamp(t, 0, 1) * (r.max - r.min) : clamp(t, 0, 1);
    pokeParam(id, v, 1);
    return true;
  }
  function pokeRoleRef(role, vRef) {
    const id = roleId(role);
    if (!id) return false;
    pokeParam(id, roleClampActual(role, toActual(role, vRef)), 1);
    return true;
  }

  function roleDefault(role) {
    const r = roleRange(role);
    if (RM) return RM.roleDefaultOf(r);
    if (r && typeof r.def === "number") return r.def;
    return 0;
  }

  const NORM_TEMPLATE_ROLES = new Set(["mouthOpenY", "mouthOpenX", "breath"]);
  const EMOTION_ROLE_TEMPLATES = {
    senang: {
      mouthForm: 0.9,
      eyeLSmile: 0.8,
      eyeRSmile: 0.8,
      browLForm: 0.4,
      browRForm: 0.4,
      mouthOpenY: 0.35,
      angleZ: 4,
    },
    tersenyum: { mouthForm: 0.6, eyeLSmile: 0.5, eyeRSmile: 0.5, angleZ: 3 },
    sedih: {
      mouthForm: -0.8,
      browLForm: -0.7,
      browRForm: -0.7,
      browLY: -0.5,
      browRY: -0.5,
      eyeBallY: -0.4,
      angleY: -6,
    },
    malu: {
      mouthForm: 0.3,
      eyeLSmile: 0.4,
      eyeRSmile: 0.4,
      eyeBallX: -0.5,
      browLY: -0.2,
      browRY: -0.2,
      angleZ: 6,
    },
    kaget: {
      mouthOpenY: 0.8,
      browLY: 0.7,
      browRY: 0.7,
      browLForm: 0.3,
      browRForm: 0.3,
      eyeBallY: 0.2,
      angleY: 5,
    },
    kesal: {
      mouthForm: -0.6,
      browLForm: -0.9,
      browRForm: -0.9,
      browLAngle: -0.6,
      browRAngle: -0.6,
      eyeBallX: 0.3,
      angleZ: -3,
    },
    bingung: {
      angleZ: 9,
      browLY: 0.4,
      browRY: -0.3,
      browLForm: 0.2,
      mouthForm: -0.2,
      eyeBallX: 0.5,
    },
  };

  const EMOTION_MIN_ROLES = 2;

  function emotionActualFor(role, v) {
    const r = roleRange(role);
    if (NORM_TEMPLATE_ROLES.has(role)) {
      const t = clamp(v, 0, 1);
      return RM ? RM.normToRange(t, r) : r ? r.min + t * (r.max - r.min) : t;
    }
    const RH = refHalfFor(role);
    return r ? roleClampActual(role, toActual(role, v)) : clamp(v, -RH, RH);
  }

  function buildRoleEmotions() {
    const out = {};
    if (!state.caps || !state.caps.ids) return out;
    for (const emo in EMOTION_ROLE_TEMPLATES) {
      const tpl = EMOTION_ROLE_TEMPLATES[emo];
      const vals = {};
      let resolved = 0;
      for (const role in tpl) {
        const id = roleId(role);
        if (!id) continue;
        if (state.caps.params && !state.caps.params.has(id)) continue;

        if (vals[id] !== undefined) continue;
        vals[id] = emotionActualFor(role, tpl[role]);
        resolved++;
      }
      if (resolved < EMOTION_MIN_ROLES) continue;
      out[emo] = vals;
    }
    return out;
  }

  function refreshRoleEmotions() {
    // HARDcode emosi (EMOTION_ROLE_TEMPLATES) TIDAK BOLEH masuk
    // supportedEmotions bila model punya ekspresi/emote sendiri (.exp3, klip
    // emosi) — ekspresi asli karaktermu harus menang, sintetis paling akhir.
    // supportedEmotions kini HANYA berisi emosi milik model:
    //   - klip emosi terukur (nilai null → applyExpression memainkan klip),
    //   - preset emosi user (ditambahkan projectEmotionPresets setelah sheet
    //     dibaca — jangan dibaca di sini: lastSheet bisa basi saat ganti model).
    // Template sintetis tetap dibangun ke state.roleEmotions sebagai FALLBACK
    // terakhir untuk model yang tidak punya apa-apa sendiri.
    state.roleEmotions = buildRoleEmotions();
    state.supportedEmotions = {};
    const T = state.motionTaxonomy;
    if (T && T.byVerb && typeof MotionTaxonomy !== "undefined") {
      const EV = MotionTaxonomy.EMOTION_VERBS || {};
      for (const emo of Object.keys(EV)) {
        if (emo === "normal") continue;
        if (EV[emo].some((v) => (T.byVerb[v] || []).length > 0))
          state.supportedEmotions[emo] = null;
      }
    }
    console.log(
      "[emotion] model-own emotion vocabulary (exp3 di modelExpressions, klip:",
      Object.keys(state.supportedEmotions).join(", ") ||
        "(tidak ada — sintetis hardcode jadi fallback)",
    );
    return state.supportedEmotions;
  }

  function setEmotionTargets(preset, intensity) {
    if (!state.model) return;

    const k =
      intensity === undefined || intensity === null
        ? 1
        : clamp(Number(intensity) || 0, 0, 1.5);
    const has = (id) => !state.caps.params || state.caps.params.has(id);
    const defOf = (id) => {
      const r = state.paramRange && state.paramRange[id];
      return r && typeof r.def === "number" ? r.def : 0;
    };
    const next = {};
    for (const id in preset || {}) {
      if (!id || !has(id)) continue;
      let v = Number(preset[id]);
      if (!Number.isFinite(v)) continue;
      const d = defOf(id);
      v = d + (v - d) * k;
      const r = state.paramRange && state.paramRange[id];
      if (r && typeof r.min === "number" && typeof r.max === "number")
        v = clamp(v, r.min, r.max);
      next[id] = v;
    }

    for (const id in state.emoTarget) {
      if (next[id] !== undefined) continue;
      // null = pulang lalu lepas. Angka default eksplisit tetap sah sebagai
      // target preset aktif, jadi jangan menebak pelepasan dari nilainya.
      next[id] = null;
    }
    for (const id in next) {
      if (state.emoCur[id] === undefined) state.emoCur[id] = readParam(id);
    }
    state.emoTarget = next;
  }

  function updateEmotionTargets(owned, eyeLO, eyeRO, lipsyncOwned, mOpenY, mOpenX) {
    for (const id in state.emoTarget) {
      const release = state.emoTarget[id] === null;
      const range = state.paramRange?.[id];
      const target = release ? (range?.def ?? 0) : state.emoTarget[id];
      const current = state.emoCur[id] ?? readParam(id);
      const value = current + (target - current) * 0.12;
      const span = range ? range.max - range.min : 1;
      if (release && Math.abs(value - target) <= (span || 1) * 0.001) {
        delete state.emoTarget[id];
        delete state.emoCur[id];
        continue;
      }
      state.emoCur[id] = value;
      // Lanjutkan transisi di latar tanpa menimpa kedip, lipsync, atau
      // keyframe gerak (termasuk saat lintasannya melewati nol).
      if (id === eyeLO || id === eyeRO || motionRoleIds.has(id)) continue;
      if (lipsyncOwned && (id === mOpenY || id === mOpenX)) continue;
      if (owned(id)) pokeParam(id, value, 1);
    }
  }

  function resetEmotion() {
    const mgr =
      state.model &&
      state.model.internalModel &&
      state.model.internalModel.motionManager &&
      state.model.internalModel.motionManager.expressionManager;
    if (mgr && typeof mgr.resetExpression === "function") mgr.resetExpression();
    setEmotionTargets({});
  }

  function detectModelCapabilities() {
    const m = state.model;
    if (!m) return;
    const cm = coreModel();
    console.log("[cap] coreModel?", !!cm, "internalModel?", !!m.internalModel);
    if (m.internalModel)
      console.log(
        "[cap] internalModel keys:",
        Object.keys(m.internalModel).join(","),
      );

    let paramIds = [];

    try {
      if (typeof m.getParameterIds === "function")
        paramIds = m.getParameterIds() || [];
      if (paramIds.length) state.capProbe = "pixi-api";
    } catch (e) {}

    if (!paramIds.length && cm) {
      try {
        const gm = cm.getModel && cm.getModel();
        const ids = gm && gm.parameters && gm.parameters.ids;
        if (ids && ids.length) {
          paramIds = Array.prototype.slice.call(ids);
          state.capProbe = "core-ids";
        }
      } catch (e) {}
    }

    // Semua jalur resmi habis — blok di bawah menyelam ke private field
    // framework yang bisa berubah kapan saja. Kalau peringatan ini muncul,
    // framework baru saja di-update dan pencarian param perlu disesuaikan.
    if (!paramIds.length)
      console.warn(
        "[cap] jalur resmi parameter habis — menyelam ke private field framework (fallback dalam, rapuh)",
      );

    if (!paramIds.length && cm) {
      try {
        const gm = cm.getModel && cm.getModel();
        if (gm && typeof gm.getParameterIds === "function")
          paramIds = gm.getParameterIds() || [];
        if (paramIds.length) state.capProbe = "core-getParameterIds";
      } catch (e) {}
    }

    if (!paramIds.length && cm) {
      try {
        const gm = cm.getModel && cm.getModel();
        const src = gm || cm;
        if (
          typeof src.getParameterCount === "function" &&
          typeof src.getParameterId === "function"
        ) {
          const n = src.getParameterCount();
          for (let i = 0; i < n; i++) {
            const id = src.getParameterId(i);
            if (id) paramIds.push(id);
          }
        }
      } catch (e) {}
    }

    if (
      !paramIds.length &&
      m.internalModel &&
      Array.isArray(m.internalModel.parameters)
    ) {
      try {
        paramIds = m.internalModel.parameters.map((p) => p.id).filter(Boolean);
      } catch (e) {}
    }

    if (!paramIds.length && cm) {
      try {
        const gm = cm.getModel && cm.getModel();

        if (gm && Array.isArray(gm._parameterIds) && gm._parameterIds.length) {
          paramIds = gm._parameterIds.slice();
        } else if (
          gm &&
          gm._model &&
          gm._model.parameters &&
          Array.isArray(gm._model.parameters.ids)
        ) {
          paramIds = gm._model.parameters.ids.slice();
        }
      } catch (e) {}
    }

    if (!paramIds.length && cm) {
      try {
        const gm = cm.getModel && cm.getModel();
        if (gm) {
          for (const key of ["_parameterIds", "parameterIds"]) {
            if (Array.isArray(gm[key]) && gm[key].length) {
              paramIds = gm[key].slice();
              break;
            }
          }

          if (!paramIds.length) {
            for (const key of ["_parameterIds", "parameterIds"]) {
              if (Array.isArray(cm[key]) && cm[key].length) {
                paramIds = cm[key].slice();
                break;
              }
            }
          }
        }
      } catch (e) {}
    }

    console.log(
      "[cap] paramIds found:",
      paramIds.length,
      "→",
      JSON.stringify(paramIds).slice(0, 400),
    );
    state.modelParams = new Set(paramIds);

    state.caps.ids = { ...mapRoles(state.modelParams, getOfficialGroups(m)), ...m.physicsRoles };
    const R = state.caps.ids;
    state.caps.hasHead = !!(R.angleX || R.angleY);
    state.caps.hasEyes = !!(
      R.eyeBallX ||
      R.eyeBallY ||
      R.eyeLOpen ||
      R.eyeROpen
    );
    state.caps.hasMouth = !!(R.mouthOpenY || R.mouthForm);
    state.caps.hasBody = !!(R.bodyAngleX || R.bodyAngleY || R.bodyAngleZ);
    state.caps.hasBrow = !!(
      R.browLForm ||
      R.browRForm ||
      R.browLY ||
      R.browRY
    );
    state.hasBreath = !!R.breath;
    console.log("[cap] role ids:", JSON.stringify(R));

    try {
      const cm = coreModel();
      const gm = cm && cm.getModel ? cm.getModel() : cm;
      if (gm && typeof gm.getParameterCount === "function") {
        const n = gm.getParameterCount();
        for (let i = 0; i < n; i++) {
          const pid = gm.getParameterId(i);
          if (!pid) continue;
          let lo, hi, def;
          try {
            lo = gm.getParameterMinimumValue(i);
            hi = gm.getParameterMaximumValue(i);
            def = gm.getParameterDefaultValue(i);
          } catch (e) {
            continue;
          }
          if (typeof lo !== "number" || typeof hi !== "number") continue;
          state.paramRange[pid] = {
            min: lo,
            max: hi,
            def: typeof def === "number" ? def : (lo + hi) / 2,
          };
        }
        console.log(
          "[cap] paramRange populated:",
          Object.keys(state.paramRange).length,
        );
      }
    } catch (e) {
      console.warn("[cap] paramRange read failed", e.message);
    }

    // Adapter legacy tipis; bundle TS wajib tersedia sebelum engine legacy.
    if (!window.__nativeExpressions) {
      throw new Error("TS core __nativeExpressions belum terpasang — jalankan bun run build");
    }
    state.modelExpressions = window.__nativeExpressions.collect(m);

    state.emotionMode = state.modelExpressions.length ? "native" : "synthetic";

    refreshRoleEmotions();

    console.log(
      "[Live2D] capabilities:",
      JSON.stringify({
        mode: state.emotionMode,
        paramCount: state.modelParams.size,
        sampleParams: Array.from(state.modelParams).slice(0, 60),
        nativeExpr: state.modelExpressions,
        universalEmotions: Object.keys(state.roleEmotions || {}),
      }),
    );
  }

  function cdiGroupTitle(gid) {
    if (!(state.cdiInfo && state.cdiInfo.groups.has(gid))) return gid;
    const members = state.cdiInfo.groups.get(gid) || [];
    const named = members
      .map((id) => {
        const info = state.cdiInfo.byId.get(id);
        return info && info.label;
      })
      .filter(Boolean);
    return named.length
      ? 'Rig: ' + named[0] + (named.length > 1 ? ' +' + (named.length - 1) : '')
      : gid;
  }

  function prefetchCdiInfo() {
    const modelPath = String(state.modelPath || "");
    const dir = modelPath.split("/").slice(0, -1).join("/");
    if (!dir) return;

    fetch(API + "/" + modelPath)
      .then((r) => (r.ok ? r.json() : null))
      .then((m3) => {
        const cdiRel = m3 && m3.FileReferences && m3.FileReferences.DisplayInfo;
        if (!cdiRel) return null;
        return fetch(API + "/" + dir + "/" + cdiRel).then((r) =>
          r.ok ? r.json() : null,
        );
      })
      .then((cdi) => {
        if (modelPath !== state.modelPath) return;
        if (!cdi || !Array.isArray(cdi.Parameters)) return;
        const byId = new Map();
        const groups = new Map();
        for (const p of cdi.Parameters) {
          if (!p || !p.Id) continue;
          byId.set(p.Id, {
            label: String(p.Name || "").trim(),
            group: String(p.GroupId || "").trim(),
          });
          if (p.GroupId) {
            if (!groups.has(p.GroupId)) groups.set(p.GroupId, []);
            groups.get(p.GroupId).push(p.Id);
          }
        }
        state.cdiInfo = { byId, groups };

        const sheet = state.lastSheet;
        if (sheet && Array.isArray(sheet.params)) {
          let changed = false;
          for (const p of sheet.params) {
            const info = byId.get(p && p.id);
            if (!info) continue;
            if (info.label && p.label !== info.label) { p.label = info.label; changed = true; }
            if (info.group && p.group !== cdiGroupTitle(info.group)) {
              p.group = cdiGroupTitle(info.group);
              changed = true;
            }
          }
          if (changed) {
            if (window.__pnRefreshIfOpen) window.__pnRefreshIfOpen();
          }
        }
      })
      .catch(() => {});
  }

  async function applyExpression(name, intensity, deferClip = false) {
    if (!state.model) return;

    if (name === "normal" || name === "default") {
      state.activeEmotion = "normal";
      state.activeProperty = "default";
      resetEmotion();
      $$(".expr-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.expr === "normal"),
      );
      console.log("[Live2D] Expression reset -> normal");
      return;
    }

    if (!state.supportedEmotions.hasOwnProperty(name)) {
      const propPreset =
        findPreset(name, "properti") || findPreset(name, "aksesoris");
      if (propPreset) {
        if (state.activeProperty === name && intensity === undefined) {
          state.activeProperty = "default";
          resetEmotion();
          $$(".expr-btn").forEach((b) =>
            b.classList.toggle("active", b.dataset.expr === "normal"),
          );
          console.log("[Live2D] Property preset toggled off ->", name);
          return;
        }
        const ok = applyPreset(propPreset, propPreset.category);
        if (ok) {
          state.activeProperty = name;
          $$(".expr-btn").forEach((b) =>
            b.classList.toggle("active", b.dataset.expr === name),
          );
          console.log(
            "[Live2D] Property preset ->",
            name,
            "(" + propPreset.source + ")",
          );
          return;
        }

        console.warn(
          "[Live2D] Property preset had no valid target for this model:",
          name,
        );
      }
    }

    // ── URUTAN PRIORITAS EKSPRESI (yang punya model menang, hardcode akhir) ──
    // 1) Preset emosi USER (sheet) — aturan sheet: user > segalanya.
    // 2) Ekspresi bawaan model (.exp3) — pencocokan case-insensitive.
    // 3) Klip emosi model (terukur dari disk lewat MotionTaxonomy).
    // 4) Template sintetis role-space (state.roleEmotions) — HANYA untuk
    //    model yang tidak punya apa-apa sendiri. Dulu langkah 4 ini menimpa
    //    .exp3 model karena supportedEmotions diisi hardcode — itu yang
    //    bikin ekspresi asli karakter tidak pernah kepakai.
    const userEntry = state.supportedEmotions[name];
    if (userEntry && typeof userEntry === "object") {
      if (state.activeEmotion === name && intensity === undefined) {
        state.activeEmotion = "normal";
        state.activeProperty = "default";
        resetEmotion();
        $$(".expr-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.expr === "normal"),
        );
        return;
      }
      state.activeEmotion = name;
      state.activeProperty = "default";
      setEmotionTargets(userEntry, intensity);
      if (!deferClip) playEmotionClip(name);
      $$(".expr-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.expr === name),
      );
      console.log("[Live2D] User emotion preset ->", name, "intensity:", intensity);
      return;
    }

    const nativeName = (state.modelExpressions || []).find(
      (n) => String(n).toLowerCase() === String(name).toLowerCase(),
    );
    if (nativeName) {
      if (intensity === undefined && (state.activeEmotion === name || state.activeProperty === name)) {
        state.activeEmotion = "normal";
        state.activeProperty = "default";
        resetEmotion();
        $$(".expr-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.expr === "normal"),
        );
        return;
      }
      state.activeEmotion = name;
      state.activeProperty = "default";
      resetEmotion();
      try {
        await state.model.expression(nativeName);
        $$(".expr-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.expr === name),
        );
        console.log("[Live2D] Native expression ->", nativeName);
      } catch (err) {
        console.warn("[Live2D] Native expression error:", err);
      }
      return;
    }

    if (userEntry === null) {
      // Emosi yang hanya punya klip (didaftar refreshRoleEmotions dengan
      // nilai null) — mainkan klip emote modelnya, bukan param sintetis.
      state.activeEmotion = name;
      state.activeProperty = "default";
      setEmotionTargets({});
      if (!deferClip) playEmotionClip(name);
      $$(".expr-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.expr === name),
      );
      console.log("[Live2D] Emotion clip ->", name);
      return;
    }

    // Fallback terakhir: emosi sintetis role-space (hardcode universal).
    const synth = state.roleEmotions && state.roleEmotions[name];
    if (synth) {
      if (state.activeEmotion === name && intensity === undefined) {
        name = "normal";
      }
      state.activeEmotion = name;
      state.activeProperty = "default";
      if (name === "normal") {
        resetEmotion();
      } else {
        setEmotionTargets(synth, intensity);
        if (!deferClip) playEmotionClip(name);
      }
      $$(".expr-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.expr === name),
      );
      console.log(
        "[Live2D] Synthetic emotion (fallback) ->",
        name,
        "intensity:",
        intensity,
      );
      return;
    }
  }

  function toggleAccessory(paramId, val) {
    if (!state.model) return;
    const current = state.accessoryValues[paramId] || 0;
    const next = current > 0.5 ? 0 : val;
    state.accessoryValues[paramId] = next;
    if (next > 0.5) setSticky(paramId, next, 1);
    else delete state.overrides[paramId];
    pokeParam(paramId, next, 1);

    $$(".acc-btn").forEach((btn) => {
      if (btn.dataset.param === paramId) {
        btn.classList.toggle("active", next > 0.5);
      }
    });
  }

  // Bubble teks di atas karakter DIHAPUS (permintaan user 2026-10-06):
  // teks respons cukup di chat log / panel — di atas karakter tidak perlu.

  // Mesin suara global (dari /api/config). provider "browser" = speechSynthesis;
  // selain itu bicara lewat /api/tts yang meneruskan ke provider remote.
  let TTS_CFG = { provider: "browser", endpoint: "", apiKey: "", voice: "", model: "", hematRequest: false };

  let EVENTS = {
    idleSpeak: true,
    idleMs: 1800000,
    idleRepeatMs: 1800000,
    awaySpeak: true,
    returnSpeak: true,
    awayHiddenMs: 10000,
    quietMs: 1800000,
  };

  window.__appEvents = EVENTS;

  // Provider remote aktif bila provider bukan "browser" dan prerequisitnya ada
  // (endpoint untuk gradio/openai/custom, apiKey untuk elevenlabs/gemini).
  function ttsRemoteActive() {
    const p = String(TTS_CFG.provider || "browser");
    if (p === "browser" || !p) return false;
    if (p === "elevenlabs" || p === "gemini") return !!TTS_CFG.apiKey;
    return true; // gradio/openai/custom — kekurangan config ditanggapi server, client fallback browser
  }
  let CAMERA = {
    enabled: false,
    fps: 0.4,
    presenceThreshold: 0.4,
    device: "webgpu",
    model: "Xenova/facial_emotions_image_detection",
  };
  let MOTION = { enabled: false, gain: 1.5 };
  async function loadAppConfig() {
    // Embedded: API awal = location.origin (tauri.localhost) — SALAH untuk
    // /api. Tunggu resolusi loopback dulu (IPC server_port, di-cache), kalau
    // tidak TTS_CFG terjebak nilai awal "browser" dan provider default tak
    // pernah tampil.
    try { await refreshApiBase(); } catch (e) {}
    try {
      const r = await fetch(API + "/api/config");
      const d = await r.json();
      TTS_CFG = Object.assign(
        { provider: "browser", endpoint: "", apiKey: "", voice: "", model: "", hematRequest: false },
        d.tts || {},
      );
      // Config lama: hanya ada endpoint Gradio tanpa provider.
      if (!d.tts?.provider && TTS_CFG.endpoint) TTS_CFG.provider = "gradio";
      window.__ttsCfg = TTS_CFG;
      // Form TTS mungkin sudah ter-init sebelum config tiba — paint ulang.
      if (window.__paintTTSForm) window.__paintTTSForm(TTS_CFG);
      if (d.events) {
        Object.assign(EVENTS, d.events);
        // Form inisiatif di-paint ulang supaya isinya = config aktual, bukan
        // default yang tertinggal dari init (sumber inkonsistensi first-open).
        if (typeof window.__paintBehaviourForm === "function")
          window.__paintBehaviourForm();
      }
      if (d.camera) Object.assign(CAMERA, d.camera);
      if (d.motion) {
        MOTION.enabled = !!d.motion.enabled;
        if (typeof d.motion.gain === "number") MOTION.gain = d.motion.gain;
      }

    } catch (e) {
      /* pakai default */
    }
  }
  loadAppConfig();

  let presence = null;
  let agentIdleTimer = null;
  let agentIdleRepeat = null;

  function stopAgentIdle() {
    if (agentIdleTimer) {
      clearTimeout(agentIdleTimer);
      agentIdleTimer = null;
    }
    if (agentIdleRepeat) {
      clearInterval(agentIdleRepeat);
      agentIdleRepeat = null;
    }
  }

  function resetAgentIdle() {
    stopAgentIdle();
    if (!EVENTS.idleSpeak) return;
    const fire = () => {
      if (window.__agent && presence === true)
        window.__agent.reactEvent("idle");
      agentIdleRepeat = setInterval(() => {
        if (window.__agent && presence === true)
          window.__agent.reactEvent("idle");
      }, EVENTS.idleRepeatMs);
    };
    agentIdleTimer = setTimeout(fire, EVENTS.idleMs);
  }

  window.__l2dPresenceChanged = function (p) {
    presence = p;
    if (p === true) resetAgentIdle();
    else stopAgentIdle();
  };

  // Deteksi bahasa teks (heuristic script, tanpa jaringan) — dipakai jalur
  // TTS ketika "Bahasa suara" = auto (ikuti bahasa teks). Latin murni tanpa
  // tanda khas → cek kata layak Indonesia dulu; selain itu beri en-US agar
  // bahasa campuran/teknis tidak terbaca voice Indonesia.
  function detectTextLang(text) {
    const t = String(text || "");
    if (/[\u3040-\u30ff]/.test(t)) return "ja-JP"; // kana selalu Jepang
    if (/[\u4e00-\u9fff]/.test(t)) return "zh-CN"; // hanzi (tanpa kana) → Mandarin
    if (/[\uac00-\ud7af]/.test(t)) return "ko-KR";
    if (/[a-z]/i.test(t)) {
      const words = t.toLowerCase().match(/[a-z]+/g) || [];
      if (!words.length) return "en-US";
      const idWords =
        /^(yang|dan|di|ke|dari|untuk|dengan|ini|itu|aku|kamu|kita|saya|tidak|bisa|sudah|akan|ada|juga|tapi|kalau|gak|nggak|banget|ya|kok|dong|deh|sih)$/;
      const hits = words.filter((w) => idWords.test(w)).length;
      if (hits / words.length >= 0.2) return "id-ID";
      return "en-US";
    }
    return "id-ID";
  }
  // Resolusi bahasa TTS: ttsLang tetap (kode BCP-47) menang; "auto"/kosong
  // mengikuti bahasa teks.
  function ttsLangForText(text, ttsLang) {
    return ttsLang && ttsLang !== "auto" ? ttsLang : detectTextLang(text);
  }

  function applyFallbackPresence(p) {
    if (window.__cameraActive) return;
    if (window.__agent) window.__agent.setPresence(p);
    else window.__l2dPresenceChanged(p);
  }
  document.addEventListener("visibilitychange", () =>
    applyFallbackPresence(!document.hidden),
  );
  window.addEventListener("blur", () => applyFallbackPresence(false));
  window.addEventListener("focus", () =>
    applyFallbackPresence(!document.hidden),
  );
  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", () =>
      applyFallbackPresence(!document.hidden),
    );
  } else {
    applyFallbackPresence(!document.hidden);
  }

  function browserUtterance(text, cfg) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = ttsLangForText(text, cfg.ttsLang);
    u.rate = cfg.ttsRate;
    u.pitch = cfg.ttsPitch;
    const voices = speechSynthesis.getVoices();
    const lang = u.lang.toLowerCase();
    const base = lang.split("-")[0];
    const voice = voices.find(v => v.name === cfg.ttsVoiceName) ||
      voices.find(v => v.lang.toLowerCase() === lang) ||
      voices.find(v => v.lang.toLowerCase().split("-")[0] === base) ||
      (base === "id" && voices.find(v => /indonesia/i.test(v.name)));
    if (voice) u.voice = voice;
    return u;
  }

  function browserTTS(text, markDone, fallbackTimer, onAudioStart) {
    if (fallbackTimer) clearTimeout(fallbackTimer);
    state.activeLip = null;
    // Beberapa suara sistem tidak pernah mengirim start/error.
    const startup = setTimeout(markDone, 30000);
    const finish = () => {
      clearTimeout(startup);
      markDone();
    };
    try {
      if (typeof speechSynthesis === "undefined") {
        finish();
        return;
      }
      speechSynthesis.cancel();
      const u = browserUtterance(text, currentModelConfig());
      u.onend = finish;
      u.onerror = finish;
      // SpeechSynthesis tidak bisa dianalisis Web Audio → satu-satunya sumber
      // umur mulut adalah state.talking. Re-arm saat suara BENAR-BENAR mulai
      // dan tiap batas kata (progress nyata) — estimasi panjang teks saja
      // kerap lebih pendek dari suara yang lambat.
      // `onstart` = jangkar audio-start paling akurat di jalur ini (bukan
      // reveal/speak): speech-motion brain mulai dari sini.
      u.onstart = () => {
        clearTimeout(startup);
        try {
          if (typeof onAudioStart === "function") onAudioStart();
        } catch (e) {}
        if (state.extendMouth)
          state.extendMouth(Math.max(1400, text.length * 75) + 2500);
      };
      u.onboundary = () => {
        clearTimeout(startup);
        try {
          if (typeof onAudioStart === "function") onAudioStart();
        } catch (e) {}
        if (state.extendMouth)
          state.extendMouth(Math.max(1400, text.length * 75) + 2500);
      };
      speechSynthesis.speak(u);
    } catch (e) {
      finish();
    }
  }

  // ── Pipeline TTS per-kalimat (remote) ─────────────────────────
  // Teks panjang dipecah per kalimat. Segmen pertama diputar secepatnya;
  // SEWAKTU diputar, kalimat berikutnya sudah diminta (prefetch) sehingga
  // jeda antar kalimat ≈ nol. Bubble mengikuti kalimat yang sedang dibacakan.
  function splitSpeechSegments(text) {
    const t = String(text || "").trim();
    if (!t) return [];
    // Pecah setelah . ! ? … plus tanda kutip/braket penutup di belakangnya.
    const parts = t.split(/(?<=[.!?…]["”»')\]]?)\s+/);
    const out = [];
    for (const p of parts) {
      const s = p.trim();
      if (!s) continue;
      if (s.length <= 220) {
        out.push(s);
        continue;
      }
      // Kalimat super panjang → potong di koma/spasi terdekat.
      let rest = s;
      while (rest.length > 220) {
        let cut = rest.lastIndexOf(",", 220);
        const sp = rest.lastIndexOf(" ", 220);
        if (cut < 120) cut = sp;
        if (cut < 120) cut = 220;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1);
      }
      if (rest.trim()) out.push(rest.trim());
    }
    return out.length ? out : [t];
  }

  async function fetchTTSAudio(text, ttsLang, parentSignal, emotion) {
    // Timeout HANYA jaring penggantung (socket beku), BUKAN ukuran kegagalan:
    // generate remote yang lambat — Gemini terukur 10-16 dtk, paket
    // hematRequest ±800 char, antrean provider — bukan kegagalan, jadi tidak
    // boleh memicu fallback suara browser (laporan user: generate lama
    // tiba-tiba digantikan suara browser). Budget melampaui batas server
    // (upstream provider 60 dtk + terjemah LLM 60 dtk + retry internal
    // Gemini) supaya yang di-abort hanya benar-benar menggantung.
    // Abort menutup socket beku; retry memakai koneksi segar — dan teks
    // yang sama biasanya sudah ter-cache di server sehingga nyaris instan.
    // Bahasa suara tetap → server bisa menerjemahkan dulu (+latensi LLM) →
    // budget ditambah. parentSignal = abort claim speech: preempt memutus
    // juga request in-flight (hemat billing provider) dan TIDAK di-retry.
    const hasLang = !!ttsLang;
    // Budget DASAR tetap (jaring penggantung socket, bukan ukur kegagalan)…
    const baseBudgetMs = hasLang ? 150000 : 120000;
    // …lalu ikut panjang teks: satu request hemat-request berisi respons
    // penuh (ribuan karakter) = sintesis menit-menit — budget flat memotong
    // di tengah dan sisa respons tak pernah dibaca. Cap 10 menit.
    const budgetMs = Math.min(
      600000,
      Math.max(baseBudgetMs, String(text || "").length * 250 + 60000),
    );
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), budgetMs);
      if (parentSignal)
        parentSignal.addEventListener("abort", () => ctrl.abort(), {
          once: true,
        });
      try {
        // Pitch/rate/nasal dari config model ikut dikirim: browser memakainya
        // via speechSynthesis, SuperTonic native memakainya via DSP server.
        const vc = currentModelConfig() || {};
        const ttsOverride = {
          pitch: vc.ttsPitch ?? 1,
          rate: Number(vc.ttsRate) || 1,
          nasal: Number(vc.ttsNasal) || 0,
        };
        const resp = await fetch(API + "/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            { text, ttsLang: hasLang ? ttsLang : undefined, tts: ttsOverride, emotion },
          ),
          signal: ctrl.signal,
        });
        if (!resp.ok) {
          const msg = await resp.text().catch(() => "");
          // 429/kuota dll — jangan diulang, langsung dilempar
          throw new Error("HTTP " + resp.status + (msg ? ": " + msg.slice(0, 140) : ""));
        }
        const blob = await resp.blob();
        clearTimeout(to);
        return blob;
      } catch (e) {
        clearTimeout(to);
        // Claim sudah digulingkan (preempt/stop) → jangan request ulang.
        if (parentSignal && parentSignal.aborted) throw e;
        if (attempt >= 1 || (e && e.name !== "AbortError")) throw e;
        console.warn(
          "[TTS] request menggantung (timeout " +
            Math.round(budgetMs / 1000) +
            " dtk), coba ulang…",
        );
      }
    }
  }

  function playTTSAudio(blob, onDone, sess, onAudioStart) {
    const url = URL.createObjectURL(blob);
    // URL dicatat di sesi claim — preempt me-revoke semuanya. Tanpa ini,
    // handler elemen audio yang ditimpa claim baru bikin URL lama bocor.
    if (sess) sess.urls.push(url);
    const audio = (state.ttsAudio = state.ttsAudio || new Audio());
    audio.src = url;
    // Pace untuk suara remote — slider "Kecepatan bicara" per-model
    // berlaku juga di sini (browserTTS memakai rate yang sama).
    audio.playbackRate = clamp(
      Number((currentModelConfig() || {}).ttsRate) || 1,
      0.5,
      2,
    );

    let lip = null;
    if (window.LipSync && window.LipSync.AudioLipSync) {
      lip = state.audioLipSync =
        state.audioLipSync || new window.LipSync.AudioLipSync();
      lip.reset();
      if (!lip.attach(audio)) lip = null;
    }
    state.activeLip = lip;
    state.speechEnergy = 0;

    // `playing` = jangkar paling akurat: audio benar-benar keluar speaker
    // (bukan sekadar blob tiba / play() dipanggil). Brain memulai
    // speech-motion dari sini. Event play bisa tiba saat pemutar masih menunggu.
    const fireStart = () => {
      try {
        if (typeof onAudioStart === "function") onAudioStart();
      } catch (e) {}
    };
    audio.onplaying = () => {
      fireStart();
      if (lip && !lip.active) lip.attach(audio);
    };
    // timeupdate mengikuti jam audio (termasuk jeda buffering dan pergantian
    // potongan TTS), tanpa timer terpisah yang bisa lolos dari preempt.
    audio.ontimeupdate = () => {
      if (!audio.paused && !audio.ended && sess?.isActive())
        state.continueSpeechGesture?.(audio);
    };
    audio.onended = () => {
      URL.revokeObjectURL(url);
      onDone();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      onDone();
    };
    audio.play().catch(onDone);
    return audio;
  }

  // Kelompokkan potongan kalimat jadi segmen yang panjang teksnya mendekati
  // target (durasi audio ≈ latensi fetch) — jeda antar segmen minimum.
  function regroupByTarget(pieces, target) {
    const out = [];
    let cur = "";
    for (const p of pieces) {
      if (cur && (cur + " " + p).length > target) {
        out.push(cur);
        cur = p;
      } else {
        cur = cur ? cur + " " + p : p;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  async function doRemoteTTS(text, markDone, sess, ttsLang, onAudioStart, emotion) {
    if (!ttsRemoteActive()) {
      browserTTS(text, markDone, sess.fallbackTimer, onAudioStart);
      return;
    }
    if (sess.fallbackTimer) clearTimeout(sess.fallbackTimer);
    // "Bahasa suara" tetap: terjemahkan SEKALI untuk seluruh balasan, baru
    // dipecah per segmen. Dulu tiap segmen diterjemahkan dalam panggilan LLM
    // terisolasi — segmen pendek (seruan, sapaan) sering tidak ikut
    // diterjemahkan, jadi suara campur bahasa antar segmen. Segmen tetap
    // mengirim ttsLang: server mendeteksi teks sudah bahasa target → tanpa
    // terjemah ulang. Gagal terjemah utuh → tiap segmen mencoba sendiri
    // (perilaku lama sebagai jaring pengaman).
    if (ttsLang) {
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 30000);
        if (sess.abort)
          sess.abort.signal.addEventListener("abort", () => ctrl.abort(), {
            once: true,
          });
        const r = await fetch(API + "/api/tts/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, ttsLang }),
          signal: ctrl.signal,
        });
        clearTimeout(to);
        const d = await r.json().catch(() => ({}));
        if (d && typeof d.text === "string" && d.text.trim())
          text = d.text.trim();
      } catch (e) {
        console.warn(
          "[TTS] terjemah utuh gagal — segmen mencoba sendiri:",
          e && e.message,
        );
      }
      if (!sess.isActive()) return; // digulingkan saat menerjemahkan
    }
    // `let` — regroup adaptif mengganti isi segments setelah latensi diukur
    let segments = splitSpeechSegments(text);
    // Mode hemat request (API yang menagih per request): SATU respons = SATU
    // request TTS berisi teks penuh — chat log boleh memecah kalimat, audio
    // tetap satu kesatuan (tagihan provider per request, bukan per kalimat).
    // Konsekuensi: bicara mulai lebih telat (sintesis penuh dulu) — makanya
    // ini pilihan user, bukan default.
    if (TTS_CFG.hematRequest) {
      segments = [text.trim()];
    }
    // Abort claim: preempt memutus semua fetch TTS in-flight pipeline ini.
    if (!sess.abort) sess.abort = new AbortController();
    const sig = sess.abort.signal;
    // Teks pendek → jalur lama (satu request), tanpa overhead pipeline.
    if (segments.length <= 1) {
      try {
        const blob = await fetchTTSAudio(text, ttsLang, sig, emotion);
        if (!sess.isActive()) return; // digulingkan saat menunggu sintesis
        // Watchdog pemutar ikut panjang teks (rate 0.5 → durasi 2×): paket
        // hematRequest ±800 char ≈ >1 menit audio, flat 45 dtk memotongnya.
        sess.fallbackTimer = setTimeout(
          markDone,
          Math.max(45000, text.length * 400 + 60000),
        );
        playTTSAudio(
          blob,
          () => {
            if (sess.fallbackTimer) clearTimeout(sess.fallbackTimer);
            markDone();
          },
          sess,
          onAudioStart,
        );
      } catch (e) {
        console.warn("[TTS] remote gagal, fallback ke browser:", e && e.message);
        if (!sess.isActive()) return;
        browserTTS(text, markDone, null, onAudioStart);
      }
      return;
    }

    // Pipeline: latensi request pertama diukur nyata, lalu sisa kalimat
    // dikelompokkan ulang sehingga durasi audio per segmen ≥ waktu fetch
    // (prefetch selesai pas sebelum giliran putarnya → jeda ≈ nol).
    // `dead()` = claim speech digulingkan policy — semua penerusan loop,
    // bubble segmen, dan fetch baru berhenti; cleanup preempt yang
    // me-resolve Promise segmen yang menggantung.
    let aborted = false;
    const dead = () => !sess.isActive();
    // Watchdog per-fase, re-arm di tiap progres nyata: menunggu sintesis →
    // budget lebar (generate lambat BUKAN gagal — fetchTTSAudio punya batas
    // sendiri dan error asli tetap lewat), memutar audio → budget ikut
    // durasi segmen. Flat 60 dtk memotong segmen lambat di tengah menunggu,
    // lalu audio yang selesai terbuang (dead() → dibuang).
    const WATCHDOG_FETCH_MS = 150000;
    const guard = (ms) => {
      if (sess.fallbackTimer) clearTimeout(sess.fallbackTimer);
      sess.fallbackTimer = setTimeout(() => {
        aborted = true;
        try {
          if (state.ttsAudio) state.ttsAudio.pause();
        } catch (e) {}
        markDone();
      }, ms);
    };
    guard(WATCHDOG_FETCH_MS);

    const pending = new Map(); // i -> Promise<blob>
    const prefetch = (i) => {
      if (aborted || dead() || i >= segments.length || pending.has(i)) return;
      pending.set(
        i,
        fetchTTSAudio(segments[i], ttsLang, sig, emotion).catch((e) => {
          pending.delete(i);
          throw e;
        }),
      );
    };
    prefetch(0);
    const t0 = performance.now();

    for (let i = 0; i < segments.length && !aborted; i++) {
      let blob;
      try {
        blob = await pending.get(i);
      } catch (e) {
        // Segmen gagal → jatuh ke suara browser untuk sisa kalimat, tanpa
        // mengulang API (hemat billing).
        console.warn("[TTS] segmen " + i + " gagal:", e && e.message);
        if (dead()) return;
        const remaining = segments.slice(i).join(" ");
        // Watchdog fetch masih terpasang — cabut dulu, pemutaran browser
        // dijaga onend/onerror milik speechSynthesis.
        if (sess.fallbackTimer) clearTimeout(sess.fallbackTimer);
        browserTTS(remaining, markDone, null, onAudioStart);
        return;
      }
      if (aborted || dead()) return;
      if (i === 0) {
        // Latensi nyata Gemini dkk besar (terukur 10–16 dtk). Kalau segmen
        // per-kalimat (audio ±3 dtk), prefetch tak akan pernah kejar →
        // gabung kalimat berikutnya sampai durasi audionya ≥ latensi.
        const latencySec = (performance.now() - t0) / 1000;
        if (!TTS_CFG.hematRequest && latencySec > 4 && segments.length > 1) {
          // ~13 char/dtk bicara Indonesia, 1.35 margin keamanan.
          const target = clamp(
            Math.round(latencySec * 13 * 1.35),
            120,
            420,
          );
          const rest = splitSpeechSegments(segments.slice(1).join(" "));
          segments = [segments[0]].concat(regroupByTarget(rest, target));
        }
      }
      // Mulai request kalimat berikutnya SEBELUM audio ini diputar.
      prefetch(i + 1);
      prefetch(i + 2);
      const segText = segments[i];
      // Jendela mulut di-re-arm per segmen (estimasi + margin latensi antar
      // segmen) — tanpa ini budget timer pertama habis di tengah segmen akhir.
      state.extendMouth(segText.length * 75 + 6000);
      await new Promise((resolve) => {
        sess.segResolve = resolve;
        playTTSAudio(
          blob,
          () => {
            sess.segResolve = null;
            resolve();
          },
          sess,
          // Satu jangkar per runSpeech: sub-segmen pertama yang bunyi
          // memicu speech-motion brain; sisanya no-op (guard sekali).
          onAudioStart,
        );
        // playbackRate bisa 0.5 → durasi 2×. Watchdog HANYA jaring audio
        // beku: budget ±4× durasi bicara + 2 menit — jangan pernah memotong
        // audio sehat di tengah (laporan user: TTS berhenti tak disambung).
        guard(segText.length * 400 + 120000);
      });
      if (aborted || dead()) return;
      // Fase berikutnya: menunggu sintesis segmen i+1 — watchdog fetch.
      if (i + 1 < segments.length) guard(WATCHDOG_FETCH_MS);
    }
    if (!aborted && !dead()) markDone();
  }

  // ── Boundary speech (ARSITEKTUR-TARGET §15–16) ─────────────────
  // Satu pintu audio: producer → policy (window.__speech, bundle TS) →
  // runSpeech (executor di sini). Claim = kepemilikan slot bicara.
  // Claim yang digulingkan TIDAK menulis state global lagi (bug lama:
  // markDone telat menginjak bubble/mulut/talking claim baru) dan onDone
  // TIDAK dipanggil — cleanup producer lewat opts.onPreempted (mis.
  // unlockAI brain). Tanpa bundle (belum `bun run build`) perilaku legacy
  // persis seperti sebelum policy ada: semua request dijalankan.
  function speak(text, onDone, opts) {
    if (window.voiceInput?.isBusy()) return "SUPPRESS";
    const job = {
      text: String(text || ""),
      cls: (opts && opts.cls) || "direct",
      emotion: opts?.emotion,
      onDone: typeof onDone === "function" ? onDone : null,
      onPreempted:
        opts && typeof opts.onPreempted === "function" ? opts.onPreempted : null,
      // Jangkar sinkronisasi motion↔audio: dipanggil TEPAT SEKALI saat audio
      // benar-benar mulai bunyi (elemen audio `playing` / utterance `onstart`),
      // BUKAN saat speak()/fetch dimulai. Brain memakai ini untuk memulai
      // speech-motion; fase reaksi pre-speech sudah jalan lebih dulu.
      onAudioStart:
        opts && typeof opts.onAudioStart === "function" ? opts.onAudioStart : null,
    };
    let r = null;
    if (window.__speech && typeof window.__speech.request === "function") {
      try {
        r = window.__speech.request(job);
      } catch (e) {
        console.warn("[speech] policy error → jalur legacy:", e && e.message);
        r = null;
      }
    }
    if (!r) {
      runSpeech(job, null);
      return "ALLOW";
    }
    if (r.status === "SUPPRESS") {
      console.log("[speech] suppress kelas", job.cls);
      return "SUPPRESS";
    }
    if (r.status === "QUEUED") return "QUEUED"; // controller mengeksekusi saat slot bebas
    runSpeech(job, r.claim);
    return "ALLOW";
  }

  /** Hentikan bicara aktif + kosongkan antrean (CANCEL §15) — teardown & model switch. */
  function stopSpeaking() {
    if (window.__speech && typeof window.__speech.stopAll === "function") {
      try {
        window.__speech.stopAll("stopSpeaking");
      } catch (e) {}
      return;
    }
    // Legacy tanpa controller: hentikan audio seadanya.
    try {
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    } catch (e) {}
    try {
      if (state.ttsAudio) state.ttsAudio.pause();
    } catch (e) {}
  }

  function runSpeech(job, claim) {
    const text = job.text;
    const onDone = job.onDone;
    const isActive = () => (claim ? claim.isActive() : true);
    // Jangkar audio-start: tepat sekali per runSpeech, hanya bila claim masih
    // aktif. Semua jalur pemutar (remote/browser/no-model) wajib lewat sini —
    // brain memulai speech-motion dari sini, bukan dari waktu speak() dipanggil.
    let audioStarted = false;
    let ttsDone = false;
    const pending = ["direct", "companion", "companion_proactive"].includes(job.cls)
      ? window.document?.getElementById("voice-pending") : null;
    const fireAudioStart = () => {
      if (audioStarted) return;
      audioStarted = true;
      if (!isActive() || ttsDone) return;
      pending?.classList.add("hidden");
      if (state.model || job.cls === "direct") {
        state.model?.transitionPose?.(0.42);
        state.lastSpeechAt = Date.now();
        state.talking = true;
        state.extendMouth(text.length * 75 + 4000);
        state.speechPose?.start(text);
      }
      try {
        if (typeof job.onAudioStart === "function") job.onAudioStart();
      } catch (e) {
        console.warn("[speech] onAudioStart gagal:", (e && e.message) || e);
      }
    };

    if (!state.model && job.cls !== "direct") {
      fireAudioStart();
      setTimeout(() => {
        const alive = isActive();
        if (claim && alive && window.__speech) {
          try {
            window.__speech.release(claim.id);
          } catch (e) {}
        }
        if (onDone && alive) onDone();
      }, 500);
      return;
    }

    pending?.classList.remove("hidden");
    // Settle visual speech (BUKAN onDone): dipakai markDone (selesai alami)
    // dan cleanup preempt — mulut/bubble/talking kembali netral.
    const settleVisuals = () => {
      pending?.classList.add("hidden");
      state.speechPose?.stop();
      state.continueSpeechGesture = null;
      state.stopSpeechGesture?.();
      if (audioStarted) {
        state.model?.transitionPose?.(0.46);
        state.lastSpeechAt = Date.now();
      }
      state.talking = false;
      if (state.speechReserved && state.aiLock && !state.frozen) {
        state.aiLock = false;
        stopGestureScheduler();
      }
      if (!state.model) return;
      if (state.activeLip) state.activeLip.reset();
      const mId = roleId("mouthOpenY");
      if (mId) {
        delete state.overrides[mId];
        pokeParam(
          mId,
          state.mouthRest != null ? state.mouthRest : roleDefault("mouthOpenY"),
          1,
        );
      }
    };
    const markDone = () => {
      if (ttsDone) return;
      ttsDone = true;
      // Claim sudah digulingkan → state global milik claim baru; jangan sentuh.
      if (!isActive()) return;
      settleVisuals();
      if (claim && window.__speech) {
        try {
          window.__speech.release(claim.id);
        } catch (e) {}
      }
      if (onDone) onDone();
    };

    // Mulut: state.talking yang menggerakkan provider lipsync dijaga timer
    // yang di-RE-ARM selama audio nyata masih jalan (per segmen remote /
    // onstart-onboundary TTS browser). Tanpa re-arm, estimasi teks×75ms
    // memotong talking lebih awal saat audio lebih lambat → mulut beku
    // di tengah suara (laporan user: "harusnya masih berbicara").
    const closeMouth = () => {
      state.talking = false;
      if (!state.model) return;
      const mId = roleId("mouthOpenY");
      if (mId) {
        delete state.overrides[mId];
        pokeParam(
          mId,
          state.mouthRest != null
            ? state.mouthRest
            : roleDefault("mouthOpenY"),
          1,
        );
      }
    };
    state.extendMouth = (ms) => {
      if (state.mouthTimer) clearTimeout(state.mouthTimer);
      state.mouthTimer = setTimeout(() => {
        if (!isActive()) return; // timer claim lama: mulut/talking milik claim baru
        closeMouth();
      }, Math.max(800, ms));
    };

    // Sesi audio claim ini — satu objek supaya preempt bisa memutus
    // semuanya: timer, fetch in-flight, elemen audio, blob URL (dulu URL
    // claim lama bocor karena handler elemen audio ditimpa claim baru).
    const sess = {
      fallbackTimer: null,
      segResolve: null,
      abort: null,
      urls: [],
      isActive,
    };

    if (claim) {
      claim.onPreempted(() => {
        if (sess.fallbackTimer) {
          clearTimeout(sess.fallbackTimer);
          sess.fallbackTimer = null;
        }
        if (sess.segResolve) {
          const r = sess.segResolve;
          sess.segResolve = null;
          r();
        }
        if (sess.abort) {
          try {
            sess.abort.abort();
          } catch (e) {}
        }
        try {
          if (typeof speechSynthesis !== "undefined")
            speechSynthesis.cancel();
        } catch (e) {}
        if (state.ttsAudio) {
          try {
            state.ttsAudio.pause();
          } catch (e) {}
        }
        for (const u of sess.urls) {
          try {
            URL.revokeObjectURL(u);
          } catch (e) {}
        }
        sess.urls.length = 0;
        if (state.mouthTimer) {
          clearTimeout(state.mouthTimer);
          state.mouthTimer = null;
        }
        // Cleanup berjalan sinkron SEBELUM claim baru reveal, jadi settle
        // di sini aman: mulut/bubble kembali netral untuk penerus/teardown.
        settleVisuals();
      });
    }

    // Mulut dan pose bicara baru mulai di fireAudioStart.
    sess.fallbackTimer = setTimeout(
      markDone,
      ttsRemoteActive() ? 45000 : Math.max(1400, text.length * 75) + 800,
    );
    const rearmFallback = () => {
      // Terjemahan ucapan menambah latensi sebelum audio — timer mati-diam
      // di-re-arm supaya markDone tidak memotong di tengah menunggu.
      clearTimeout(sess.fallbackTimer);
      sess.fallbackTimer = setTimeout(
        markDone,
        ttsRemoteActive() ? 45000 : Math.max(1400, text.length * 75) + 800,
      );
    };

    // "Bahasa suara" TETAP (mis. ja-JP) + balasan tetap bahasa user →
    // yang dibacakan suara adalah TERJEMAHANNYA. Keputusannya DI SERVER
    // (/api/tts menerima ttsLang): satu titik untuk semua request TTS
    // remote, jadi ucapan TIDAK bisa berganti bahasa sendiri.
    // Bubble & chat log tetap menampilkan teks asli.
    const vcfgSpeak = currentModelConfig();
    const fixedLang =
      vcfgSpeak.ttsLang && vcfgSpeak.ttsLang !== "auto"
        ? vcfgSpeak.ttsLang
        : "";
    // Hook bicara lintas-scope (mode-runtime VTuber dsb.) — terpasang
    // apa pun providernya, sehingga SEMUA omongan lewat satu pipeline ini.
    // Default kelas "vtuber": satu-satunya konsumen produksi hook ini
    // adalah balasan VTuber app utama.
    window.__debugSpeak = (t, cls) =>
      speak(String(t || ""), null, { cls: cls || "vtuber" });
    if (ttsRemoteActive()) {
      doRemoteTTS(text, markDone, sess, fixedLang, fireAudioStart, job.emotion);
      return;
    }
    // Jalur suara browser: Web Speech membaca teks lokal → terjemahkan dulu
    // via /api/tts/translate (gagal → teks asli, suara tetap jalan).
    if (fixedLang) {
      sess.abort = sess.abort || new AbortController();
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 30000);
      sess.abort.signal.addEventListener("abort", () => ctrl.abort(), {
        once: true,
      });
      fetch(API + "/api/tts/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, ttsLang: fixedLang }),
        signal: ctrl.signal,
      })
        .then((r) => r.json())
        .then((d) =>
          d && typeof d.text === "string" && d.text ? d.text : text,
        )
        .catch(() => text)
        .then((spoken) => {
          clearTimeout(to);
          if (!isActive()) return; // digulingkan saat menerjemahkan
          rearmFallback();
          browserTTS(spoken, markDone, sess.fallbackTimer, fireAudioStart);
        });
    } else {
      browserTTS(text, markDone, sess.fallbackTimer, fireAudioStart);
    }
  }

  // Executor policy: controller (bundle) memanggil ini saat antrean speech
  // dikosongkan — tetap satu jalur eksekusi (runSpeech), tidak ada audio
  // yang bisa start dari tempat lain.
  if (window.__speech && typeof window.__speech.setExecutor === "function") {
    try {
      window.__speech.setExecutor(function (job, claim) {
        runSpeech(job, claim);
      });
    } catch (e) {
      console.warn("[speech] executor gagal dipasang:", e && e.message);
    }
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(
      /[&<>"']/g,
      (m) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[m],
    );
  }

  let editorFreezeApi = null;

  function wireUI() {
    const drawer = $("#controls-panel");
    const shade = $("#settings-shade");
    const isOpen = () => !drawer.classList.contains("hidden");
    const search = $("#settings-search");
    const results = $("#settings-results");
    function clearSearch() {
      search.value = "";
      results.hidden = true;
      results.replaceChildren();
    }
    search.addEventListener("input", () => {
      const query = search.value.trim().toLowerCase();
      results.replaceChildren();
      results.hidden = !query;
      if (!query) return;
      for (const tab of drawer.querySelectorAll(".tab")) {
        const pane = $(`.tab-pane[data-pane="${tab.dataset.tab}"]`);
        const items = pane.querySelectorAll(".section-title, summary, .cfg-label, label [data-i18n], .model-sources strong, .srv-lang span");
        const seen = new Set();
        for (const item of [tab, ...items]) {
          if (item.closest("[hidden], .hidden")) continue;
          const label = item.textContent.trim().replace(/\s+/g, " ");
          if (!label.toLowerCase().includes(query) || seen.has(label)) continue;
          seen.add(label);
          const button = document.createElement("button");
          button.textContent = item === tab ? label : `${tab.textContent} › ${label}`;
          button.addEventListener("click", () => {
            tab.click();
            for (let node = item; node && node !== drawer; node = node.parentElement) {
              if (node.tagName === "DETAILS") node.open = true;
            }
            if (item.tabIndex < 0) item.tabIndex = -1;
            item.focus({ preventScroll: true });
            item.scrollIntoView({ block: "center", inline: "nearest" });
          });
          results.appendChild(button);
        }
      }
      if (!results.childElementCount) results.textContent = __t("cfg.noResults");
    });
    search.addEventListener("keydown", e => {
      if (e.key === "Enter") results.querySelector("button")?.click();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        results.querySelector("button")?.focus();
      }
    });
    drawer.addEventListener("focusin", e => {
      if (!e.target.closest(".settings-find")) clearSearch();
    });
    function showModelSources() {
      $("#import-character").open = true;
      $(".model-sources a").focus();
      $(".model-sources").scrollIntoView({ block: "nearest" });
    }
    $("#pack-sources").addEventListener("click", showModelSources);
    const fallback = $("#source-fallback");
    const linkField = fallback.querySelector("input");
    let linkRevision = 0;
    for (const card of $$(".model-sources a")) {
      card.addEventListener("click", async event => {
        if (!window.__transport.isEmbedded()) return;
        event.preventDefault();
        const revision = ++linkRevision;
        fallback.hidden = true;
        const opened = await window.__transport.openLink(card.href);
        if (revision !== linkRevision || opened) return;
        linkField.value = card.href;
        fallback.hidden = false;
        linkField.select();
        fallback.scrollIntoView({ block: "nearest" });
      });
    }
    fallback.querySelector("button").addEventListener("click", async () => {
      linkField.select();
      try {
        await navigator.clipboard.writeText(linkField.value);
        window.showToast?.(__t("cfg.srvCopied"), "success");
      } catch { linkField.focus(); }
    });
    const narrowSettingsMq = window.matchMedia("(max-width: 960px)");
    // Desktop: panggung (#stage) tetap interaktif (drag/zoom/reset) saat
    // Pengaturan terbuka karena panel berupa side drawer non-modal. Pada layar
    // sempit (<= 960px) kembali menjadi modal penuh dengan backdrop gelap.
    const syncControlsInert = (open) => {
      const modal = narrowSettingsMq.matches;
      drawer.setAttribute("aria-modal", String(open && modal));
      for (const sibling of drawer.parentElement.children) {
        if (sibling === drawer || sibling === shade) continue;
        sibling.inert = open && (sibling.id !== "stage" || modal);
      }
    };
    const onNarrowChange = () => {
      if (isOpen()) syncControlsInert(true);
    };
    if (narrowSettingsMq.addEventListener) {
      narrowSettingsMq.addEventListener("change", onNarrowChange);
    }
    let voiceTest;
    let opener;
    const setControlsOpen = (open, pane) => {
      if (open) window.voiceInput?.cancel();
      if (open && !isOpen()) opener = document.activeElement;
      drawer.classList.toggle("hidden", !open);
      shade.classList.toggle("hidden", !open);
      syncControlsInert(open);
      if (open) {
        $("#toast-container")?.replaceChildren();
        if (pane) $(`.tab[data-tab="${pane}"]`).click();
        if (pane === "ai") $("#api-connections-tab")?.click();
        drawer.querySelector(".tab.active").focus();
        if (!pane && $(".tab.active")?.dataset.tab === "privasi") window.dispatchEvent(new Event("daily:review"));
      } else {
        clearSearch();
        voiceTest?.abort();
        (opener?.getClientRects().length ? opener : $("#btn-toggle-controls")).focus();
      }
    };
    shade.addEventListener("click", () => setControlsOpen(false));
    const guide = $("#guide");
    // Tur hanya menyorot kontrol yang tersedia. Tidak memulai sesi atau mengganti mode.
    const coach = $("#coach");
    const card = $(".coach-card"), ring = $(".coach-ring");
    const next = $("#coach-next"), back = $("#coach-back");
    let tour = [], step = 0;
    function placeCoach() {
      if (!coach.open) return;
      const target = tour[step][0];
      if (!target.getClientRects().length) return coach.close();
      target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      const r = target.getBoundingClientRect();
      const w = card.offsetWidth, h = card.offsetHeight;
      const mid = r.left + r.width / 2;
      const x = Math.max(10, Math.min(innerWidth - w - 10, mid - w / 2));
      const below = innerHeight - r.bottom;
      const above = below < h + 32 && r.top > below;
      const y = above ? r.top - h - 22 : r.bottom + 22;
      card.style.left = x + "px";
      card.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + "px";
      card.style.setProperty("--tip", Math.max(22, Math.min(w - 22, mid - x)) + "px");
      card.classList.toggle("above", above);
      Object.assign(ring.style, {
        left: r.left - 5 + "px", top: r.top - 5 + "px",
        width: r.width + 10 + "px", height: r.height + 10 + "px",
      });
    }
    const observeCoach = new ResizeObserver(placeCoach);
    function showStep(index) {
      if (index < 0 || index >= tour.length) return coach.close();
      step = index;
      const [target, title, copy] = tour[step];
      $(".coach-top img").src = step === tour.length - 1 ? "welcome.svg#happy"
        : step % 2 ? "welcome.svg#wink" : "welcome.svg";
      $("#coach-count").textContent = `${step + 1} / ${tour.length}`;
      $("#coach-heading").textContent = __t(title);
      $("#coach-copy").textContent = __t(copy);
      $(".coach-meter").style.width = `${100 * (step + 1) / tour.length}%`;
      back.hidden = step === 0;
      next.textContent = __t(target.id === "guide-open" ? "guide.open" :
        step === tour.length - 1 ? "guide.done" : "tour.next");
      if (!coach.open) coach.showModal();
      observeCoach.disconnect();
      observeCoach.observe(target);
      observeCoach.observe(card);
      placeCoach();
      if (back.hidden) next.focus();
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        card.animate([{ opacity: .35, transform: "translateY(6px) scale(.98)" }, {}],
          { duration: 210, easing: "ease-out" });
      }
    }
    $$(".tour-start").forEach(button => button.addEventListener("click", () => {
      guide.close();
      tour = [
        [".mode-chat .se-import .se-actions", "start.character", "tour.import"],
        [".mode-chat #se-find-model", "start.findModel", "tour.find"],
        ["#skip-character", "start.chatAgenda", "tour.later"],
        [".mode-chat .sb-status", "chat.settings", "tour.ai"],
        ["#mode-chat .chat-input", "top.tab.chat", "tour.chat"],
        ["#agenda > summary", "daily.empty", "tour.agenda"],
        ["#stage-settings [data-settings=motion]", "cfg.tab.motion", "tour.motion"],
        ["#mode-pet .pet-actions", "pet.title", "guide.pet"],
        ["#mode-vtuber .vt-source", "vt.title", "guide.live"],
        [".wb-composer", "top.tab.assistant", "wb.empty.sub"],
        ["#mode-switch", "top.modeNavAria", "tour.modes"],
        ["#guide-open", "guide.open", "tour.help"],
      ].map(([selector, title, copy]) => [$(selector), title, copy])
        .filter(([el]) => el?.getClientRects().length && getComputedStyle(el).visibility === "visible");
      showStep(0);
    }));
    coach.addEventListener("close", () => observeCoach.disconnect());
    window.addEventListener("resize", placeCoach);
    next.onclick = () => {
      if (tour[step][0].id !== "guide-open") return showStep(step + 1);
      coach.close();
      $("#guide-open").click();
    };
    back.onclick = () => showStep(step - 1);
    $("#coach-close").onclick = $("#coach-skip").onclick = () => coach.close();
    coach.addEventListener("keydown", e => {
      if (e.key === "ArrowRight") next.click();
      if (e.key === "ArrowLeft" && step) showStep(step - 1);
    });
    function enterChat() {
      if (document.body.classList.contains("chat-started")) return;
      document.body.classList.add("chat-started");
      try { localStorage.setItem("lumimi.chat.started", "1"); } catch {}
    }
    try {
      if (localStorage.getItem("lumimi.chat.started")) enterChat();
    } catch {}
    $("#skip-character").addEventListener("click", () => {
      enterChat();
      $("#bubble-input").focus();
    });
    $("#character-next").addEventListener("click", () => {
      if (document.body.dataset.chatAi === "missing") {
        setControlsOpen(true, "ai");
      } else {
        setControlsOpen(false);
        $("#bubble-input").focus();
      }
    });
    const more = $("#chat-more");
    document.addEventListener("click", e => {
      if (more.open && !e.target.closest("#chat-more summary")) more.open = false;
    });
    more.addEventListener("focusout", e => {
      if (!more.contains(e.relatedTarget)) more.open = false;
    });
    function updateGuide() {
      const desktop = !$("#decision-panel").hidden;
      $("#setup-desktop").hidden = desktop;
      $$('#guide [data-focus="decision-panel"]').forEach(btn => btn.hidden = !desktop);
      $("#guide-character").textContent = state.model ? characterFolderName() : __t("guide.import");
      $("#guide-ai").textContent = $("#sb-state").textContent;
      $("#guide-motion").textContent = state.model
        ? $(".pack-status").textContent || __t("cfg.browseMotions") : __t("guide.needModel");
    }
    $("#guide-open").addEventListener("click", () => {
      updateGuide();
      guide.showModal();
    });
    for (const event of ["character:ready", "motion:registry", "chat:availability"]) {
      window.addEventListener(event, () => { if (guide.open) queueMicrotask(updateGuide); });
    }
    guide.addEventListener("click", event => {
      const button = event.target.closest("[data-go]");
      const target = button?.dataset.go;
      if (!target) return;
      guide.close();
      const mode = $(`#mode-switch [data-mode="${target}"]`);
      if (mode) {
        if (target === "chat") enterChat();
        mode.click();
        mode.focus();
        return;
      }
      const pane = target === "motion" && !state.model ? "karakter" : target;
      setControlsOpen(true, pane);
      if (button.dataset.focus) {
        const section = document.getElementById(button.dataset.focus);
        if (section instanceof HTMLDetailsElement) section.open = true;
        const control = section.querySelector("summary") || section;
        control.focus({ preventScroll: true });
        control.scrollIntoView({ block: "center" });
      }
      if (pane === "karakter") {
        $("#import-character").open = true;
        $("#import-character summary").focus();
      }
    });
    $$("[data-settings]").forEach(btn => {
      btn.addEventListener("click", () => {
        setControlsOpen(true, btn.dataset.settings);
        if (btn.id === "se-find-model") showModelSources();
        if (btn.id === "chat-greetings") {
          window.dispatchEvent(new Event("daily:greetings"));
          const section = $("#greeting-panel");
          section?.focus({ preventScroll: true });
          section?.scrollIntoView({ block: "start" });
        }
      });
    });
    $("#btn-toggle-controls").addEventListener("click", () =>
      setControlsOpen(!isOpen()),
    );
    // ☰ overlay stage dihapus (permintaan user 2026-09-08) — null-guard
    // supaya tidak meledak bila tombol tak ada di DOM.
    const stageBtn = $("#btn-stage-controls");
    if (stageBtn)
      stageBtn.addEventListener("click", () => setControlsOpen(!isOpen()));

    $("#btn-close-controls").addEventListener("click", () =>
      setControlsOpen(false),
    );

    // Popup pengaturan VTuber (panel utama kini hanya Mulai/Berhenti/feed).
    const setVtCfgOpen = (open) => {
      $("#vt-config").classList.toggle("hidden", !open);
      $("#vt-config-open").setAttribute("aria-expanded", String(open));
      $(open ? "#vt-provider" : "#vt-config-open").focus();
    };
    $("#vt-config-open").addEventListener("click", () =>
      setVtCfgOpen($("#vt-config").classList.contains("hidden")),
    );
    $("#vt-config-close").addEventListener("click", () => setVtCfgOpen(false));
    $("#vt-config-done").addEventListener("click", () => setVtCfgOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || $("dialog[open], .pn-popup:not(.hidden)")) return;
      // Popup pengaturan VTuber ditutup duluan bila terbuka (di atas
      // controls-panel dalam z-order runtime).
      const vtCfg = $("#vt-config");
      if (vtCfg && !vtCfg.classList.contains("hidden")) {
        setVtCfgOpen(false);
        return;
      }
      if (isOpen() && !results.hidden) {
        clearSearch();
        search.focus();
      } else if (isOpen()) setControlsOpen(false);
      else if (more.open) {
        more.open = false;
        more.querySelector("summary").focus();
      } else if (document.body.classList.contains("mode-chat") && $("#agenda").open) {
        $("#agenda").open = false;
        $("#bubble-input").focus();
      }
    });

    $$(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        clearSearch();
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
        $$(".tab").forEach((t) => {
          t.classList.toggle("active", t === tab);
          t.setAttribute("aria-pressed", String(t === tab));
        });
        $$(".tab-pane").forEach((p) => p.classList.remove("active"));
        const pane = tab.dataset.tab;
        if (pane === "sheet") $("#advanced-settings").open = true;
        if (pane !== "suara") voiceTest?.abort();
        const el = document.querySelector(
          '.tab-pane[data-pane="' + pane + '"]',
        );
        if (el) el.classList.add("active");
        drawer.querySelector(".tab-body").scrollTop = 0;
        if (pane === "privasi") window.dispatchEvent(new Event("daily:review"));
      });
    });

    const fbBtn = $("#btn-fullbody");
    function showFullBtn() {
      if (state.fullBody) return;
      if (fbBtn) fbBtn.classList.remove("hidden");
    }
    function setFullBody(on) {
      state.fullBody = on;
      if (!fbBtn) return;
      if (on) {
        state.preFull = {
          x: state.model.x,
          y: state.model.y,
          scale: state.model.scale.x,
        };
        frameModel("full");
        fbBtn.textContent = __t("live.back");
        fbBtn.classList.add("active");
      } else {
        if (state.preFull) {
          state.model.scale.set(state.preFull.scale);
          state.model.x = state.preFull.x;
          state.model.y = state.preFull.y;
          state.basePos.x = state.preFull.x;
          state.basePos.y = state.preFull.y;
          state.scale = state.preFull.scale;
        } else {
          frameModel("upper");
        }
        fbBtn.textContent = __t("live.fullBodyBtn");
        fbBtn.classList.remove("active");
        fbBtn.classList.add("hidden");
      }
    }
    if (fbBtn)
      fbBtn.addEventListener("click", () => setFullBody(!state.fullBody));

    state._showFullBtn = showFullBtn;

    window.showToast = function(msg, type = "info") {
      let container = document.getElementById("toast-container");
      if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        container.className = "toast-container";
        container.setAttribute("role", "status");
        document.body.appendChild(container);
      }
      const toast = document.createElement("div");
      toast.className = "toast " + type;
      const icon = type === "success" ? "✓ " : type === "error" ? "✕ " : "ℹ ";
      toast.textContent = icon + msg;
      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(14px) scale(0.95)";
        setTimeout(() => toast.remove(), 300);
      }, 2800);
    };

    const latest = $("#chat-latest");
    const chatLog = $("#chat-log");
    const nearBottom = () => chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 32;
    const syncLatest = () => latest.classList.toggle("hidden", nearBottom());
    chatLog.addEventListener("scroll", syncLatest, { passive: true });
    latest.addEventListener("click", () => {
      chatLog.scrollTop = chatLog.scrollHeight;
      $("#bubble-input").focus();
    });
    function enableCopy(msg, bubble) {
      const copy = document.createElement("button");
      copy.className = "chat-copy";
      copy.textContent = __t("chat.copy");
      copy.title = __t("chat.copyTip");
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(bubble.textContent);
          window.showToast?.(__t("chat.copiedToast"), "info");
        } catch {
          window.showToast?.(__t("chat.copyFailed"), "error");
        }
      };
      msg.append(copy);
    }
    function appendMessage(role) {
      const log = $("#chat-log");
      if (!log) return;
      const msg = document.createElement("div");
      msg.className = "msg " + role;
      const av = document.createElement("div");
      av.className = "msg-avatar";
      if (role === "agent") {
        paintAvatarEl(av, characterInitial());
        msg.appendChild(av);
      }
      const bb = document.createElement("div");
      bb.className = "msg-bubble";
      msg.appendChild(bb);
      log.appendChild(msg);
      // Cap DOM: chat-log dulu tumbuh tanpa batas — app ini dirancang jalan
      // berhari-hari, tiap pesan (dengan avatar ber-<img>) yang tak pernah
      // dibuang menumpuk memori pelan-pelan. 200 pesan terakhir saja.
      while (log.children.length > 200) log.removeChild(log.firstChild);
      return { msg, bb };
    }
    function addChat(role, text, reason) {
      const follow = role === "user" || nearBottom();
      const { msg, bb } = appendMessage(role);
      bb.textContent = text;
      if (reason) {
        const why = document.createElement("button");
        why.className = "greeting-reason";
        why.textContent = __t(reason === "user_left" ? "greet.left" :
          reason === "user_returned" ? "greet.return" : reason.startsWith("mood:") ? "greet.mood" : "greet.idle");
        why.title = __t("greet.heading");
        why.onclick = () => $("#chat-greetings").click();
        msg.before(why);
      }
      enableCopy(msg, bb);
      if (follow) chatLog.scrollTop = chatLog.scrollHeight;
      syncLatest();
      return msg;
    }

    const recovery = $("#chat-recovery");
    const retryBtn = $("#chat-retry");
    function updateChatAvailability() {
      const status = document.body.dataset.chatAi || "loading";
      const ready = status === "success";
      const agenda = status === "agenda";
      const missing = status === "missing";
      const brain = $("#toggle-brain").checked;
      $(".brain-toggle label:first-child span").textContent = __t(agenda ? "daily.agenda"
        : missing ? "start.chatAgenda" : "chat.brainToggle");
      const greet = $("#greeting-bubble");
      const label = __t("start." + status);
      if ($("#sb-state").textContent !== label) $("#sb-state").textContent = label;
      if (ready || agenda || state.model) enterChat();
      $("#character-next").hidden = !state.model;
      $("#character-next").textContent = __t(missing ? "start.connect" : "start.back");
      $("#se-note").hidden = !brain || ready;
      $(".phrase-btn[data-phrase]").classList.toggle("hidden", !ready || !brain);
      $("#chat-connect").classList.toggle("hidden", !brain || ready || agenda || status === "loading");
      $("#btn-bubble").textContent = __t(brain ? "chat.send" : "guide.read");
      $("#bubble-input").placeholder = __t(!brain ? "start.read" : missing || agenda ? "start.example" : "chat.inputPh");
      if (greet) {
        const greeting = !brain ? __t("start.readHint") : missing || agenda ? __t("start.localHint")
          : ready ? __t("chat.greetName", { name: characterName() }) : __t("start.checkHint");
        if (greet.textContent !== greeting) greet.textContent = greeting;
      }
    }
    window.addEventListener("chat:availability", updateChatAvailability);
    window.addEventListener("character:ready", updateChatAvailability);
    $(".brain-toggle").addEventListener("change", updateChatAvailability);
    updateChatAvailability();
    $("#se-note").addEventListener("click", () => {
      $("#toggle-brain").checked = true;
      updateChatAvailability();
      const input = $("#bubble-input");
      input.focus();
      if (input.value.trim()) return;
      input.value = __t("start.example");
      input.setSelectionRange(__t("agenda.note").length + 1, input.value.length);
    });
    const clearChatBtn = $("#btn-clear-chat");
    if (clearChatBtn) {
      clearChatBtn.addEventListener("click", () => {
        window.voiceInput?.reset();
        const log = $("#chat-log");
        if (!log) return;
        log.innerHTML = `
          <div class="msg agent">
            <div class="msg-avatar"></div>
            <div class="msg-bubble" id="greeting-bubble"></div>
          </div>
        `;
        $("#mode-chat").append(recovery);
        latest.classList.add("hidden");
        updateChatAvailability();
        const av = log.querySelector(".msg-avatar");
        if (av) paintAvatarEl(av, characterInitial());
        if (window.__agent) {
          // Reset sesi lewat brain (dulu: mengganti referensi properti di
          // sini TIDAK mengosongkan array internal brain). Ringkasan sesi
          // ikut dibuang; long-term memory tetap ada.
          window.__agent.clearSession?.();
        }
        window.showToast?.(__t("chat.clearedToast"), "info");
      });
    }

    window.__addChat = addChat;
    window.dispatchEvent(new Event("chat:ready"));
    // Bubble streaming: dibuka sekali di delta pertama, teksnya diganti per
    // delta. finish() menutupnya (selesai, error, atau di-Stop).
    window.__openStreamChat = function openStreamChat(role) {
      const { msg, bb } = appendMessage(role);
      function update(text) {
        const follow = nearBottom();
        bb.textContent = text;
        if (follow) chatLog.scrollTop = chatLog.scrollHeight;
        syncLatest();
      }
      return {
        update,
        finish(text) {
          if (!text) { msg.remove(); syncLatest(); return; }
          enableCopy(msg, bb);
          update(text);
        },
      };
    };
    // Hook lintas-scope: loadModel (scope luar) memicu gambar-ulang daftar
    // model di drawer setelah state.modelPath berubah (penanda "aktif").
    window.__refreshModels = refreshModels;

    window.__l2dDebug = {
      state,
      loadMotionTaxonomy,
      buildTaxonomyFromNames,
      playEmotionClip,
      clipIsPlaying,
      applyExpression,
      renderer: app.renderer,
    };

    // Jalur kirim bersama: input manual & quick phrase menempuh alur yang
    // sama (entri chat + bubble + mood + Mode Otak) supaya dua pintu "bicara
    // ke karakter" tidak berperilaku berbeda.
    window.__openAssistantDraft = async function (text) {
      await window.__modeRuntime?.switchMode("assistant");
      const composer = $(".wb-composer textarea");
      if (!composer || composer.value.trim()) {
        window.__restoreTaskDraft?.(text);
        window.showToast?.(__t("daily.draft"), "info");
        return false;
      }
      composer.value = text;
      composer.dispatchEvent(new Event("input", { bubbles:true }));
      composer.focus();
      return true;
    };
    window.__offerAssistant = function (text) {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "mini-btn";
      action.textContent = __t("daily.assistant");
      action.onclick = async () => {
        if (await window.__openAssistantDraft(text)) action.remove();
      };
      $("#chat-log")?.append(action);
    };
    async function submitUtterance(text) {
      const row = addChat("user", text);
      resetAgentIdle();
      const local = await window.__handleAgenda?.(text);
      if (local) {
        addChat("agent", local);
        return;
      }
      const brainOn = $("#toggle-brain") && $("#toggle-brain").checked;

      const g =
        window.__agent && window.__agent.guessEmotion
          ? window.__agent.guessEmotion(text)
          : "";
      const moodMap = {
        senang: "senang",
        tersenyum: "senang",
        sedih: "sedih",
        malu: "normal",
        kaget: "kaget",
        kesal: "marah",
        bingung: "normal",
      };
      const m = moodMap[g] || "normal";

      if (window.__agent) window.__agent.setUserMood(m, "text");
      if (brainOn && window.__agent) {
        window.dispatchEvent(new CustomEvent("daily:message", { detail: { row, text } }));
        window.__agent.think(text);
      } else {
        speak(text);
      }
    }

    function sendBubble() {
      const input = $("#bubble-input");
      const text = input.value.trim();
      if (!text) return;
      window.voiceInput?.cancel();
      if ($("#toggle-brain").checked && document.body.dataset.chatAi === "missing" && !window.__isAgenda?.(text)) {
        input.focus();
        setControlsOpen(true, "ai");
        return;
      }
      input.value = "";
      input.focus();
      submitUtterance(text);
    }
    $("#btn-bubble").addEventListener("click", sendBubble);
    $("#bubble-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendBubble(); }
    });
    // Tombol Stop: hanya tampil selama brain sibuk; Esc juga menghentikan.
    const stopBtn = $("#btn-chat-stop");
    const stopReply = () => window.__agent?.stop?.();
    stopBtn.addEventListener("click", stopReply);
    $("#bubble-input").addEventListener("keydown", (e) => {
      if (e.key === "Escape" && window.__agent?.isBusy?.()) stopReply();
    });
    const sendBtn = $("#btn-bubble");
    window.__setChatBusy = (on) => {
      stopBtn.classList.toggle("hidden", !on);
      sendBtn.classList.toggle("hidden", on);
    };

    window.__restoreTaskDraft = (text) => {
      const input = $("#bubble-input");
      if (!input.value) {
        input.value = text;
        return;
      }
      // Pengguna mungkin sudah mengetik pesan berikutnya selama klasifikasi.
      // Pertahankan draf baru dan izinkan penyuntingan dari pesan asal.
      const row = Array.from($$("#chat-log .msg.user .msg-bubble")).reverse()
        .find(el => el.textContent === text)?.parentElement;
      if (!row || row.querySelector(".task-edit")) return;
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "mini-btn task-edit";
      edit.textContent = __t("worker.edit");
      edit.onclick = () => {
        // Sisipkan tanpa menghapus pilihan atau draf yang sudah ditulis.
        const pos = input.selectionEnd ?? input.value.length;
        input.setRangeText(text, pos, pos, "end");
        input.focus();
      };
      row.appendChild(edit);
    };
    window.__chatRecovery = (message, retry, original) => {
      recovery.classList.toggle("hidden", !message);
      recovery.querySelector("span").textContent = message || "";
      retryBtn.onclick = retry || null;
      if (!message) return;
      const log = $("#chat-log");
      const source = Array.from(log.querySelectorAll(".msg.user .msg-bubble")).reverse()
        .find(bubble => bubble.textContent === original);
      if (source) source.parentElement.after(recovery);
      else log.append(recovery);
      recovery.scrollIntoView({ block: "nearest" });
      window.dispatchEvent(new Event("chat:failed"));
    };

    $$(".phrase-btn:not([data-settings])").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.closest("#agenda")) {
          $("#agenda").open = false;
          $("#toggle-brain").checked = true;
          updateChatAvailability();
        }
        if (btn.dataset.agenda) {
          const input = $("#bubble-input");
          const remind = btn.dataset.agenda === "remind";
          const draft = input.value.trim();
          const title = draft || (remind ? __t("agenda.placeholder") : "");
          const [prefix, suffix] = remind
            ? __t("agenda.template").split("{title}")
            : [__t("agenda.note") + " ", ""];
          input.value = prefix + title + suffix;
          input.focus();
          const end = prefix.length + title.length;
          input.setSelectionRange(draft ? end : prefix.length, end);
          return;
        }
        const p = btn.textContent.trim() || btn.dataset.phrase;
        if (!p) return;
        submitUtterance(p);
      });
    });

    // Bahasa UI + bahasa balasan AI (config section i18n). Ganti → persist
    // (localStorage + config.json via setLang) → reload: app.js punya banyak
    // state modul, sweep tanpa reload tidak memadai.
    const langSel = document.getElementById("cfg-lang");
    if (langSel) {
      langSel.value = window.__i18n ? window.__i18n.getLang() : "id";
      langSel.addEventListener("change", () => {
        const v = langSel.value === "en" ? "en" : "id";
        let reloaded = false;
        const reload = () => {
          if (reloaded) return;
          reloaded = true;
          location.reload();
        };
        if (window.__i18n && typeof window.__i18n.setLang === "function") {
          langSel.disabled = true;
          const pending = window.__i18n.setLang(v);
          if (pending && typeof pending.finally === "function") {
            pending.finally(reload);
            setTimeout(reload, 1000);
            return;
          }
        }
        reload();
      });
    }

    const camToggle = document.getElementById("use-camera");
    const camStatus = document.getElementById("camera-status");
    function setCamStatus(text, cls) {
      if (!camStatus) return;
      camStatus.textContent = text;
      camStatus.className = "note-status" + (cls ? " " + cls : "");
    }
    if (camToggle) {
      camToggle.checked = !!CAMERA.enabled;
      camToggle.addEventListener("change", async (e) => {
        const on = e.target.checked;
        if (on) {
          if (!window.cameraPresence) {
            e.target.checked = false;
            setCamStatus(__t("cfg.camModuleMissing"), "err");
            return;
          }

          e.target.disabled = true;
          setCamStatus(__t("cfg.camStarting"), "busy");
          try {
            await window.cameraPresence.start(
              Object.assign({}, CAMERA, { awayHiddenMs: EVENTS.awayHiddenMs }),
            );
            setCamStatus(__t("cfg.camOn"), "ok");
          } catch (err) {
            console.error("[camera] start gagal:", err);
            e.target.checked = false;
            setCamStatus(
              __t("sys.errGeneric", { msg: err && err.message ? err.message : err }),
              "err",
            );
          } finally {
            e.target.disabled = false;
          }
        } else {
          if (window.cameraPresence) window.cameraPresence.stop();
          setCamStatus(__t("cfg.camOff"), "");
          applyFallbackPresence(!document.hidden);
        }
      });
    }

    const drop = $("#model-drop");
    const pickBtn = $("#btn-pick-model");
    const folderInput = $("#input-model-folder");
    const nameInput = $("#input-model-name");
    const modelList = $("#model-list");

    let modelListRevision = 0;
    async function refreshModels() {
      const revision = ++modelListRevision;
      try {
        const models = await window.__transport.modelList();
        if (revision !== modelListRevision) return;
        modelList.innerHTML = "";
        if (!models.length) {
          modelList.innerHTML =
            '<div class="conn-hint">' + __t("cfg.noModelsYet") + "</div>";
        }
        for (const name of models) {
          const item = document.createElement("div");
          item.className = "model-item";
          // Tandai model yang sedang dimuat — user dengan banyak model tidak
          // perlu menebak mana yang live.
          const isActive = !!state.model && characterFolderName() === name;
          if (isActive) item.classList.add("active");
          item.innerHTML = `<span class="m-name">${esc(name)}${isActive ? ` <span class="m-active">${__t("model.activeMark")}</span>` : ""}</span>
            <span class="m-actions">
              <button class="load" data-name="${esc(name)}"${isActive ? " disabled" : ""}>${__t("model.load")}</button>
              <button class="del" data-name="${esc(name)}">${__t("sheet.del")}</button>
            </span>`;
          item
            .querySelector(".load")
            .addEventListener("click", () => loadUserModel(name));
          item.querySelector(".del").addEventListener("click", async () => {
            if (!confirm(__t("cfg.delModelConfirm", { name }))) return;
            try {
              await refreshApiBase();
              const response = await fetch(API + "/api/model/" + encodeURIComponent(name), {
                method: "DELETE",
              });
              if (!response.ok) throw new Error("HTTP " + response.status);
            } catch (e) {
              window.showToast?.(__t("sys.errGeneric", { msg: e.message }), "error");
              return;
            }
            deleteCharacterSheet(name);
            if (characterFolderName() === name) {
              await loadModel();
            }
            await refreshModels();
          });
          modelList.appendChild(item);
        }
      } catch (e) {
        if (revision !== modelListRevision) return;
        console.error("[model] list", e);
        modelList.textContent = __t("cfg.modelListError");
        const retry = document.createElement("button");
        retry.className = "mini-btn";
        retry.textContent = __t("api.retry");
        retry.addEventListener("click", refreshModels);
        modelList.appendChild(retry);
      }
    }

    async function assertCubism4(path) {
      try {
        const r = await fetch(API + "/" + path);
        if (!r.ok) return true;
        const j = await r.json();
        if (j && j.Version === 3) {
          console.warn(
            '[model] "' +
              path +
              '" is Cubism 3 — applying moc version-stamp shim (no Editor needed).',
          );
        }
      } catch (e) {
        /* non-JSON — let loadModel report */
      }
      return true;
    }

    let modelChoice = 0;
    async function loadUserModel(name) {
      const choice = ++modelChoice;
      showLoader(__t("cfg.loadingCharacter", { name }));
      try {
        const path = await resolveModel3(name);
        if (!path) throw new Error("tidak ada *.model3.json");
        if (!(await assertCubism4(path))) {
          hideLoader();
          return;
        }
        if (choice !== modelChoice) return;
        await loadModel(path, true);
        if (state.model) nameInput.value = "";
      } catch (e) {
        console.error("[model] load", e);
        alert(__t("sys.errLoadModel", { msg: e.message }));
      } finally {
        if (choice === modelChoice) hideLoader();
      }
    }

    async function resolveModel3(name) {
      await refreshApiBase();
      const r = await fetch(
        API + "/api/model/path?name=" + encodeURIComponent(name),
      );
      if (r.ok) {
        const d = await r.json();
        return d.path || null;
      }
      return null;
    }

    function abToBase64(buf) {
      const u = new Uint8Array(buf);
      let s = "";
      const CH = 0x8000;
      for (let i = 0; i < u.length; i += CH) {
        s += String.fromCharCode.apply(null, u.subarray(i, i + CH));
      }
      return btoa(s);
    }

    async function uploadFolder(files, name) {
      const manifest = Array.from(files).find(f => /\.model3\.json$/i.test(f.name));
      if (!manifest) throw new Error(__t("cfg.missingManifest"));
      const folder = (manifest.webkitRelativePath || manifest.relativePath || "").split("/")[0];
      name = (name.trim() || folder || manifest.name.replace(/\.model3\.json$/i, ""))
        .replace(/[^\p{L}\p{N}_-]+/gu, "_");
      const payload = { name, files: [] };
      for (const f of files) {
        const rel = f.webkitRelativePath || f.relativePath || f.name;
        const buf = await f.arrayBuffer();
        payload.files.push({ path: rel, base64: abToBase64(buf) });
      }
      showLoader(__t("sys.uploadingFiles", { n: payload.files.length }));
      await refreshApiBase();
      const r = await fetch(API + "/api/model/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "upload gagal");
      return name;
    }

    function showLoader(text) {
      const p = $("#loader p");
      if (p) p.textContent = text;
      $("#loader").classList.remove("done", "fade-out", "hidden");
    }
    function hideLoader() {
      $("#loader").classList.add("done");
      setTimeout(() => $("#loader").classList.add("fade-out"), 300);
      setTimeout(() => $("#loader").classList.add("hidden"), 950);
    }

    // Impor folder model lewat dialog NATIVE (shell Lumimi, via IPC
    // import_model_dialog): folder DISALIN langsung di disk oleh core — tanpa
    // upload base64 lewat WebView (folder model besar melampaui batas body
    // HTTP dan WebView2 memutus koneksi: "Failed to fetch"). Return true bila
    // alur dialog selesai (sukses/batal/error validasi) — caller tak perlu
    // fallback; false bila shell tak tersedia (dev browser) → alur lama.
    async function importModelViaDialog() {
      const w = window.__transport;
      if (!w || typeof w.modelImportDialog !== "function") return false;
      let r;
      try {
        r = await w.modelImportDialog(nameInput.value);
      } catch (e) {
        return false;
      }
      if (!r) return false;
      if (r.cancelled) return true;
      if (r.ok && r.name) {
        showLoader(__t("cfg.loadingCharacter", { name: r.name }));
        await refreshModels();
        loadUserModel(r.name);
        return true;
      }
      if (r.error) {
        alert(__t("sys.errUpload", { msg: r.error }));
        hideLoader();
        return true;
      }
      return false;
    }

    if (pickBtn)
      pickBtn.addEventListener("click", async () => {
        if (await importModelViaDialog()) return;
        folderInput && folderInput.click();
      });

    const emptyFolderBtn = $("#btn-empty-folder");
    if (emptyFolderBtn)
      emptyFolderBtn.addEventListener("click", async () => {
        if (await importModelViaDialog()) return;
        folderInput && folderInput.click();
      });
    const emptyZipBtn = $("#btn-empty-zip");
    if (emptyZipBtn)
      emptyZipBtn.addEventListener("click", () => {
        const z = $("#input-model-zip");
        if (z) z.click();
      });
    if (folderInput)
      folderInput.addEventListener("change", async () => {
        if (!folderInput.files || !folderInput.files.length) return;
        try {
          const n = await uploadFolder(folderInput.files, nameInput.value);
          await refreshModels();
          loadUserModel(n);
        } catch (e) {
          alert(__t("sys.errUpload", { msg: e.message }));
          hideLoader();
        } finally {
          folderInput.value = "";
        }
      });

    const zipBtn = $("#btn-pick-zip");
    const zipInput = $("#input-model-zip");
    if (zipBtn)
      zipBtn.addEventListener("click", () => zipInput && zipInput.click());
    if (zipInput)
      zipInput.addEventListener("change", async () => {
        const f = zipInput.files && zipInput.files[0];
        if (!f) return;
        try {
          const nameFromZip = nameInput.value.trim() || f.name.replace(/\.zip$/i, "");
          const buf = await f.arrayBuffer();
          const b64 = abToBase64(buf);
          showLoader(__t("cfg.loadingCharacter", { name: nameFromZip }));
          await refreshApiBase();
          const r = await fetch(API + "/api/model/import-zip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: nameFromZip, base64: b64 }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || "extract gagal");
          await refreshModels();
          if (!(await assertCubism4(d.path))) {
            hideLoader();
            return;
          }
          await loadModel(d.path, true);
          if (state.model) nameInput.value = "";
        } catch (e) {
          alert(__t("cfg.errZip", { msg: e.message }));
        } finally {
          hideLoader();
          zipInput.value = "";
        }
      });
    if (drop) {
      ["dragenter", "dragover"].forEach((ev) =>
        drop.addEventListener(ev, (e) => {
          e.preventDefault();
          drop.classList.add("drag");
        }),
      );
      ["dragleave", "drop"].forEach((ev) =>
        drop.addEventListener(ev, (e) => {
          e.preventDefault();
          drop.classList.remove("drag");
        }),
      );
      drop.addEventListener("drop", async (e) => {
        const items = e.dataTransfer && e.dataTransfer.items;
        let files = e.dataTransfer && e.dataTransfer.files;

        if (items && items.length && items[0].webkitGetAsEntry) {
          const entries = [];
          for (const it of items) {
            const en = it.webkitGetAsEntry();
            if (en) entries.push(en);
          }
          const collected = [];
          const walk = (entry, base) =>
            new Promise((res) => {
              if (entry.isFile) {
                entry.file((f) => {
                  f.relativePath = base + entry.name;
                  collected.push(f);
                  res();
                });
              } else if (entry.isDirectory) {
                const reader = entry.createReader();
                const read = () =>
                  reader.readEntries(async (ents) => {
                    if (!ents.length) return res();
                    for (const c of ents)
                      await walk(c, base + entry.name + "/");
                    read();
                  });
                read();
              } else res();
            });
          for (const en of entries) await walk(en, "");
          if (collected.length) {
            try {
              const n = await uploadFolder(collected, nameInput.value);
              await refreshModels();
              loadUserModel(n);
            } catch (err) {
              alert(__t("sys.errUpload", { msg: err.message }));
              hideLoader();
            }
          }
        } else if (files && files.length) {
          try {
            const n = await uploadFolder(files, nameInput.value);
            await refreshModels();
            loadUserModel(n);
          } catch (err) {
            alert(__t("sys.errUpload", { msg: err.message }));
            hideLoader();
          }
        }
      });
    }
    refreshModels();

    const inspectBtn = $("#btn-inspect");
    if (inspectBtn)
      inspectBtn.addEventListener("click", () => {
        if (!state.model) {
          alert(__t("cfg.loadFirst"));
          return;
        }
        showLoader("Menganalisis model...");
        setTimeout(() => {
          const sheet = inspectModel();
          hideLoader();
          if (sheet) {
            paintModelStatus();
            try {
              refreshSheetUI();
            } catch (e) {}
            alert(
              __t("cfg.inspectOk", {
                params: sheet.paramCount,
                emotions: Object.keys(sheet.supportedEmotions).length,
                accessories: sheet.accessories.length,
                exprs: sheet.nativeExpressions.length,
                groups: sheet.motionGroups.length,
              }),
            );
          } else {
            alert(__t("cfg.inspectFail"));
          }
        }, 100);
      });

    const noteBox = $("#input-user-note");
    const noteStatus = $("#note-status");
    if (noteBox) {
      noteBox.addEventListener("keydown", (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
          ev.preventDefault();
          cfgEls.btn.click();
        }
      });

      noteBox.addEventListener("input", () => {
        const n = noteBox.value.length;
        noteBox.dataset.edited = "true";
        noteStatus.textContent = n > MAX_USER_NOTE * 0.8 ? n + "/" + MAX_USER_NOTE : "";
      });
    }

    const cfgEls = {
      displayName: $("#cfg-display-name"),
      blink: $("#cfg-blink"),
      idle: $("#cfg-idle"),
      framing: $("#cfg-framing"),
      pitch: $("#cfg-tts-pitch"),
      pitchOut: $("#cfg-tts-pitch-out"),
      rate: $("#cfg-tts-rate"),
      rateOut: $("#cfg-tts-rate-out"),
      nasal: $("#cfg-tts-nasal"),
      nasalOut: $("#cfg-tts-nasal-out"),
      lang: $("#cfg-tts-lang"),
      sysVoice: $("#cfg-tts-sysvoice"),
      ttsProvider: $("#cfg-tts-provider"),
      ttsEndpoint: $("#cfg-tts-endpoint"),
      ttsKey: $("#cfg-tts-key"),
      ttsVoice: $("#cfg-tts-voice"),
      ttsVoiceFree: $("#cfg-tts-voice-free"),
      ttsModel: $("#cfg-tts-model"),
      ttsModelFree: $("#cfg-tts-model-free"),
      ttsStyle: $("#cfg-tts-style"),
      ttsStylePick: $("#cfg-tts-style-pick"),
      ttsHemat: $("#cfg-tts-hemat"),
      btn: $("#btn-save-cfg"),
      btnVoice: $("#btn-save-cfg-voice"),
      test: $("#btn-test-voice"),
      status: $("#cfg-status"),
      statusVoice: $("#cfg-status-voice"),
      modelStatus: $("#cfg-model-status"),
      activeLine: $("#tts-active-line"),
      bgColor: $("#cfg-bg-color"),
      bgDim: $("#cfg-bg-dim"),
      bgDimOut: $("#cfg-bg-dim-out"),
      bgFile: $("#cfg-bg-file"),
      bgPick: $("#btn-bg-pick"),
      bgClear: $("#btn-bg-clear"),
      bgReset: $("#btn-bg-reset"),
      gazeSection: $("#cfg-gaze"),
      gazeHead: $("#cfg-gaze-head"),
      gazeHeadOut: $("#cfg-gaze-head-out"),
      gazeEyes: $("#cfg-gaze-eyes"),
      gazeEyesOut: $("#cfg-gaze-eyes-out"),
      gazeBody: $("#cfg-gaze-body"),
      gazeBodyOut: $("#cfg-gaze-body-out"),
    };

    let bgImageDraft;
    let bgRequest = 0;
    function setCfgStatus(msg, kind, el = cfgEls.status) {
      el.textContent = msg;
      el.className = "note-status" + (kind ? " " + kind : "");
    }
    const voiceStatus = (msg, kind) => setCfgStatus(msg, kind, cfgEls.statusVoice);
    let characterRevision = 0, voiceRevision = 0;
    $("#character-settings").addEventListener("input", () => {
      characterRevision++;
      setCfgStatus(__t("cfg.notSaved"));
    });
    $('[data-pane="suara"]').addEventListener("input", () => {
      voiceRevision++;
      voiceTest?.abort();
      voiceStatus(__t("cfg.notSaved"));
    });

    /** Status strip "Model Aktif": identitas + keberadaan sheet, digambar
     * dari state yang sudah ada di memori — buka panel = langsung benar,
     * tanpa klik. */
    function paintModelStatus() {
      const el = cfgEls.modelStatus;
      if (!el) return;
      el.textContent = "";
      const modelName = characterFolderName();
      $("#character-settings").hidden = $("#voice-style").hidden = !state.model;
      $("#stage-settings").classList.toggle("hidden", !state.model);
      $("#voice-scope").textContent = __t(state.model ? "cfg.voiceSaveHint" : "cfg.voiceWithoutCharacter");
      $("#voice-style-title").textContent = __t("cfg.voiceStyleTitle", { name: characterName() });
      const name = document.createElement("strong");
      name.textContent = modelName || __t("cfg.statusNoModel");
      el.appendChild(name);
      let sheet = null;
      try {
        sheet = state.lastSheet || loadCharacterSheet();
      } catch (e) {}
      const sheetLine = document.createElement("span");
      sheetLine.className = "cfg-status-sheet" + (sheet ? " ok" : " warn");
      sheetLine.textContent = sheet
        ? __t("cfg.statusSheetOk")
        : __t("cfg.statusSheetNone");
      el.appendChild(sheetLine);
    }

    function paintConfigForm(cfg) {
      const c = normalizeModelConfig(cfg);
      if (cfgEls.displayName) {
        cfgEls.displayName.value = c.displayName;

        cfgEls.displayName.placeholder = characterFolderName() || __t("cfg.displayNamePh");
      }
      if (cfgEls.blink) cfgEls.blink.checked = c.blink;
      if (cfgEls.idle) cfgEls.idle.checked = c.idle;
      if (cfgEls.framing) cfgEls.framing.value = c.framing;
      if (cfgEls.pitch) cfgEls.pitch.value = String(c.ttsPitch);
      if (cfgEls.rate) cfgEls.rate.value = String(c.ttsRate);
      if (cfgEls.nasal) cfgEls.nasal.value = String(c.ttsNasal);

      if (cfgEls.pitchOut) cfgEls.pitchOut.textContent = c.ttsPitch.toFixed(2);
      if (cfgEls.rateOut) cfgEls.rateOut.textContent = c.ttsRate.toFixed(2);
      if (cfgEls.nasalOut) cfgEls.nasalOut.textContent = c.ttsNasal.toFixed(2);
      for (const [k, el, out] of [
        ["gazeHead", cfgEls.gazeHead, cfgEls.gazeHeadOut],
        ["gazeEyes", cfgEls.gazeEyes, cfgEls.gazeEyesOut],
        ["gazeBody", cfgEls.gazeBody, cfgEls.gazeBodyOut],
      ]) {
        if (el) el.value = String(c[k]);
        if (out) out.textContent = Number(c[k]).toFixed(2);
      }
      if (cfgEls.lang) {
        const has = Array.prototype.some.call(
          cfgEls.lang.options,
          (o) => o.value === c.ttsLang,
        );
        if (!has) {
          const opt = document.createElement("option");
          opt.value = c.ttsLang;
          opt.textContent = c.ttsLang + " " + __t("cfg.savedSuffix");
          cfgEls.lang.appendChild(opt);
        }
        cfgEls.lang.value = c.ttsLang;
      }
      if (cfgEls.sysVoice) cfgEls.sysVoice.value = c.ttsVoiceName || "";

      bgRequest++;
      bgImageDraft = undefined;
      if (cfgEls.bgColor) {
        cfgEls.bgColor.value = c.bgColor || "#242540";
        cfgEls.bgColor.toggleAttribute("data-theme-default", !c.bgColor);
      }
      if (cfgEls.bgDim) cfgEls.bgDim.value = String(c.bgDim);
      if (cfgEls.bgDimOut) cfgEls.bgDimOut.textContent = c.bgDim.toFixed(2);
      paintModelStatus();
    }
    refreshConfigForm = () => {
      voiceTest?.abort();
      $("#import-character").open = !state.model;
      setCfgStatus("");
      voiceStatus("");
      paintConfigForm(currentModelConfig());
    };

    function readConfigForm() {
      return {
        displayName: cfgEls.displayName.value,
        blink: cfgEls.blink.checked,
        idle: cfgEls.idle.checked,
        framing: cfgEls.framing.value,
        gazeHead: Number(cfgEls.gazeHead.value),
        gazeEyes: Number(cfgEls.gazeEyes.value),
        gazeBody: Number(cfgEls.gazeBody.value),
        bgColor: cfgEls.bgColor.hasAttribute("data-theme-default") ? "" : cfgEls.bgColor.value,
        bgDim: Number(cfgEls.bgDim.value),
        ...(bgImageDraft !== undefined && { bgImage: bgImageDraft }),
      };
    }
    function readVoiceStyle() {
      return {
        ttsPitch: Number(cfgEls.pitch.value),
        ttsRate: Number(cfgEls.rate.value),
        ttsNasal: Number(cfgEls.nasal.value),
        ttsLang: cfgEls.lang.value,
        ...(cfgEls.sysVoice.selectedIndex >= 0 && { ttsVoiceName: cfgEls.sysVoice.value }),
      };
    }

    function previewBackground() {
      const draft = readConfigForm();
      cfgEls.bgDimOut.textContent = draft.bgDim.toFixed(2);
      applyStageBackground({ ...currentModelConfig(), ...draft });
    }
    cfgEls.bgColor.addEventListener("input", () => {
      cfgEls.bgColor.removeAttribute("data-theme-default");
      previewBackground();
    });
    cfgEls.bgDim.addEventListener("input", previewBackground);
    if (cfgEls.bgPick && cfgEls.bgFile) {
      cfgEls.bgPick.addEventListener("click", () => cfgEls.bgFile.click());
      cfgEls.bgFile.addEventListener("change", () => {
        const file = cfgEls.bgFile.files && cfgEls.bgFile.files[0];
        if (!file) return;
        cfgEls.bgFile.value = "";
        const request = ++bgRequest;
        if (file.size > 3 * 1024 * 1024) {
          setCfgStatus(__t("cfg.imgTooBig"), "err");
          return;
        }
        const reader = new FileReader();
        const fail = () => {
          if (request === bgRequest) setCfgStatus(__t("cfg.imgReadFail"), "err");
        };
        reader.onload = async () => {
          const image = new Image();
          const src = normalizeModelConfig({ bgImage: reader.result }).bgImage;
          if (!src) return fail();
          image.src = src;
          try { await image.decode(); } catch { return fail(); }
          if (request !== bgRequest) return;
          characterRevision++;
          bgImageDraft = src;
          previewBackground();
          setCfgStatus(__t("cfg.imgLoaded"), "");
        };
        reader.onerror = fail;
        reader.readAsDataURL(file);
      });
    }
    if (cfgEls.bgClear) {
      cfgEls.bgClear.addEventListener("click", () => {
        bgRequest++;
        characterRevision++;
        bgImageDraft = "";
        previewBackground();
        setCfgStatus(__t("cfg.imgRemoved"), "");
      });
    }
    if (cfgEls.bgReset) {
      cfgEls.bgReset.addEventListener("click", () => {
        bgRequest++;
        characterRevision++;
        bgImageDraft = "";
        cfgEls.bgColor.value = "#242540";
        cfgEls.bgColor.toggleAttribute("data-theme-default", true);
        cfgEls.bgDim.value = String(MODEL_CONFIG_DEFAULTS.bgDim);
        previewBackground();
        setCfgStatus(__t("cfg.bgReset"), "");
      });
    }

    if (cfgEls.pitch && cfgEls.pitchOut) {
      cfgEls.pitch.addEventListener("input", () => {
        cfgEls.pitchOut.textContent = Number(cfgEls.pitch.value).toFixed(2);
      });
    }
    if (cfgEls.rate && cfgEls.rateOut) {
      cfgEls.rate.addEventListener("input", () => {
        cfgEls.rateOut.textContent = Number(cfgEls.rate.value).toFixed(2);
      });
    }
    if (cfgEls.nasal && cfgEls.nasalOut) {
      cfgEls.nasal.addEventListener("input", () => {
        cfgEls.nasalOut.textContent = Number(cfgEls.nasal.value).toFixed(2);
      });
    }

    // Gain gaze: live-apply ke view saat digeser (persist lewat tombol
    // Simpan — readConfigForm → saveModelConfig, pola sama dengan bg).
    for (const [k, el, out] of [
      ["gazeHead", cfgEls.gazeHead, cfgEls.gazeHeadOut],
      ["gazeEyes", cfgEls.gazeEyes, cfgEls.gazeEyesOut],
      ["gazeBody", cfgEls.gazeBody, cfgEls.gazeBodyOut],
    ]) {
      if (el && out) {
        el.addEventListener("input", () => {
          out.textContent = Number(el.value).toFixed(2);
          if (state.modelConfig) {
            state.modelConfig[k] = Number(el.value);
            state.gazeGain = {
              head: state.modelConfig.gazeHead,
              eyes: state.modelConfig.gazeEyes,
              body: state.modelConfig.gazeBody,
            };
            window.__live2dView.setGazeGain(state.gazeGain);
          }
        });
      }
    }

    if (cfgEls.blink)
      cfgEls.blink.addEventListener("change", () => {
        state.blinkEnabled = !!cfgEls.blink.checked;
        setCfgStatus(__t("cfg.notSaved"), "");
      });
    if (cfgEls.idle)
      cfgEls.idle.addEventListener("change", () => {
        state.idleEnabled = !!cfgEls.idle.checked;
        if (!state.idleEnabled) stopPackReaction();
        setCfgStatus(__t("cfg.notSaved"), "");
      });
    if (cfgEls.framing)
      cfgEls.framing.addEventListener("change", () => {
        if (state.model) {
          try {
            frameModel(cfgEls.framing.value);
          } catch (e) {}
        }
        setCfgStatus(__t("cfg.notSaved"), "");
      });

    function hasSavedVoiceKey() {
      const address = value => (value || "").trim().replace(/\/+$/, "");
      return TTS_CFG.apiKey && TTS_CFG.provider === cfgEls.ttsProvider.value &&
        address(TTS_CFG.endpoint) === address(cfgEls.ttsEndpoint.value);
    }

    function validateVoice() {
      const p = cfgEls.ttsProvider.value;
      if (TTS_NEEDS_ENDPOINT[p]) {
        const endpoint = cfgEls.ttsEndpoint.value.trim();
        try {
          if (!/^https?:$/.test(new URL(endpoint).protocol)) throw new Error();
        } catch {
          cfgEls.ttsEndpoint.focus();
          voiceStatus(__t(endpoint ? "cfg.invalidEndpoint" : "cfg.needEndpoint"), "err");
          return false;
        }
      }
      if (TTS_NEEDS_KEY[p] && !cfgEls.ttsKey.value.trim() && !hasSavedVoiceKey()) {
        cfgEls.ttsKey.focus();
        voiceStatus(__t("cfg.needKey"), "err");
        return false;
      }
      return true;
    }

    async function saveSettingsFlow(event) {
      const voice = event.currentTarget === cfgEls.btnVoice;
      if (voice && !validateVoice()) return;
      const model = state.model;
      const status = voice ? voiceStatus : setCfgStatus;
      const edited = voice ? voiceRevision : characterRevision;
      cfgEls.btn.disabled = cfgEls.btnVoice.disabled = true;
      if (voice) voiceTest?.abort();
      status(__t("sys.saving"));
      try {
        if (voice) {
          const draft = readTTSForm();
          const style = readVoiceStyle();
          if (!draft.apiKey) delete draft.apiKey;
          const r = await fetch(API + "/api/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "saveTTS", tts: draft }),
          });
          const d = await r.json();
          if (!r.ok || !d.tts) throw new Error(d.error || "HTTP " + r.status);
          window.__ttsCfg = TTS_CFG = d.tts;
          if (voiceRevision === edited) paintTTSForm(TTS_CFG);
          if (model && model === state.model) {
            await saveModelConfig(style, { voiceOnly: true });
          }
        } else {
          const note = noteBox.dataset.edited ? noteBox.value : undefined;
          const saved = await saveModelConfig(readConfigForm(), { note });
          if (state.model !== model || characterRevision !== edited) return;
          if (note === noteBox.value) delete noteBox.dataset.edited;
          cfgEls.displayName.value = saved.displayName;
          bgImageDraft = undefined;
        }
        if (model !== state.model || (voice ? voiceRevision : characterRevision) !== edited) return;
        paintModelStatus();
        status(__t("sys.saved"), "ok");
      } catch (e) {
        if (model === state.model) status(__t("sys.errGeneric", { msg: e.message }), "err");
      } finally {
        cfgEls.btn.disabled = cfgEls.btnVoice.disabled = false;
      }
    }
    if (cfgEls.btn) cfgEls.btn.addEventListener("click", saveSettingsFlow);
    if (cfgEls.btnVoice)
      cfgEls.btnVoice.addEventListener("click", saveSettingsFlow);

    cfgEls.test.addEventListener("click", async () => {
      if (voiceTest) { voiceTest.abort(); return; }
      if (!validateVoice()) return;
      const policy = window.__speech;
      if (policy?.current() || state.talking || window.voiceInput?.isBusy()) {
        voiceStatus(__t("cfg.voiceBusy"));
        return;
      }
      const text = __t(TTS_LOCAL[cfgEls.ttsProvider.value] ? "cfg.voiceSampleJa" : "cfg.voiceSample");
      const claim = policy?.request({ cls: "direct", text }).claim;
      const test = voiceTest = new AbortController();
      const { signal } = test;
      claim?.onPreempted(() => test.abort());
      const timer = setTimeout(() => test.abort("timeout"), 45000);
      cfgEls.test.textContent = __t("cfg.stopTest");
      voiceStatus(__t("cfg.testingVoice"));
      try {
        const style = readVoiceStyle();
        if (ttsFormRemoteActive()) {
          await ttsTestRemote({
            ...readTTSForm(), pitch: style.ttsPitch, rate: style.ttsRate, nasal: style.ttsNasal,
            lang: detectTextLang(text).split("-")[0],
          }, text, signal);
        } else {
          await new Promise((resolve, reject) => {
            if (!window.speechSynthesis) throw new Error(__t("cfg.noSystemVoice"));
            const u = browserUtterance(text, style);
            u.onend = resolve;
            u.onerror = () => reject(new Error(__t("cfg.noSystemVoice")));
            signal.addEventListener("abort", () => {
              speechSynthesis.cancel();
              reject(signal.reason);
            }, { once: true });
            speechSynthesis.speak(u);
          });
        }
        if (!signal.aborted) voiceStatus(__t("cfg.voiceOk"), "ok");
      } catch (e) {
        if (!signal.aborted) voiceStatus(__t("cfg.voiceFail", { msg: e.message }), "err");
      } finally {
        clearTimeout(timer);
        if (claim?.isActive()) policy.release(claim.id);
        if (signal.reason === "timeout") voiceStatus(__t("cfg.voiceTimeout"), "err");
        else if (signal.aborted && cfgEls.statusVoice.textContent === __t("cfg.testingVoice")) voiceStatus("");
        cfgEls.test.textContent = __t("cfg.testVoice");
        voiceTest = null;
      }
    });

    // ── Mesin Suara (TTS) — global, disimpan di config.json ──────
    const TTS_PROVIDERS = [
      "auto",
      "supertonic",
      "voicevox",
      "aivisspeech",
      "browser",
      "gradio",
      "openai",
      "elevenlabs",
      "gemini",
      "custom",
    ];
    // Provider yang butuh endpoint (gradio/openai/custom) vs cukup apiKey
    // (elevenlabs/gemini — endpoint bawaan). browser tak butuh apa pun.
    // openai: key OPSIONAL (resmi OpenAI / server auth → Bearer; lokal → kosong).
    const TTS_LOCAL = { voicevox: "http://127.0.0.1:50021", aivisspeech: "http://127.0.0.1:10101" };
    const TTS_NEEDS_ENDPOINT = { gradio: 1, openai: 1, custom: 1, ...TTS_LOCAL };
    const TTS_NEEDS_KEY = { elevenlabs: 1, gemini: 1 };
    const TTS_OPT_KEY = { openai: 1, custom: 1 };
    // Provider yang benar-benar remote (butuh endpoint/key) — "auto" dan
    // "supertonic" lokal, jadi kolom remote tidak pernah relevan untuk mereka.
    const TTS_REMOTE_PROVIDERS = {
      ...TTS_LOCAL,
      gradio: 1,
      openai: 1,
      elevenlabs: 1,
      gemini: 1,
      custom: 1,
    };

    function readTTSForm() {
      const provider = cfgEls.ttsProvider.value;
      return {
        provider,
        endpoint: TTS_NEEDS_ENDPOINT[provider] ? cfgEls.ttsEndpoint.value.trim() : "",
        apiKey: TTS_NEEDS_KEY[provider] || TTS_OPT_KEY[provider] ? cfgEls.ttsKey.value.trim() : "",
        voice: provider === "browser" ? "" : ttsVoiceValue(),
        model: TTS_REMOTE_PROVIDERS[provider] ? ttsModelValue() : "",
        style: provider === "gemini" || provider === "openai" ? cfgEls.ttsStyle.value.trim() : "",
        hematRequest: !!TTS_REMOTE_PROVIDERS[provider] && cfgEls.ttsHemat.checked,
      };
    }

    // Voice/model bisa berupa dropdown (katalog tersedia) atau input bebas
    // (server tak menyediakan daftar, mis. OpenAI-compat tanpa /v1/audio/voices).
    function ttsVoiceValue() {
      if (!cfgEls.ttsVoice) return "";
      if (cfgEls.ttsVoiceFree && !cfgEls.ttsVoiceFree.hidden)
        return cfgEls.ttsVoiceFree.value.trim();
      return cfgEls.ttsVoice.value === "__free__"
        ? ""
        : cfgEls.ttsVoice.value;
    }
    function ttsModelValue() {
      if (!cfgEls.ttsModel) return "";
      if (cfgEls.ttsModelFree && !cfgEls.ttsModelFree.hidden)
        return cfgEls.ttsModelFree.value.trim();
      return cfgEls.ttsModel.value === "__free__"
        ? ""
        : cfgEls.ttsModel.value;
    }

    function ttsFormRemoteActive() {
      const p = cfgEls.ttsProvider ? cfgEls.ttsProvider.value : "browser";
      if (!p || p === "browser") return false;
      if (TTS_REMOTE_PROVIDERS[p]) return true;
      // supertonic/native: tes lewat server (tanpa prasyarat) — bukan browser.
      if (p === "supertonic" || p === "native") return true;
      // auto mengikuti ENGINE EFEKTIF: SuperTonic tersedia → tes lewat server;
      // fallback browser → tes browser memang benar, karena itulah yang bunyi.
      if (p === "auto") {
        const sup =
          state._mediaStatus && state._mediaStatus.tts
            ? state._mediaStatus.tts.supertonic
            : null;
        return !!(sup && sup.available);
      }
      return false;
    }

    // ── Katalog voice/model dinamis dari /api/tts/options ────────
    let ttsOptionsSeq = 0;
    async function refreshTTSOptions() {
      const p = cfgEls.ttsProvider ? cfgEls.ttsProvider.value : "browser";
      const seq = ++ttsOptionsSeq;
      const keyDraft = readTTSForm().apiKey;
      const q = new URLSearchParams({ provider: p });
      if ((p === "openai" || TTS_LOCAL[p]) && cfgEls.ttsEndpoint)
        q.set("endpoint", cfgEls.ttsEndpoint.value.trim());
      let d = { voices: [], models: [], styles: [] };
      try {
        await refreshApiBase();
        if (seq !== ttsOptionsSeq) return;
        const r = await fetch(API + "/api/tts/options?" + q.toString(), {
          headers: keyDraft ? { "X-TTS-API-Key": keyDraft } : {},
          cache: "no-store",
        });
        if (r.ok) d = await r.json();
      } catch (e) {}
      if (seq !== ttsOptionsSeq) return; // provider ganti lagi — buang hasil lama

      fillTTSSelect(
        cfgEls.ttsVoice,
        cfgEls.ttsVoiceFree,
        d.voices || [],
        ttsVoiceValue(),
        __t("cfg.defaultVoice"),
      );
      fillTTSSelect(
        cfgEls.ttsModel,
        cfgEls.ttsModelFree,
        d.models || [],
        ttsModelValue(),
        __t("cfg.defaultModel"),
      );
      fillTTSStyleSelect(d.styles || []);
    }

    function fillTTSSelect(sel, freeInput, list, savedVal, freeLabel) {
      if (!sel) return;
      sel.textContent = "";
      if (list.length) {
        const def = document.createElement("option");
        def.value = "";
        def.textContent = __t("cfg.pickOr", { label: freeLabel });
        sel.appendChild(def);
        let savedListed = !savedVal;
        for (const it of list) {
          const o = document.createElement("option");
          o.value = it.id;
          o.textContent = it.name || it.id;
          if (savedVal && it.id === savedVal) savedListed = true;
          sel.appendChild(o);
        }
        if (savedVal && !savedListed) {
          const o = document.createElement("option");
          o.value = savedVal;
          o.textContent = savedVal + " " + __t("cfg.savedSuffix");
          sel.appendChild(o);
        }
        sel.value = savedVal || "";
        if (freeInput) freeInput.hidden = true;
      } else {
        // Tanpa katalog → mode input bebas (tetap fleksibel seperti dulu)
        const o = document.createElement("option");
        o.value = "__free__";
        o.textContent = __t("cfg.manualEntry");
        sel.appendChild(o);
        sel.value = "__free__";
        if (freeInput) {
          freeInput.hidden = false;
          freeInput.value = savedVal || "";
        }
      }
    }

    function fillTTSStyleSelect(styles) {
      if (!cfgEls.ttsStylePick) return;
      const current = cfgEls.ttsStyle ? cfgEls.ttsStyle.value.trim() : "";
      const sel = cfgEls.ttsStylePick;
      sel.textContent = "";
      const def = document.createElement("option");
      def.value = "";
      def.textContent = __t("cfg.styleDefault");
      sel.appendChild(def);
      const preset = styles || [];
      let curListed = !current;
      for (const s of preset) {
        const o = document.createElement("option");
        o.value = s;
        o.textContent = s.length > 52 ? s.slice(0, 52) + "…" : s;
        if (current && s === current) curListed = true;
        sel.appendChild(o);
      }
      if (current && !curListed) {
        const o = document.createElement("option");
        o.value = current;
        o.textContent = __t("cfg.styleSaved", { v: current });
        sel.appendChild(o);
      }
      // Pilihan "tulis sendiri" selalu ada di bawah
      const free = document.createElement("option");
      free.value = "__free__";
      free.textContent = __t("cfg.writeStyle");
      sel.appendChild(free);
      sel.value = current ? (curListed ? current : "__free__") : "";
      updateStyleFreeVisibility();
    }

    function updateStyleFreeVisibility() {
      if (!cfgEls.ttsStylePick || !cfgEls.ttsStyle) return;
      const freeMode = cfgEls.ttsStylePick.value === "__free__";
      cfgEls.ttsStyle.hidden = !freeMode;
      if (freeMode && !cfgEls.ttsStyle.value) cfgEls.ttsStyle.focus();
    }

    function paintTTSForm(cfg) {
      if (!cfgEls.ttsProvider) return;
      const p = TTS_PROVIDERS.indexOf(cfg.provider) >= 0 ? cfg.provider : "browser";
      cfgEls.ttsProvider.value = p;
      cfgEls.ttsEndpoint.value = TTS_NEEDS_ENDPOINT[p] ? cfg.endpoint || TTS_LOCAL[p] || "" : "";
      if (cfgEls.ttsKey) {
        // apiKey dari server sudah dimask; placeholder menandakan "tersimpan, tidak berubah"
        cfgEls.ttsKey.value = "";
        cfgEls.ttsKey.placeholder = hasSavedVoiceKey()
          ? __t("cfg.keySaved")
          : __t("cfg.apiKeyPh");
      }
      if (cfgEls.ttsStyle) cfgEls.ttsStyle.value = cfg.style || "";
      if (cfgEls.ttsHemat) cfgEls.ttsHemat.checked = !!cfg.hematRequest;
      // Jangan pakai pilihan layanan sebelumnya selama katalog baru masih dimuat.
      fillTTSSelect(cfgEls.ttsVoice, cfgEls.ttsVoiceFree, [], cfg.voice);
      fillTTSSelect(cfgEls.ttsModel, cfgEls.ttsModelFree, [], cfg.model);
      fillTTSStyleSelect([]);
      paintTTSVisibility();
      refreshTTSOptions();
    }

    function paintTTSVisibility() {
      const p = cfgEls.ttsProvider ? cfgEls.ttsProvider.value : "browser";
      const impact = $("#tts-impact");
      if (impact) {
        const key = p === "auto" ? "impact.ttsAuto"
          : p === "browser" ? "impact.ttsBrowser"
          : p === "supertonic" || p === "native" ? "impact.ttsNative"
          : TTS_LOCAL[p] ? "impact.ttsLocal"
          : p === "gemini" || p === "elevenlabs" ? "impact.ttsCloud"
          : "impact.ttsEndpoint";
        impact.textContent = __t(key);
      }
      // "auto" & "supertonic" jalan in-process/lokal: kolom remote
      // (endpoint/model/key/hemat) tak relevan → disembunyikan, bukan
      // dinonaktifkan — dulu auto menampilkan sisa config provider lama
      // dan terbaca sebagai state aktif yang menyesatkan.
      const remote = !!TTS_REMOTE_PROVIDERS[p];
      const native = p === "auto" || p === "supertonic" || p === "native";
      const needKey = !!TTS_NEEDS_KEY[p];
      // openai: kolom key tampil sebagai opsional (resmi/auth butuh,
      // server lokal tidak) — endpoint tetap tampil.
      const showKey = remote && (needKey || !!TTS_OPT_KEY[p]);
      $$(".tts-remote-row").forEach((el) =>
        el.classList.toggle("hidden", !remote),
      );
      // Voice style F1–M5 justru RELEVAN untuk SuperTonic native (class
      // tts-voice-row sendiri, bukan tts-remote-row). Provider native tampil
      // langsung; "auto" hanya saat SuperTonic benar-benar tersedia —
      // fallback browser tidak memakai voice style apa pun.
      const supAvail = !!(state._mediaStatus && state._mediaStatus.tts
        && state._mediaStatus.tts.supertonic
        && state._mediaStatus.tts.supertonic.available);
      const showVoice = remote || (native && (p !== "auto" || supAvail));
      cfgEls.ttsModel?.closest(".cfg-row")?.classList.toggle("hidden", !remote || !!TTS_LOCAL[p]);
      const voiceRow = cfgEls.ttsVoice
        ? cfgEls.ttsVoice.closest(".cfg-row")
        : null;
      if (voiceRow) voiceRow.classList.toggle("hidden", !showVoice);
      $$(".tts-key-row").forEach((el) =>
        el.classList.toggle("hidden", !showKey),
      );
      // Gemini & ElevenLabs pakai alamat resmi masing-masing; SuperTonic
      // native jalan in-process di core (tanpa endpoint) — endpoint disembunyikan
      // supaya tidak membingungkan.
      const noEndpoint = !remote || needKey || p === "supertonic";
      $$(".tts-endpoint-row").forEach((el) =>
        el.classList.toggle("hidden", noEndpoint),
      );
      // Gaya bicara hanya bermakna untuk Gemini & OpenAI gpt-4o-mini-tts
      $$(".tts-style-row").forEach((el) =>
        el.classList.toggle("hidden", p !== "gemini" && p !== "openai"),
      );
      // Cempreng (nasal) = fitur SuperTonic native — percuma untuk engine lain.
      $(".tts-native-row").classList.toggle("hidden", !native || !showVoice);
      $(".tts-system-row").classList.toggle("hidden", p !== "browser" && (p !== "auto" || supAvail));
      if (cfgEls.ttsEndpoint) {
        cfgEls.ttsEndpoint.placeholder =
          TTS_LOCAL[p] ? TTS_LOCAL[p] : p === "gradio"
            ? "http://127.0.0.1:7860"
            : p === "openai"
              ? __t("cfg.baseEndpoint")
              : __t("cfg.endpointPh");
      }
      paintTTSActiveLine();
    }

    /** "Aktif sekarang": state efektif provider × ketersediaan engine native
     * (dari status media terakhir). Kalau status belum terbaca, baris
     * disembunyikan — bukan mengisi teks tebakan. */
    function paintTTSActiveLine() {
      const el = cfgEls.activeLine;
      if (!el) return;
      const p = cfgEls.ttsProvider ? cfgEls.ttsProvider.value : "browser";
      const media = state._mediaStatus || null;
      let text = "";
      if (p === "auto") {
        if (media) {
          const sup = (media.tts && media.tts.supertonic) || {};
          text = sup.available
            ? __t("cfg.activeSupertonic")
            : __t("cfg.activeBrowserFallback");
        }
      } else if (p === "supertonic" || p === "native") {
        text = __t(media && !media.tts?.supertonic?.available ? "cfg.superMissing" : "cfg.activeSupertonicSel");
      } else if (p === "browser") {
        text = __t("cfg.activeBrowser");
      } else {
        text = __t("cfg.activeRemote", { provider: cfgEls.ttsProvider.selectedOptions[0].textContent });
      }
      el.hidden = !text;
      el.textContent = text;
    }

    // Panel Mesin Native: status model SuperTonic/Whisper + unduhan per-engine
    // (terpisah — bisa salah satu saja atau keduanya). Sumber unduhan resmi:
    // HF Supertone/supertonic-3 & ggerganov/whisper.cpp. Saat ada unduhan
    // berjalan, status di-poll tiap 1 dtk sampai selesai/gagal.
    let mediaPanelTimer = null;
    function setMediaBtn(btn, visible) {
      // Pakai class .hidden (display:none !important) — atribut [hidden]
      // kalah dari .mini-btn { display:inline-flex } di app.css.
      if (btn) btn.classList.toggle("hidden", !visible);
    }
    async function updateTTSNativeStatus() {
      // Sama dengan loadAppConfig: embedded harus menunggu basis loopback
      // (IPC server_port) sebelum fetch pertama, kalau tidak status panel
      // gagal senyap saat boot.
      try { await refreshApiBase(); } catch (e) {}
      const ttsStatus = document.getElementById("media-tts-status");
      const sttStatus = document.getElementById("media-stt-status");
      const ttsBtn = document.getElementById("btn-media-dl-tts");
      const sttBtn = document.getElementById("btn-media-dl-stt");
      const ttsDel = document.getElementById("btn-media-del-tts");
      const sttDel = document.getElementById("btn-media-del-stt");
      if (!ttsStatus || !sttStatus) return;
      let d = null;
      try {
        const r = await fetch(API + "/api/media/status");
        if (r.ok) d = await r.json();
      } catch (e) {}
      if (!d) return;
      // Simpan untuk "Aktif sekarang" & visibilitas baris voice (provider
      // auto membaca ketersediaan SuperTonic dari sini — tanpa fetch
      // tambahan). Repaint penuh, bukan cuma baris aktif: dropdown voice
      // untuk auto harus muncul begitu status "tersedia" terbaca.
      state._mediaStatus = d;
      paintTTSVisibility();

      const sup = (d.tts && d.tts.supertonic) || {};
      const dlTts = (d.downloads && d.downloads.supertonic) || null;
      const laya = document.getElementById("media-laya-status");
      if (laya && d.laya) {
        const dl = d.downloads?.laya;
        const running = dl?.status === "running";
        const failed = dl?.status === "error";
        laya.textContent = running
          ? __t("media.dlRunning", { file: dl.file, pct: dl.total ? Math.round(dl.progress * 100 / dl.total) : 0 })
          : failed ? __t("media.dlError", { msg: dl.error })
          : __t(d.laya.available ? "media.layaReady" : "media.layaMissing");
        setMediaBtn(document.getElementById("btn-media-dl-laya"), !running && (!d.laya.available || failed));
        setMediaBtn(document.getElementById("btn-media-del-laya"), !running && (d.laya.available || failed));
      }
      if (dlTts && dlTts.status === "running") {
        const pct = dlTts.total ? Math.round((dlTts.progress / dlTts.total) * 100) : 0;
        ttsStatus.textContent = __t("media.dlRunning", { file: dlTts.file, pct });
        setMediaBtn(ttsBtn, false);
        setMediaBtn(ttsDel, false);
      } else if (dlTts && dlTts.status === "error") {
        ttsStatus.textContent = __t("media.dlError", { msg: dlTts.error });
        setMediaBtn(ttsBtn, true);
        setMediaBtn(ttsDel, true);
      } else {
        const info = { ok: sup.files_ok || 0, total: sup.files_total || 0, path: sup.path || "" };
        let text = sup.available ? __t("media.filesOk", info) : __t("media.missing", info);
        const others = (sup.other_paths || []).join(" · ");
        if (others) text += " · " + __t("media.alsoAt", { path: others });
        if (sup.available) {
          const rt = sup.runtime || {};
          if (!rt.available) text += __t("media.runtimeMissing");
          const acc = sup.accel || {};
          if (acc.active === "directml") text += __t("media.accelGpu", { adapter: acc.adapter || "DirectML" });
          else if (acc.active === "cpu") text += __t(acc.fallback_error ? "media.accelCpuFallback" : "media.accelCpu");
        }
        ttsStatus.textContent = text;
        setMediaBtn(ttsBtn, !sup.available);
        setMediaBtn(ttsDel, (sup.files_ok || 0) > 0 || (sup.other_paths || []).length > 0);
      }

      const stt = (d.stt) || {};
      const dlSttKey = Object.keys(d.downloads || {}).find((k) => k.startsWith("whisper:"));
      const dlStt = dlSttKey ? d.downloads[dlSttKey] : null;
      const extraModels = (stt.whisperModels || [])
        .filter((m) => m.available && m.name !== (stt.model || "base"))
        .map((m) => "ggml-" + m.name + ".bin");
      if (dlStt && dlStt.status === "running") {
        const pct = dlStt.total ? Math.round((dlStt.progress / dlStt.total) * 100) : 0;
        sttStatus.textContent = __t("media.dlRunning", { file: dlStt.file, pct });
        setMediaBtn(sttBtn, false);
        setMediaBtn(sttDel, false);
      } else if (dlStt && dlStt.status === "error") {
        sttStatus.textContent = __t("media.dlError", { msg: dlStt.error });
        setMediaBtn(sttBtn, true);
        setMediaBtn(sttDel, true);
      } else {
        let text;
        if (stt.available) {
          text = __t("media.sttReady", { model: stt.model || "base" });
          setMediaBtn(sttBtn, false);
        } else if (!stt.compiled) {
          // Build tanpa engine-stt tak bisa memakai model whisper apa pun —
          // jangan tawarkan unduhan yang pasti jadi dead weight.
          text = stt.path
            ? __t("media.sttFileReady", { model: stt.model || "base" })
            : __t("media.sttNoBuild");
          setMediaBtn(sttBtn, false);
        } else {
          text = __t("media.sttMissing", { model: stt.model || "base", path: stt.path || "" });
          setMediaBtn(sttBtn, true);
        }
        if (extraModels.length) text += " · " + __t("media.sttAlso", { list: extraModels.join(", ") });
        sttStatus.textContent = text;
        setMediaBtn(sttDel, !!stt.path || extraModels.length > 0);
      }

      // Unduhan berjalan → poll lagi; semua selesai → berhenti.
      const running = Object.values(d.downloads || {}).some((x) => x.status === "running");
      if (mediaPanelTimer) { clearTimeout(mediaPanelTimer); mediaPanelTimer = null; }
      if (running) mediaPanelTimer = setTimeout(updateTTSNativeStatus, 1000);
    }
    window.__refreshMediaPanel = updateTTSNativeStatus;

    function wireMediaDownloads() {
      const post = (path, payload, statusEl) =>
        fetch(API + path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
          .then((r) => r.json().catch(() => ({})))
          .then((d) => {
            if (d && d.error && statusEl) statusEl.textContent = d.error;
            updateTTSNativeStatus();
          })
          .catch(() => {});
      const confirmDel = (path, payload, statusEl) => {
        if (!confirm(__t("media.delConfirm"))) return;
        post(path, payload, statusEl);
      };
      const layaStatus = document.getElementById("media-laya-status");
      document.getElementById("btn-media-dl-laya")?.addEventListener("click", () =>
        post("/api/media/download", { target: "laya" }, layaStatus));
      document.getElementById("btn-media-del-laya")?.addEventListener("click", () =>
        confirmDel("/api/media/delete", { target: "laya" }, layaStatus));
      const ttsBtn = document.getElementById("btn-media-dl-tts");
      const sttBtn = document.getElementById("btn-media-dl-stt");
      const ttsDel = document.getElementById("btn-media-del-tts");
      const sttDel = document.getElementById("btn-media-del-stt");
      if (ttsBtn) ttsBtn.addEventListener("click", () => post("/api/media/download", { target: "supertonic" }, document.getElementById("media-tts-status")));
      if (sttBtn) sttBtn.addEventListener("click", () => post("/api/media/download", { target: "whisper", model: "base" }, document.getElementById("media-stt-status")));
      // Hapus membersihkan SEMUA lokasi & SEMUA varian (model: "all") —
      // kalau cuma varian aktif, file ggml lain akan jadi sampah tak terlihat.
      if (ttsDel) ttsDel.addEventListener("click", () => confirmDel("/api/media/delete", { target: "supertonic" }, document.getElementById("media-tts-status")));
      if (sttDel) sttDel.addEventListener("click", () => confirmDel("/api/media/delete", { target: "whisper", model: "all" }, document.getElementById("media-stt-status")));
    }
    wireMediaDownloads();
    // Refresh status panel saat boot juga (bukan cuma saat form TTS digambar):
    // tombol memulai hidden di HTML dan baru muncul setelah status asli terbaca,
    // supaya buka-pertama tidak pernah menampilkan tombol tanpa penjelasan.
    updateTTSNativeStatus();

    async function playTestTtsBlob(blob, signal) {
      signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      try {
        const audio = new Audio(url);
        await new Promise((resolve, reject) => {
          audio.onended = resolve;
          audio.onerror = () => reject(new Error(__t("cfg.playBlocked")));
          signal.addEventListener("abort", () => {
            audio.pause();
            reject(signal.reason);
          }, { once: true });
          audio.play().catch(audio.onerror);
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    function ttsTestRemote(ttsDraft, sample, signal) {
      if (!ttsDraft.apiKey) delete ttsDraft.apiKey;
      return fetch(API + "/api/tts/test", {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tts: ttsDraft, sample }),
      }).then(async (r) => {
        const ctype = (r.headers.get("content-type") || "").toLowerCase();
        // Server sukses = audio uji biner — mainkan supaya voice yang
        // dipilih benar-benar terdengar. Gagal = JSON {ok:false,error}.
        if (r.ok && ctype.startsWith("audio/")) {
          return playTestTtsBlob(await r.blob(), signal);
        }
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "HTTP " + r.status);
      });
    }

    if (cfgEls.ttsProvider) {
      cfgEls.ttsProvider.addEventListener("change", () => {
        const provider = cfgEls.ttsProvider.value;
        paintTTSForm(provider === TTS_CFG.provider ? TTS_CFG : { provider });
      });
      cfgEls.ttsEndpoint.addEventListener("input", () => {
        ++ttsOptionsSeq;
        cfgEls.ttsKey.value = "";
        cfgEls.ttsKey.placeholder = __t(hasSavedVoiceKey() ? "cfg.keySaved" : "cfg.apiKeyPh");
      });
      cfgEls.ttsEndpoint.addEventListener("change", () => {
        if (cfgEls.ttsProvider.value === "openai" || TTS_LOCAL[cfgEls.ttsProvider.value]) refreshTTSOptions();
      });
      cfgEls.ttsKey.addEventListener("change", () => {
        if (cfgEls.ttsProvider.value !== "custom") refreshTTSOptions();
      });

      // ── Suara Sistem (Web Speech): dropdown semua voice ter-install ──
      // Daftar voice datang ASINKRON (Chrome mengisinya belakangan), jadi
      // isi ulang tiap event voiceschanged dan pilih ulang nilai tersimpan.
      function refreshSystemVoices() {
        const sel = cfgEls.sysVoice;
        if (!sel || typeof speechSynthesis === "undefined") return;
        const vs = (speechSynthesis.getVoices() || [])
          .slice()
          .sort(
            (a, b) =>
              String(a.lang).localeCompare(String(b.lang)) ||
              String(a.name).localeCompare(String(b.name)),
          );
        const want = sel.value || currentModelConfig().ttsVoiceName;
        sel.innerHTML = "";
        const auto = document.createElement("option");
        auto.value = "";
        auto.textContent = __t("cfg.sysVoiceAuto");
        sel.appendChild(auto);
        for (const v of vs) {
          const o = document.createElement("option");
          o.value = v.name;
          o.textContent = v.name + " — " + v.lang;
          sel.appendChild(o);
        }
        sel.value = want;
      }
      if (cfgEls.sysVoice && typeof speechSynthesis !== "undefined") {
        refreshSystemVoices();
        if (speechSynthesis.addEventListener)
          speechSynthesis.addEventListener(
            "voiceschanged",
            refreshSystemVoices,
          );
      }
      if (cfgEls.ttsVoice)
        cfgEls.ttsVoice.addEventListener("change", () => {
          if (
            cfgEls.ttsVoiceFree &&
            cfgEls.ttsVoice.value !== "__free__"
          )
            cfgEls.ttsVoiceFree.hidden = true;
        });
      if (cfgEls.ttsModel)
        cfgEls.ttsModel.addEventListener("change", () => {
          if (
            cfgEls.ttsModelFree &&
            cfgEls.ttsModel.value !== "__free__"
          )
            cfgEls.ttsModelFree.hidden = true;
        });
      if (cfgEls.ttsStylePick)
        cfgEls.ttsStylePick.addEventListener("change", () => {
          updateStyleFreeVisibility();
          const v = cfgEls.ttsStylePick.value;
          // pilih preset → isi langsung ke input gaya; "__free__" biarkan user mengetik
          if (v !== "__free__" && cfgEls.ttsStyle)
            cfgEls.ttsStyle.value = v;
        });
      // Paint awal; loadAppConfig memanggil ulang lewat __paintTTSForm
      // begitu config dari server tiba.
      paintTTSForm(TTS_CFG);
      window.__paintTTSForm = cfg => { if (!voiceRevision) paintTTSForm(cfg); };
    }

    refreshConfigForm();

    (function initBehaviourPanel() {
      const els = {
        mati: $('[data-profil="mati"]'),
        hidup: $('[data-profil="hidup"]'),
        sedang: $('[data-profil="sedang"]'),
        tenang: $('[data-profil="tenang"]'),
        profilStatus: $("#behaviour-profil-status"),
        idleSpeak: $("#beh-idleSpeak"),
        awaySpeak: $("#beh-awaySpeak"),
        returnSpeak: $("#beh-returnSpeak"),
        quietMs: $("#beh-quietMs"),
        idleMs: $("#beh-idleMs"),
        idleRepeatMs: $("#beh-idleRepeatMs"),
        quietOut: $("#beh-quietMs-out"),
        idleOut: $("#beh-idleMs-out"),
        repeatOut: $("#beh-idleRepeatMs-out"),
        save: $("#btn-beh-save"),
        saveStatus: $("#beh-save-status"),
        countdown: $("#beh-quiet-countdown"),
      };

      // Profil inisiatif: Mati (off total) → Tenang → Sedang → Hidup.
      // Angka di mati/sedang dsb. hanya prefills; yang membuat mati benar-benar
      // mati adalah ketiga boolean false (brain menolak idle/away/return).
      const PROFILE_ROWS = [
        ["mati", els.mati],
        ["tenang", els.tenang],
        ["sedang", els.sedang],
        ["hidup", els.hidup],
      ];
      const PROFILES = {
        mati: {
          quietMs: 1800000,
          idleMs: 1800000,
          idleRepeatMs: 1800000,
          idleSpeak: false,
          awaySpeak: false,
          returnSpeak: false,
        },
        hidup: {
          quietMs: 15000,
          idleMs: 45000,
          idleRepeatMs: 90000,
          idleSpeak: true,
          awaySpeak: true,
          returnSpeak: true,
        },
        sedang: {
          quietMs: 60000,
          idleMs: 180000,
          idleRepeatMs: 300000,
          idleSpeak: true,
          awaySpeak: true,
          returnSpeak: true,
        },
        tenang: {
          quietMs: 1800000,
          idleMs: 1800000,
          idleRepeatMs: 1800000,
          idleSpeak: true,
          awaySpeak: true,
          returnSpeak: true,
        },
      };
      const fmtMs = (ms) => {
        ms = Math.max(0, Math.round(ms));
        if (ms < 1000) return "0 " + __t("live.sec");
        const s = Math.round(ms / 1000);
        if (s < 60) return s + " " + __t("live.sec");
        const m = Math.floor(s / 60),
          r = s % 60;
        if (m < 60) return r ? m + " " + __t("live.min") + " " + r + " " + __t("live.sec") : m + " " + __t("live.min");
        const h = Math.floor(m / 60),
          mr = m % 60;
        return mr ? h + " " + __t("live.hour") + " " + mr + " " + __t("live.min") : h + " " + __t("live.hour");
      };

      window.__agentStartApprox = window.__agentStartApprox || Date.now();
      let countdownTimer = null;

      // Sorotan profil dihitung dari sumber state apa pun (config live saat
      // paint, form saat edit manual) — dipisah dari paintForm supaya
      // perubahan checkbox TIDAK menimpa balik isi form dengan config.
      function updateProfileHighlight(src) {
        const match = (p) =>
          PROFILES[p] &&
          PROFILES[p].idleSpeak === !!src.idleSpeak &&
          PROFILES[p].awaySpeak === !!src.awaySpeak &&
          PROFILES[p].returnSpeak === !!src.returnSpeak &&
          PROFILES[p].quietMs === (Number(src.quietMs) || 0) &&
          PROFILES[p].idleMs === (Number(src.idleMs) || 0) &&
          PROFILES[p].idleRepeatMs === (Number(src.idleRepeatMs) || 0);
        PROFILE_ROWS.forEach(([k, b]) => {
          if (b) b.classList.toggle("active", match(k));
        });
      }

      function paintForm() {
        const e = window.__appEvents || EVENTS;
        if (els.idleSpeak) els.idleSpeak.checked = !!e.idleSpeak;
        if (els.awaySpeak) els.awaySpeak.checked = !!e.awaySpeak;
        if (els.returnSpeak) els.returnSpeak.checked = !!e.returnSpeak;
        if (els.quietMs) {
          els.quietMs.value = Number(e.quietMs) || 0;
          els.quietOut.textContent = fmtMs(Number(e.quietMs) || 0);
        }
        if (els.idleMs) {
          els.idleMs.value = Number(e.idleMs) || 0;
          els.idleOut.textContent = fmtMs(Number(e.idleMs) || 0);
        }
        if (els.idleRepeatMs) {
          els.idleRepeatMs.value = Number(e.idleRepeatMs) || 0;
          els.repeatOut.textContent = fmtMs(Number(e.idleRepeatMs) || 0);
        }

        updateProfileHighlight(e);
      }

      function readForm() {
        return {
          idleSpeak: !!(els.idleSpeak && els.idleSpeak.checked),
          awaySpeak: !!(els.awaySpeak && els.awaySpeak.checked),
          returnSpeak: !!(els.returnSpeak && els.returnSpeak.checked),
          quietMs: Number(els.quietMs && els.quietMs.value) || 0,
          idleMs: Number(els.idleMs && els.idleMs.value) || 0,
          idleRepeatMs: Number(els.idleRepeatMs && els.idleRepeatMs.value) || 0,
        };
      }

      function applyLive(ev) {
        Object.assign(EVENTS, ev);

        try {
          if (typeof resetAgentIdle === "function") resetAgentIdle();
        } catch (e) {}
        if (
          window.__agent &&
          typeof window.__agent.invalidateCapabilityProfile === "function"
        ) {
          /* no-op, kept for clarity */
        }

        window.__agentStartApprox = Date.now();
      }

      function setSaveStatus(msg, kind) {
        if (!els.saveStatus) return;
        els.saveStatus.textContent = msg;
        els.saveStatus.className = "note-status" + (kind ? " " + kind : "");
        if (kind === "ok") window.showToast?.(__t("beh.savedToast"), "success");
        else if (kind === "err") window.showToast?.(msg, "error");
      }

      PROFILE_ROWS.forEach(([k, b]) => {
        if (!b) return;
        b.addEventListener("click", () => {
          const p = PROFILES[k];
          if (els.idleSpeak) els.idleSpeak.checked = !!p.idleSpeak;
          if (els.awaySpeak) els.awaySpeak.checked = !!p.awaySpeak;
          if (els.returnSpeak) els.returnSpeak.checked = !!p.returnSpeak;
          if (els.quietMs) {
            els.quietMs.value = p.quietMs;
            els.quietOut.textContent = fmtMs(p.quietMs);
          }
          if (els.idleMs) {
            els.idleMs.value = p.idleMs;
            els.idleOut.textContent = fmtMs(p.idleMs);
          }
          if (els.idleRepeatMs) {
            els.idleRepeatMs.value = p.idleRepeatMs;
            els.repeatOut.textContent = fmtMs(p.idleRepeatMs);
          }
          PROFILE_ROWS.forEach(([, x]) => x && x.classList.remove("active"));
          b.classList.add("active");
          if (els.profilStatus)
            els.profilStatus.textContent = __t("beh.profil.applied", {
              name: __t("beh.profil." + k),
            });
        });
      });

      if (els.quietMs)
        els.quietMs.addEventListener("input", () => {
          els.quietOut.textContent = fmtMs(Number(els.quietMs.value));
        });
      if (els.idleMs)
        els.idleMs.addEventListener("input", () => {
          els.idleOut.textContent = fmtMs(Number(els.idleMs.value));
        });
      if (els.idleRepeatMs)
        els.idleRepeatMs.addEventListener("input", () => {
          els.repeatOut.textContent = fmtMs(Number(els.idleRepeatMs.value));
        });
      // Checkbox berubah manual → sorotan profil dihitung ulang dari FORM:
      // uncheck ketiganya = Mati, langsung terlihat tanpa menimpa isi form.
      [els.idleSpeak, els.awaySpeak, els.returnSpeak].forEach((c) => {
        if (!c) return;
        c.addEventListener("change", () => updateProfileHighlight(readForm()));
      });

      if (els.save) {
        els.save.addEventListener("click", async () => {
          els.save.disabled = true;
          setSaveStatus(__t("sys.saving"));
          const ev = readForm();
          applyLive(ev);
          try {
            const r = await fetch(API + "/api/config", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "saveEvents", events: ev }),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) throw new Error(d.error || "HTTP " + r.status);
            setSaveStatus(__t("sys.saved"), "ok");

            if (d.events) {
              Object.assign(EVENTS, d.events);
              paintForm();
            }
          } catch (e) {
            setSaveStatus(__t("sys.errGeneric", { msg: e.message }), "err");
          } finally {
            els.save.disabled = false;
          }
        });
      }

      function tickCountdown() {
        const e = window.__appEvents || EVENTS;
        if (els.countdown) {
          if (!e.idleSpeak && !e.awaySpeak && !e.returnSpeak) {
            // Semua inisiatif off — jangan tayangkan hitung mundur yang
            // menyesatkan (masa tenang tak relevan kalau tak ada inisiatif).
            els.countdown.textContent = __t("beh.quietOff");
            return;
          }
          const q = Number(e.quietMs) || 0;
          const elapsed = Date.now() - (window.__agentStartApprox || Date.now());
          const left = q - elapsed;
          if (left > 0)
            els.countdown.textContent = __t("beh.quietLeftLong", { t: fmtMs(left) });
          else
            els.countdown.textContent = __t("beh.quietDoneLong");
        }
      }
      if (countdownTimer) clearInterval(countdownTimer);
      countdownTimer = setInterval(tickCountdown, 1000);
      tickCountdown();

      paintForm();
      // Hook repaint: config server (window.__appEvents) bisa datang SETELAH
      // panel init — tanpa ini form menampilkan default (semua aktif) padahal
      // config aktual bisa "mati", dan panel mengkontradiksi dirinya sendiri
      // (checkbox vs hitung mundur yang di-paint ulang tiap detik).
      window.__paintBehaviourForm = paintForm;
    })();

    (function initLiveStateIndicator() {
      const elP = $("#ls-presence"),
        elM = $("#ls-mood"),
        elQ = $("#ls-quiet");
      if (!elP || !elM || !elQ) return;
      const fmtMs = (ms) => {
        ms = Math.max(0, Math.round(ms));
        if (ms < 1000) return "0 " + __t("live.sec");
        const s = Math.round(ms / 1000);
        if (s < 60) return s + " " + __t("live.sec");
        const m = Math.floor(s / 60),
          r = s % 60;
        if (m < 60) return r ? m + " " + __t("live.min") + " " + r + " " + __t("live.sec") : m + " " + __t("live.min");
        const h = Math.floor(m / 60),
          mr = m % 60;
        return mr ? h + " " + __t("live.hour") + " " + mr + " " + __t("live.min") : h + " " + __t("live.hour");
      };
      function render() {
        const st =
          window.__agent && typeof window.__agent._reactiveState === "function"
            ? window.__agent._reactiveState()
            : null;

        const p = st ? st.presenceState : null;
        elP.textContent = __t(
          p === true ? "live.presence.here" : p === false ? "live.presence.away" : "live.presence.unknown",
        );
        // Warna ikut state (CSS) — hijau mint eksklusif untuk "hadir";
        // "pergi"/"tidak tahu" tidak boleh memancarkan sinyal online.
        elP.dataset.state = p === true ? "here" : p === false ? "away" : "unknown";

        const mood =
          st && st.userMood && st.userMood !== "normal"
            ? st.userMood
            : "netral";
        const src = st && st.moodSource ? " (" + st.moodSource + ")" : "";
        elM.textContent = __t("live.moodVal", { mood, src });

        const q = st ? Number(st.quietMs) || 0 : 0;
        const start = window.__agentStartApprox || Date.now();
        const left = q - (Date.now() - start);
        elQ.textContent = __t("live.quietVal", {
          state: left > 0 ? __t("live.quietLeft", { t: fmtMs(left) }) : __t("live.quietDone"),
        });
      }
      setInterval(render, 1000);
      render();
    })();

    const shEls = {
      summary: $("#sheet-summary"),
      cats: $("#sheet-cats"),
      list: $("#sheet-preset-list"),
      status: $("#sheet-status"),
      analyze: $("#btn-sheet-analyze"),
      reloadFile: $("#btn-sheet-reload-file"),
      reloadStatus: $("#reload-status"),
      name: $("#preset-name"),
      cat: $("#preset-cat"),
      capture: $("#btn-preset-capture"),
      captureInfo: $("#preset-capture-info"),
      values: $("#preset-values"),
      save: $("#btn-preset-save"),
      clear: $("#btn-preset-clear"),
      pStatus: $("#preset-status"),
    };

    let sheetCatFilter = "emosi";

    let draft = { values: {}, parts: {} };

    const presetSliders = $("#preset-param-sliders");
    const presetFreezeInfo = $("#preset-freeze-info");
    const presetStuckIds = new Set();

    if (presetSliders) {
      presetSliders.addEventListener("pointerdown", () =>
        freezeModelForEdit(presetFreezeInfo, true),
      );
    }

    const presetEditorPopup = $("#preset-editor-popup");
    const presetEditorCloseBtn = $("#preset-editor-close");
    const presetEditorOpenBtn = $("#btn-open-preset-editor");

    function openPresetEditor() {
      const sheet = state.lastSheet || loadCharacterSheet();
      paintDraft();
      renderPresetSliders(sheet);
      if (presetEditorPopup) {
        presetEditorPopup.classList.remove("hidden");
        presetEditorPopup.setAttribute("aria-hidden", "false");
      }
    }
    function closePresetEditor() {
      if (presetEditorPopup) {
        presetEditorPopup.classList.add("hidden");
        presetEditorPopup.setAttribute("aria-hidden", "true");
      }
      releasePresetPreview();
    }
    if (presetEditorOpenBtn)
      presetEditorOpenBtn.addEventListener("click", openPresetEditor);
    if (presetEditorCloseBtn)
      presetEditorCloseBtn.addEventListener("click", closePresetEditor);

    // ── Lab Mulut: observability param mulut (eksperimen, bukan kontrol
    // produksi). Klasifikasi window.__mouthCandidates hanyalah DUGAAN dari
    // nama/manifest; kepemilikan sebenarnya ditulis user lewat verdict yang
    // disimpan per model. Model TIDAK dibekukan di sini — SET saat TTS bunyi
    // justru cara mereplikasi freeze mulut.
    const mlPopup = $("#mouth-lab-popup");
    const mlList = $("#mouth-lab-list");
    const mlOpenBtn = $("#btn-open-mouth-lab");
    const mlCloseBtn = $("#mouth-lab-close");
    const mlAddInput = $("#ml-add-input");
    const mlAddBtn = $("#ml-add-btn");
    const mlReleaseAllBtn = $("#ml-release-all");
    const mlStatus = $("#ml-status");
    let mlTimer = null;
    let mlDragging = false;
    const mlModes = {}; // id -> "release" | "set" | "add"
    const mlRows = new Map(); // id -> { cand, ctl } — diisi mlPaint

    function mlStoreKey() {
      return "live2d_mouthlab_" + characterSheetKey().replace("live2d_sheet_", "");
    }
    function mlStoreLoad() {
      try {
        const d = JSON.parse(localStorage.getItem(mlStoreKey()) || "{}");
        return { marks: d.marks || {}, manual: d.manual || [] };
      } catch (e) {
        return { marks: {}, manual: [] };
      }
    }
    function mlStoreSave(store) {
      try {
        localStorage.setItem(mlStoreKey(), JSON.stringify(store));
      } catch (e) {}
    }
    function mlSetStatus(msg) {
      if (mlStatus) mlStatus.textContent = msg || "";
    }

    function mlReleaseOne(id) {
      delete state.overrides[id];
      delete state.mouthLab.offsets[id];
    }

    function mlSyncRow(cand, ctl) {
      const live = readParam(cand.id);
      if (ctl.mode === "release") {
        ctl.valEl.textContent =
          fmtNum(live) + "  [" + fmtNum(cand.min) + ".." + fmtNum(cand.max) + "]";
        if (!mlDragging) ctl.range.value = String(live);
      }
      ctl.heldEl.classList.toggle(
        "on",
        state.overrides[cand.id] != null ||
          state.mouthLab.offsets[cand.id] != null,
      );
    }

    function mlBuildRow(cand, store) {
      const mode = mlModes[cand.id] || "release";
      const row = document.createElement("div");
      row.className = "pn-row ml-row";

      const head = document.createElement("div");
      head.className = "pn-head";
      const idEl = document.createElement("span");
      idEl.className = "pn-id";
      idEl.textContent = cand.id;
      head.appendChild(idEl);
      const bEl = document.createElement("span");
      bEl.className = "ml-badge ml-bucket";
      bEl.textContent = __t("ml.bucket." + cand.bucket);
      head.appendChild(bEl);
      for (const ev of cand.evidence) {
        const eEl = document.createElement("span");
        eEl.className = "ml-badge ml-ev";
        eEl.textContent = __t("ml.evidence." + ev);
        head.appendChild(eEl);
      }
      const heldEl = document.createElement("span");
      heldEl.className = "ml-badge ml-held";
      heldEl.textContent = __t("ml.held");
      head.appendChild(heldEl);
      row.appendChild(head);

      if (cand.note) {
        const nEl = document.createElement("div");
        nEl.className = "ml-note";
        nEl.textContent = cand.note;
        row.appendChild(nEl);
      }

      // Skala slider ikut mode: SET = range asli; ADD = offset -R..+R
      // (R = rentang terlebar) supaya offset simetris di sekitar baseline.
      const extent = Math.max(Math.abs(cand.min), Math.abs(cand.max), 1);
      const sliderRow = document.createElement("div");
      sliderRow.className = "pn-slider-row";
      const range = document.createElement("input");
      range.type = "range";
      range.className = "pn-range";
      range.step = "any";
      if (mode === "add") {
        range.min = String(-extent);
        range.max = String(extent);
        range.value = String(state.mouthLab.offsets[cand.id] || 0);
      } else {
        range.min = String(cand.min);
        range.max = String(cand.max);
        range.value = String(readParam(cand.id));
        range.disabled = mode === "release";
      }
      const valEl = document.createElement("span");
      valEl.className = "pn-val";
      valEl.textContent =
        fmtNum(Number(range.value)) +
        (mode === "add" ? " offset" : mode === "set" ? " SET" : "");
      sliderRow.appendChild(range);
      sliderRow.appendChild(valEl);
      row.appendChild(sliderRow);

      range.addEventListener("pointerdown", () => { mlDragging = true; });
      range.addEventListener("pointerup", () => { mlDragging = false; });
      range.addEventListener("input", () => {
        const v = Number(range.value);
        if (mode === "set") {
          setSticky(cand.id, v, 1);
          valEl.textContent = fmtNum(v);
        } else if (mode === "add") {
          if (Math.abs(v) < 1e-3) delete state.mouthLab.offsets[cand.id];
          else state.mouthLab.offsets[cand.id] = v;
          valEl.textContent = (v >= 0 ? "+" : "") + fmtNum(v);
        }
      });

      const tools = document.createElement("div");
      tools.className = "ml-tools";
      for (const m of ["release", "set", "add"]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ml-mode" + (m === mode ? " on" : "");
        b.textContent = __t("ml.mode." + m);
        b.addEventListener("click", () => {
          if (m !== mode) mlModes[cand.id] = m;
          if (m === "release") mlReleaseOne(cand.id);
          mlPaint();
        });
        tools.appendChild(b);
      }

      const sel = document.createElement("select");
      sel.className = "ml-verdict";
      sel.setAttribute("aria-label", __t("ml.verdictLegend"));
      for (const v of ["unknown", "lipsync", "expression", "ignore"]) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = __t("ml.verdict." + v);
        const cur = store.marks[cand.id];
        if ((v === "unknown" && !cur) || v === cur) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => {
        const v = sel.value;
        if (v === "unknown") delete store.marks[cand.id];
        else store.marks[cand.id] = v;
        mlStoreSave(store);
      });
      tools.appendChild(sel);
      row.appendChild(tools);

      return { row, ctl: { mode, range, valEl, heldEl } };
    }

    function mlPaint() {
      if (!mlList) return;
      mlList.textContent = "";
      if (!window.__mouthCandidates) {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = __t("ml.bundleMissing");
        mlList.appendChild(p);
        return;
      }
      // Ganti model → offset param lama tidak boleh bocor ke model baru.
      const key = mlStoreKey();
      if (state.mouthLab.modelKey !== key) {
        state.mouthLab.offsets = {};
        state.mouthLab.modelKey = key;
      }
      const store = mlStoreLoad();
      const sheet = state.lastSheet || loadCharacterSheet();
      const cands = window.__mouthCandidates.collectMouthCandidates(
        sheet && sheet.params,
        {
          roleIds: {
            mouthOpenY: roleId("mouthOpenY"),
            mouthOpenX: roleId("mouthOpenX"),
            mouthForm: roleId("mouthForm"),
          },
          officialLipSyncIds: getOfficialGroups(state.model).lipSyncIds,
          manualIds: store.manual,
        },
      );
      if (!cands.length) {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = __t("ml.empty");
        mlList.appendChild(p);
        return;
      }
      mlRows.clear();
      let lastBucket = null;
      for (const cand of cands) {
        if (cand.bucket !== lastBucket) {
          lastBucket = cand.bucket;
          const h = document.createElement("div");
          h.className = "ml-bucket-head";
          h.textContent = __t("ml.bucket." + cand.bucket);
          mlList.appendChild(h);
        }
        const { row, ctl } = mlBuildRow(cand, store);
        mlRows.set(cand.id, { cand, ctl });
        mlList.appendChild(row);
        mlSyncRow(cand, ctl);
      }
    }

    function mlTickRefresh() {
      for (const { cand, ctl } of mlRows.values()) mlSyncRow(cand, ctl);
    }

    function openMouthLab() {
      if (!state.model) return;
      mlPaint();
      if (mlPopup) {
        mlPopup.classList.remove("hidden");
        mlPopup.setAttribute("aria-hidden", "false");
      }
      if (mlTimer) clearInterval(mlTimer);
      mlTimer = setInterval(mlTickRefresh, 150);
    }
    function closeMouthLab() {
      if (mlPopup) {
        mlPopup.classList.add("hidden");
        mlPopup.setAttribute("aria-hidden", "true");
      }
      if (mlTimer) {
        clearInterval(mlTimer);
        mlTimer = null;
      }
    }
    if (mlOpenBtn) mlOpenBtn.addEventListener("click", openMouthLab);
    if (mlCloseBtn) mlCloseBtn.addEventListener("click", closeMouthLab);
    if (mlReleaseAllBtn)
      mlReleaseAllBtn.addEventListener("click", () => {
        for (const id of mlRows.keys()) mlReleaseOne(id);
        mlSetStatus(__t("ml.released"));
        mlPaint();
      });
    if (mlAddBtn)
      mlAddBtn.addEventListener("click", () => {
        const id = (mlAddInput && mlAddInput.value || "").trim();
        if (!id) {
          mlSetStatus(__t("ml.addEmpty"));
          return;
        }
        const store = mlStoreLoad();
        if (store.manual.includes(id)) {
          mlSetStatus(__t("ml.addDup", { id }));
          return;
        }
        store.manual.push(id);
        mlStoreSave(store);
        mlSetStatus(__t("ml.added", { id }));
        if (mlAddInput) mlAddInput.value = "";
        mlPaint();
      });

    // ── Runtime Lab: panel uji manual Character Runtime ────────────────
    // Kontrak runtime ada di src/client/character/runtime.ts (aturan R1–R10);
    // instance = SINGLETON produksi (window.__live2dAgent.getCharacterRuntime,
    // bridge di makeCharacterBridge) — lab memakai instance yang sama dengan
    // jalur routing, jadi log keputusan memperlihatkan keputusan live dari AI.
    // Panel hanya aktif saat popup terbuka; interval 150ms merender indikator
    // dan ikut men-drive tick runtime selama popup terbuka.
    const rlPopup = $("#runtime-lab-popup");
    const rlOpenBtn = $("#btn-open-runtime-lab");
    const rlCloseBtn = $("#runtime-lab-close");
    const rlRoutingToggle = $("#rl-routing-toggle");
    const rlRoutingStateEl = $("#rl-routing-state");
    const rlSlotsEl = $("#rl-slots");
    const rlHoldersEl = $("#rl-holders");
    const rlDecisionsEl = $("#rl-decisions");
    const rlResultsEl = $("#rl-checklist-results");
    const rlChecklistStatusEl = $("#rl-checklist-status");
    const rlChecklistBtn = $("#rl-checklist-run");
    const rlStatusEl = $("#rl-status");
    const rlBaseStartBtn = $("#rl-base-start");
    const rlBaseStopBtn = $("#rl-base-stop");
    const rlSpeakBtn = $("#rl-speak");
    const rlResetBtn = $("#rl-reset");
    const rlInjectBtn = $("#rl-inject");
    const rlInjectConflictBtn = $("#rl-inject-conflict");
    const rlActionIdEl = $("#rl-action-id");
    const rlActionDurEl = $("#rl-action-dur");
    const rlActionPrioEl = $("#rl-action-prio");
    const rlApDomEl = $("#rl-inject-apdom");
    const rlApFlagEl = $("#rl-inject-apflag");
    const rlExprIdEl = $("#rl-expr-id");
    const rlExprSetBtn = $("#rl-expr-set");
    const rlExprReleaseBtn = $("#rl-expr-release");
    let rlRt = null; // instance singleton produksi (dipinjam saat open)
    let rlTimer = null; // interval indikator ~150ms
    let rlLastInject = null; // intent inject terakhir — bahan "Inject konflik"
    let rlChecklistBusy = false;

    function rlSetStatus(msg) {
      if (rlStatusEl) rlStatusEl.textContent = msg || "";
    }

    function rlEnsureRuntime() {
      if (rlRt) return rlRt;
      // Singleton produksi: facade yang membuat instance sekali dengan bridge
      // produksi; lab hanya meminjam referensinya (tidak create sendiri).
      const facade = window.__live2dAgent;
      if (!facade || typeof facade.getCharacterRuntime !== "function") {
        rlSetStatus(__t("rl.bundleMissing"));
        return null;
      }
      try {
        rlRt = facade.getCharacterRuntime() || null;
      } catch (e) {
        rlRt = null;
      }
      if (!rlRt)
        rlSetStatus(
          __t("rl.createFail", { msg: "getCharacterRuntime() → null" }),
        );
      return rlRt;
    }

    // Sinyal speech/lipsync dibaca dari state existing (bukan sumber baru):
    // talking = timer estimasi TTS; audio = elemen TTS benar-benar main;
    // lipsync = provider lipsync punya sinyal (analisis audio ATAU pola
    // sintetis) dan model tidak dibekukan.
    function rlSpeechSignals() {
      const audio = state.ttsAudio;
      const audioPlaying = !!(audio && !audio.paused && !audio.ended);
      const speech = !!(state.talking || audioPlaying);
      const lipSource =
        (state.audioLipSync &&
          state.audioLipSync.active &&
          audioPlaying) ||
        state.talking;
      return {
        speech,
        lipsync: !!(speech && !state.frozen && lipSource),
      };
    }

    const RL_STATUS_CLS = {
      running: "on",
      active: "on",
      paused: "warn",
      queued: "warn",
      stopped: "",
    };

    function rlBadge(text, cls) {
      const b = document.createElement("span");
      b.className = "rl-badge" + (cls ? " " + cls : "");
      b.textContent = text;
      return b;
    }

    function rlSlotRow(label, slot) {
      const row = document.createElement("div");
      row.className = "rl-slot";
      row.appendChild(rlBadge(label));
      if (!slot) {
        row.appendChild(rlBadge(__t("rl.none")));
        return row;
      }
      row.appendChild(rlBadge(slot.status, RL_STATUS_CLS[slot.status] || ""));
      const idEl = document.createElement("span");
      idEl.className = "rl-id";
      idEl.textContent = slot.id;
      row.appendChild(idEl);
      const meta = [];
      if (typeof slot.remainingMs === "number")
        meta.push(
          __t("rl.remaining", { ms: String(Math.max(0, Math.round(slot.remainingMs))) }),
        );
      meta.push("p" + slot.priority);
      if (Array.isArray(slot.domains) && slot.domains.length)
        meta.push(slot.domains.join(","));
      const metaEl = document.createElement("span");
      metaEl.className = "rl-meta";
      metaEl.textContent = meta.join(" · ");
      row.appendChild(metaEl);
      return row;
    }

    function rlPaint(snap, sig) {
      if (!rlSlotsEl) return;
      // Snapshot dibaca defensif — implementasi runtime bisa parsial.
      const s = snap || {};
      const actions = Array.isArray(s.actions) ? s.actions : [];
      rlSlotsEl.textContent = "";
      rlSlotsEl.appendChild(rlSlotRow(__t("rl.slotBase"), s.base || null));
      if (!actions.length) {
        const row = document.createElement("div");
        row.className = "rl-slot";
        row.appendChild(rlBadge(__t("rl.slotAction")));
        row.appendChild(rlBadge(__t("rl.none")));
        rlSlotsEl.appendChild(row);
      } else {
        for (const a of actions) rlSlotsEl.appendChild(rlSlotRow(__t("rl.slotAction"), a));
      }
      rlSlotsEl.appendChild(rlSlotRow(__t("rl.slotExpr"), s.expression || null));
      // Speech/lipsync: badge dari sinyal state existing (sumber kebenaran
      // readout), snapshot runtime dipakai untuk slot lain.
      const sigRow = document.createElement("div");
      sigRow.className = "rl-slot";
      sigRow.appendChild(rlBadge(__t("rl.slotSpeech")));
      sigRow.appendChild(
        rlBadge(
          sig.speech ? __t("rl.statusOn") : __t("rl.statusOff"),
          sig.speech ? "on" : "",
        ),
      );
      sigRow.appendChild(rlBadge(__t("rl.slotLipsync")));
      sigRow.appendChild(
        rlBadge(
          sig.lipsync ? __t("rl.statusOn") : __t("rl.statusOff"),
          sig.lipsync ? "on" : "",
        ),
      );
      rlSlotsEl.appendChild(sigRow);

      if (rlHoldersEl) {
        rlHoldersEl.textContent = "";
        const holders = s.holders || {};
        const keys = Object.keys(holders).sort();
        if (!keys.length) {
          const p = document.createElement("span");
          p.className = "rl-meta";
          p.textContent = __t("rl.none");
          rlHoldersEl.appendChild(p);
        }
        for (const k of keys) {
          const row = document.createElement("div");
          row.className = "rl-holder-row";
          const d = document.createElement("span");
          d.className = "dom";
          d.textContent = k;
          const h = document.createElement("span");
          h.className = "hid";
          h.textContent = holders[k];
          row.appendChild(d);
          row.appendChild(h);
          rlHoldersEl.appendChild(row);
        }
      }

      if (rlDecisionsEl) {
        rlDecisionsEl.textContent = "";
        let entries = [];
        try {
          entries = rlRt && rlRt.decisions ? rlRt.decisions() : [];
        } catch (e) {}
        const last = entries.slice(-10).reverse(); // terbaru di atas
        if (!last.length) {
          const p = document.createElement("span");
          p.className = "rl-meta";
          p.textContent = __t("rl.none");
          rlDecisionsEl.appendChild(p);
        }
        for (const d of last) {
          const row = document.createElement("div");
          row.className = "rl-dec";
          const modeCls = { overlay: "on", override: "err", queue: "warn", replace: "warn" }[
            d.mode
          ] || "";
          row.appendChild(rlBadge(d.mode, modeCls));
          const idEl = document.createElement("span");
          idEl.className = "rl-id";
          idEl.textContent = d.intentId;
          const why = document.createElement("span");
          why.className = "why";
          why.textContent = d.reason || "";
          row.appendChild(idEl);
          row.appendChild(why);
          row.title =
            (d.at ? new Date(d.at).toLocaleTimeString() + " · " : "") +
            "p" + d.priority + " · " + (d.domains || []).join(",");
          rlDecisionsEl.appendChild(row);
        }
      }
    }

    function rlTick() {
      if (!rlRt) return;
      const sig = rlSpeechSignals();
      try {
        rlRt.speechActive(sig.speech);
      } catch (e) {}
      try {
        rlRt.lipsyncActive(sig.lipsync);
      } catch (e) {}
      let snap = null;
      try {
        snap = rlRt.tick(); // R7: expire TTL + resume paused + admit antrian
      } catch (e) {}
      rlPaint(snap, sig);
    }

    function rlOpen() {
      rlEnsureRuntime(); // bila bundle belum ada, popup tetap buka + hint
      if (rlPopup) {
        rlPopup.classList.remove("hidden");
        rlPopup.setAttribute("aria-hidden", "false");
      }
      if (rlTimer) clearInterval(rlTimer);
      rlTimer = setInterval(rlTick, 150);
      rlTick();
    }

    function rlClose() {
      if (rlPopup) {
        rlPopup.classList.add("hidden");
        rlPopup.setAttribute("aria-hidden", "true");
      }
      if (rlTimer) {
        clearInterval(rlTimer);
        rlTimer = null;
      }
    }

    if (rlOpenBtn) rlOpenBtn.addEventListener("click", rlOpen);
    if (rlCloseBtn) rlCloseBtn.addEventListener("click", rlClose);

    // Toggle routing (Tahap A): mengubah state.runtimeRouting + persist
    // localStorage. Saat aktif, keputusan behavior idle produksi masuk
    // instance yang sama dengan lab — tampil live di log keputusan.
    function rlPaintRouting() {
      const on = isRuntimeRouting();
      if (rlRoutingToggle) rlRoutingToggle.checked = on;
      if (rlRoutingStateEl) {
        rlRoutingStateEl.textContent = __t(on ? "rl.routingOn" : "rl.routingOff");
        rlRoutingStateEl.className =
          "rl-badge rl-head-badge" + (on ? " on" : "");
      }
    }
    if (rlRoutingToggle)
      rlRoutingToggle.addEventListener("change", () => {
        runtimeRoutingSave(!!(rlRoutingToggle && rlRoutingToggle.checked));
        rlPaintRouting();
        rlSetStatus(
          __t(isRuntimeRouting() ? "rl.routingEnabled" : "rl.routingDisabled"),
        );
      });
    rlPaintRouting();

    function rlReport(dec, fallbackId) {
      rlSetStatus(
        __t("rl.injected", {
          id: (dec && dec.intentId) || fallbackId || "",
          mode: (dec && dec.mode) || "?",
          reason: (dec && dec.reason) || "",
        }),
      );
    }

    function rlReadInjectForm() {
      const id = ((rlActionIdEl && rlActionIdEl.value) || "").trim();
      const dur = Math.max(
        100,
        Math.round(Number(rlActionDurEl && rlActionDurEl.value) || 800),
      );
      const prio = Number(rlActionPrioEl && rlActionPrioEl.value) || 60;
      const domains = ["head", "body"];
      if (rlApDomEl && rlApDomEl.checked) domains.push("apertur");
      return {
        kind: "action",
        id: id || "manual_action",
        domains,
        durationMs: dur,
        priority: prio,
        source: "manual",
        flags: { aperture: !!(rlApFlagEl && rlApFlagEl.checked) },
      };
    }

    function rlSubmitIntent(intent) {
      const rt = rlEnsureRuntime();
      if (!rt) return;
      try {
        rlReport(rt.submit(intent), intent.id);
      } catch (e) {
        rlSetStatus(__t("rl.createFail", { msg: (e && e.message) || String(e) }));
      }
    }

    if (rlInjectBtn)
      rlInjectBtn.addEventListener("click", () => {
        const intent = rlReadInjectForm();
        rlLastInject = intent;
        rlSubmitIntent(intent);
      });
    if (rlInjectConflictBtn)
      rlInjectConflictBtn.addEventListener("click", () => {
        // Ulangi inject terakhir PERSIS (id+domain+priority+duration) untuk
        // menguji R3/R4/R5 tanpa mengisi ulang form.
        rlLastInject = rlLastInject || rlReadInjectForm();
        rlSubmitIntent(rlLastInject);
      });

    if (rlBaseStartBtn)
      rlBaseStartBtn.addEventListener("click", () => {
        const rt = rlEnsureRuntime();
        if (!rt) return;
        try {
          const dec = rt.setBase({
            kind: "base",
            id: "base_idle",
            domains: ["head", "body", "gaze"],
            priority: 0,
            source: "manual",
          });
          rlReport(dec, "base_idle");
        } catch (e) {
          rlSetStatus(__t("rl.createFail", { msg: (e && e.message) || String(e) }));
        }
      });
    if (rlBaseStopBtn)
      rlBaseStopBtn.addEventListener("click", () => {
        const rt = rlEnsureRuntime();
        if (!rt) return;
        try {
          rt.stopBase();
        } catch (e) {}
        rlSetStatus(__t("rl.baseStopped"));
      });
    if (rlSpeakBtn)
      rlSpeakBtn.addEventListener("click", () => {
        if (
          window.__live2dAgent &&
          typeof window.__live2dAgent.speak === "function"
        ) {
          window.__live2dAgent.speak("Halo, ini tes Character Runtime.");
          rlSetStatus(__t("rl.speakSent"));
        } else {
          rlSetStatus(__t("rl.agentMissing"));
        }
      });
    if (rlResetBtn)
      rlResetBtn.addEventListener("click", () => {
        const rt = rlEnsureRuntime();
        if (!rt) return;
        try {
          rt.reset();
        } catch (e) {}
        rlSetStatus(__t("rl.resetDone"));
      });

    if (rlExprSetBtn)
      rlExprSetBtn.addEventListener("click", () => {
        const id =
          ((rlExprIdEl && rlExprIdEl.value) || "").trim() || "happy";
        rlSubmitIntent({
          kind: "expression",
          id,
          domains: ["affect"],
          priority: 60,
          source: "manual",
        });
      });
    if (rlExprReleaseBtn)
      rlExprReleaseBtn.addEventListener("click", () => {
        const rt = rlEnsureRuntime();
        if (!rt) return;
        try {
          rt.releaseExpression();
        } catch (e) {}
        rlSetStatus(__t("rl.exprReleased"));
      });

    // ── Checklist: runner async berurutan; asersi dari snapshot runtime,
    // bukan tampilan. Item yang butuh mata manusia diberi catatan cek visual.
    function rlSleep(ms) {
      return new Promise((r) => setTimeout(r, ms));
    }

    async function rlPoll(fn, timeoutMs, stepMs) {
      const deadline = performance.now() + timeoutMs;
      for (;;) {
        const v = fn();
        if (v) return v;
        if (performance.now() >= deadline) return null;
        await rlSleep(stepMs || 120);
      }
    }

    function rlSnap() {
      try {
        return rlRt && rlRt.tick ? rlRt.tick() : null;
      } catch (e) {
        return null;
      }
    }

    function rlActionById(snap, id) {
      return (
        (snap && Array.isArray(snap.actions) ? snap.actions : []).find(
          (a) => a && a.id === id,
        ) || null
      );
    }

    function rlFindDecision(intentId, modeRe, reasonRe) {
      let entries = [];
      try {
        entries = rlRt && rlRt.decisions ? rlRt.decisions() : [];
      } catch (e) {}
      for (let i = entries.length - 1; i >= 0; i--) {
        const d = entries[i];
        if (intentId && d.intentId !== intentId) continue;
        if (modeRe && !modeRe.test(d.mode || "")) continue;
        if (reasonRe && !reasonRe.test(d.reason || "")) continue;
        return d;
      }
      return null;
    }

    function rlActionIntent(id, domains, priority, durationMs, flags) {
      const intent = {
        kind: "action",
        id,
        domains,
        priority,
        durationMs,
        source: "manual",
      };
      if (flags) intent.flags = flags;
      return intent;
    }

    function rlResultRow(r) {
      const row = document.createElement("div");
      row.className = "rl-result " + (r.ok ? "pass" : "fail");
      const head = document.createElement("div");
      head.className = "head";
      head.appendChild(rlBadge(r.ok ? "PASS" : "FAIL", r.ok ? "on" : "err"));
      const name = document.createElement("span");
      name.textContent = __t("rl." + r.key);
      head.appendChild(name);
      row.appendChild(head);
      if (r.obs) {
        const obs = document.createElement("div");
        obs.className = "obs" + (r.visual ? " visual" : "");
        obs.textContent = r.obs;
        row.appendChild(obs);
      }
      return row;
    }

    async function rlRunChecklist() {
      const rt = rlEnsureRuntime();
      if (!rt || rlChecklistBusy) return;
      rlChecklistBusy = true;
      if (rlChecklistBtn) rlChecklistBtn.disabled = true;
      if (rlChecklistStatusEl)
        rlChecklistStatusEl.textContent = __t("rl.checklistRunning");
      if (rlResultsEl) rlResultsEl.textContent = "";
      const results = [];
      const paintResults = () => {
        if (!rlResultsEl) return;
        rlResultsEl.textContent = "";
        for (const r of results) rlResultsEl.appendChild(rlResultRow(r));
      };
      const step = async (key, fn) => {
        let ok = false,
          obs = "",
          visual = false;
        try {
          const out = (await fn()) || "";
          if (typeof out === "object") {
            obs = out.obs || "";
            visual = !!out.visual;
          } else obs = out;
          ok = true;
        } catch (e) {
          obs = (e && e.message) || String(e);
        }
        results.push({ key, ok, obs, visual });
        paintResults();
      };
      const assert = (cond, msg) => {
        if (!cond) throw new Error(msg || "assert gagal");
      };

      try {
        // 1 — base jalan
        await step("ck1", async () => {
          rt.setBase({
            kind: "base",
            id: "base_idle",
            domains: ["head", "body", "gaze"],
            priority: 0,
            source: "manual",
          });
          await rlSleep(80);
          const snap = rlSnap();
          assert(
            snap && snap.base && snap.base.status === "running",
            "snapshot.base.status !== 'running'",
          );
          return "id=" + snap.base.id;
        });

        // 2 — inject action saat base jalan
        await step("ck2", async () => {
          rt.submit(rlActionIntent("cl_action_a", ["head", "body"], 80, 1200));
          await rlSleep(80);
          const a = rlActionById(rlSnap(), "cl_action_a");
          assert(
            a && a.status === "active",
            "action cl_action_a tidak 'active' (priority 80 vs base 0 harusnya override)",
          );
          return "priority 80 mengambil alih base";
        });

        // 3 — action berdurasi: remainingMs > 0 dan menurun
        await step("ck3", async () => {
          const a1 = rlActionById(rlSnap(), "cl_action_a");
          assert(
            a1 && typeof a1.remainingMs === "number" && a1.remainingMs > 0,
            "remainingMs tidak > 0",
          );
          await rlSleep(300);
          const a2 = rlActionById(rlSnap(), "cl_action_a");
          assert(
            a2 && typeof a2.remainingMs === "number",
            "action hilang sebelum TTL",
          );
          assert(
            a2.remainingMs < a1.remainingMs,
            "remainingMs tidak menurun (" + a1.remainingMs + " → " + a2.remainingMs + ")",
          );
          return a1.remainingMs + " → " + a2.remainingMs + " ms";
        });

        // 4 — base kembali 'running' setelah TTL action lewat
        await step("ck4", async () => {
          const got = await rlPoll(() => {
            const snap = rlSnap();
            if (!snap) return null;
            const gone = !rlActionById(snap, "cl_action_a");
            const baseOk = !!(snap.base && snap.base.status === "running");
            return gone && baseOk ? snap : null;
          }, 4500, 150);
          assert(got, "base tidak kembali 'running' & action tidak lepas setelah TTL");
          return "action lepas, base resumed otomatis";
        });

        // 5 — expression bertahan selama action
        await step("ck5", async () => {
          rt.submit({
            kind: "expression",
            id: "happy",
            domains: ["affect"],
            priority: 60,
            source: "manual",
          });
          rt.submit(rlActionIntent("cl_action_b", ["head", "body"], 80, 900));
          await rlSleep(100);
          const snap = rlSnap();
          assert(
            snap && snap.expression && snap.expression.id === "happy",
            "expression 'happy' hilang/ketagihan saat action inject",
          );
          return "expression tetap di slot affect";
        });

        // 6 — speech bersamaan (sinyal dari state TTS existing)
        await step("ck6", async () => {
          if (
            !(
              window.__live2dAgent &&
              typeof window.__live2dAgent.speak === "function"
            )
          )
            throw new Error("window.__live2dAgent.speak tidak tersedia");
          window.__live2dAgent.speak("Halo, ini tes Character Runtime.");
          const got = await rlPoll(() => rlSpeechSignals().speech, 2000, 120);
          assert(got, "speech tidak aktif dalam 2 detik (TTS mungkin tanpa voice)");
          return { obs: __t("rl.ck6Visual"), visual: true };
        });

        // 7 — apertur dilindungi saat speech: klaim domain apertur TANPA
        // flags.aperture (inject programatik) harus REJECT dengan alasan apertur.
        await step("ck7", async () => {
          if (!rlSpeechSignals().speech) {
            // Speech dari langkah 6 mungkin sudah selesai — picu ulang supaya
            // item ini tetap bermakna.
            if (
              !(
                window.__live2dAgent &&
                typeof window.__live2dAgent.speak === "function"
              )
            )
              throw new Error("window.__live2dAgent.speak tidak tersedia");
            window.__live2dAgent.speak("Halo, ini tes Character Runtime.");
          }
          const sig = await rlPoll(() => rlSpeechSignals().speech, 2000, 120);
          if (!sig)
            throw new Error("speech tidak aktif — jalankan ulang checklist saat TTS bunyi");
          rt.submit(
            rlActionIntent("cl_apertur", ["head", "body", "apertur"], 80, 800),
          );
          await rlSleep(80);
          const d = rlFindDecision("cl_apertur", /^reject$/, null);
          assert(d, "tidak ada keputusan reject untuk klaim apertur");
          assert(
            /apertur|lipsync/i.test(d.reason || ""),
            "alasan reject tidak menyebut apertur/lipsync: " + (d.reason || ""),
          );
          return { obs: "reject: " + (d.reason || "") + " · " + __t("rl.ck7Visual"), visual: true };
        });

        // 8 — dua action berebut domain sama
        await step("ck8", async () => {
          // Sisa action ck5/ck7 (priority 80) bisa masih dalam TTL — tunggu
          // kosong dulu supaya cl_conf_a/b benar-benar berebut head di antara
          // mereka sendiri, bukan dikalahkan pemegang lebih tinggi.
          await rlPoll(() => {
            const s = rlSnap();
            return s && !s.actions.some((x) => x.priority >= 80) ? s : null;
          }, 3000, 100);
          rt.submit(rlActionIntent("cl_conf_a", ["head"], 60, 900));
          rt.submit(rlActionIntent("cl_conf_b", ["head"], 60, 900));
          await rlSleep(100);
          const d = rlFindDecision("cl_conf_b", /^(override|queue|reject)$/, null);
          assert(d, "keputusan action kedua tidak tercatat di log");
          const snap = rlSnap();
          const holder = snap && snap.holders ? snap.holders.head : null;
          assert(
            holder === "cl_conf_a" || holder === "cl_conf_b",
            "holders.head tidak menunjuk id yang menang: " + holder,
          );
          return "mode kedua=" + d.mode + " · pemegang head=" + holder;
        });

        // 9 — dua action non-konflik jalan bersama (overlay)
        await step("ck9", async () => {
          // Sisa ck8 masih memegang head (900×2 ms berurutan karena yang
          // kedua mengantre) — tunggu kosong agar gaze & head benar-benar
          // non-konflik satu sama lain.
          await rlPoll(() => {
            const s = rlSnap();
            return s && s.actions.length === 0 ? s : null;
          }, 4500, 100);
          rt.submit(rlActionIntent("cl_gaze", ["gaze"], 40, 1600));
          rt.submit(rlActionIntent("cl_head", ["head"], 40, 1600));
          await rlSleep(100);
          const snap = rlSnap();
          const g = rlActionById(snap, "cl_gaze");
          const h = rlActionById(snap, "cl_head");
          assert(
            g && g.status === "active" && h && h.status === "active",
            "kedua action harus 'active' (g=" + (g && g.status) + ", h=" + (h && h.status) + ")",
          );
          return "gaze + head = overlay";
        });
      } finally {
        rlChecklistBusy = false;
        if (rlChecklistBtn) rlChecklistBtn.disabled = false;
        const pass = results.filter((r) => r.ok).length;
        if (rlChecklistStatusEl)
          rlChecklistStatusEl.textContent = __t("rl.checklistDone", {
            pass: String(pass),
            total: String(results.length),
          });
      }
    }

    if (rlChecklistBtn)
      rlChecklistBtn.addEventListener("click", rlRunChecklist);


    function setSheetStatus(msg, kind) {
      if (!shEls.status) return;
      shEls.status.textContent = msg;
      shEls.status.className = "note-status" + (kind ? " " + kind : "");
    }
    function setPresetStatus(msg, kind) {
      if (!shEls.pStatus) return;
      shEls.pStatus.textContent = msg;
      shEls.pStatus.className = "note-status" + (kind ? " " + kind : "");
    }

    function paintSheetSummary(sheet) {
      const box = shEls.summary;
      if (!box) return;
      box.textContent = "";
      if (!sheet) {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = __t("sheet.emptySummary");
        box.appendChild(p);
        return;
      }
      const dl = document.createElement("dl");
      dl.className = "sheet-facts";
      const facts = [
        [__t("sheet.factModel"), sheet.modelName || __t("sheet.unnamed")],
        [
          __t("sheet.factParams"),
          String(sheet.paramCount || (sheet.params || []).length),
        ],
        [__t("sheet.factParts"), String((sheet.parts || []).length)],
        [
          __t("sheet.factEmotions"),
          String(Object.keys(sheet.supportedEmotions || {}).length),
        ],
        [
          __t("sheet.factExprs"),
          String((sheet.nativeExpressions || []).length),
        ],
        [
          __t("sheet.factMotionGroups"),
          String((sheet.motionGroups || []).length),
        ],
        [__t("sheet.factSchema"), "v" + (sheet.schemaVersion || 0)],
      ];
      for (const [k, v] of facts) {
        const dt = document.createElement("dt");
        dt.textContent = k;
        const dd = document.createElement("dd");
        dd.textContent = v;
        dl.appendChild(dt);
        dl.appendChild(dd);
      }
      box.appendChild(dl);

      if (sheet.rangesEstimated) {
        const w = document.createElement("p");
        w.className = "hint sheet-warn";
        w.textContent = __t("sheet.rangesEstimated", {
          source: sheet.rangeSource || "estimated",
        });
        box.appendChild(w);
      }
    }

    function paintSheetCats(sheet) {
      const box = shEls.cats;
      if (!box) return;
      box.textContent = "";
      for (const cat of PRESET_CATEGORIES) {
        // Hitung baris yang TERLIHAT saja: saran AI yang sudah dipakai
        // (tertutup, tersembunyi) tidak dihitung supaya angka tab = isi daftar.
        const n = resolvePresets(sheet, cat).filter(
          (p) => p.source !== "ai" || !p.suggestion,
        ).length;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sheet-cat" + (cat === sheetCatFilter ? " active" : "");
        b.textContent = catLabel(cat) + " (" + n + ")";
        b.setAttribute("role", "tab");
        b.setAttribute(
          "aria-selected",
          cat === sheetCatFilter ? "true" : "false",
        );
        b.addEventListener("click", () => {
          sheetCatFilter = cat;
          const s = state.lastSheet || loadCharacterSheet();
          paintSheetCats(s);
          paintPresetList(s);
        });
        box.appendChild(b);
      }
    }

    function paintPresetList(sheet) {
      const box = shEls.list;
      if (!box) return;
      box.textContent = "";

      const resetRow = document.createElement("div");
      resetRow.className = "preset-reset-row";
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "mini-btn";
      resetBtn.style.cssText = "width:auto;padding:4px 12px;font-size:11px";
      resetBtn.textContent = __t("sheet.resetPose");
      resetBtn.title = __t("sheet.resetPoseTip");
      resetBtn.addEventListener("click", () => {
        if (!state.model) {
          setSheetStatus(__t("sheet.loadFirstShort"), "err");
          return;
        }
        const n = releasePresetPose();
        setSheetStatus(
          n
            ? __t("sheet.poseReleased", { n })
            : __t("sheet.noPoseAttached"),
          n ? "ok" : "",
        );
      });
      resetRow.appendChild(resetBtn);
      const resetHint = document.createElement("span");
      resetHint.className = "preset-reset-hint";
      resetHint.textContent = __t("sheet.resetHint");
      resetRow.appendChild(resetHint);
      box.appendChild(resetRow);

      const items = resolvePresets(sheet, sheetCatFilter);
      if (!items.length) {
        const p = document.createElement("div");
        p.className = "preset-empty";
        p.textContent = __t("sheet.catEmpty", { cat: catLabel(sheetCatFilter) });
        box.appendChild(p);
        return;
      }
      // Tiga kelompok: milikmu, saran yang bisa dipakai, dan saran yang SUDAH
      // dipakai (namanya kini jadi preset user) — yang terakhir disembunyikan
      // di balik satu baris ringkas supaya daftar tidak menumpuk duplikat.
      const users = items.filter((p) => p.source === "user");
      const openAI = items.filter((p) => p.source === "ai" && !p.suggestion);
      const closedAI = items.filter((p) => p.source === "ai" && p.suggestion);

      const groupHeader = (label, tip) => {
        const h = document.createElement("div");
        h.className = "preset-group-header";
        h.textContent = label;
        if (tip) h.title = tip;
        box.appendChild(h);
      };

      const buildRow = (p) => {
        const row = document.createElement("div");

        const isAI = p.source === "ai";
        row.className = "preset-item" + (isAI ? " is-ai" : "");

        const nm = document.createElement("span");
        nm.className = "p-name";
        nm.textContent = p.name;
        if (p.renamedFrom)
          nm.title = __t("sheet.renamedTitle", { from: p.renamedFrom });
        row.appendChild(nm);

        if (!isAI) {
          const applyBtn = document.createElement("button");
          applyBtn.type = "button";
          applyBtn.className = "p-act";
          applyBtn.textContent = __t("sheet.apply");
          applyBtn.addEventListener("click", () => {
            if (!state.model) {
              setSheetStatus(__t("sheet.loadFirstShort"), "err");
              return;
            }
            releasePresetPreview();
            const ok = applyPreset(p, p.category);
            setSheetStatus(
              ok
                ? "diterapkan: " + p.name + " — batal via Reset Pose"
                : "tidak ada target valid di preset ini",
              ok ? "ok" : "err",
            );
          });
          row.appendChild(applyBtn);

          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "p-act";
          editBtn.textContent = "Edit";
          editBtn.addEventListener("click", () => {
            if (shEls.name) shEls.name.value = p.name;
            if (shEls.cat) shEls.cat.value = p.category;

            draft = {
              values: Object.assign({}, p.values || {}),
              parts: Object.assign({}, p.parts || {}),
            };
            paintDraft();
            renderPresetSliders(state.lastSheet || loadCharacterSheet());
            setPresetStatus(__t("pe.loadedForEdit"), "");
            openPresetEditor();
          });
          row.appendChild(editBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "p-act danger";
          delBtn.textContent = __t("sheet.del");
          delBtn.addEventListener("click", async () => {
            if (!confirm(__t("sheet.delPresetConfirm", { name: p.name, cat: catLabel(p.category) })))
              return;
            delBtn.disabled = true;
            setSheetStatus(__t("sys.deleting"));
            try {
              await deleteUserPreset(p.category, p.name);
              setSheetStatus(__t("sheet.deleted", { name: p.name }), "ok");
              refreshSheetUI();
            } catch (e) {
              setSheetStatus(__t("sys.errGeneric", { msg: e.message }), "err");
              delBtn.disabled = false;
            }
          });
          row.appendChild(delBtn);
        } else {
          const useBtn = document.createElement("button");
          useBtn.type = "button";
          useBtn.className = "p-act";
          useBtn.textContent = __t("sheet.use");
          useBtn.addEventListener("click", async () => {
            useBtn.disabled = true;
            setSheetStatus(__t("sheet.approving"));
            try {
              await applyAISuggestion(p.category, p.name);
              setSheetStatus(__t("sheet.used", { name: p.name }), "ok");
              refreshSheetUI();
            } catch (e) {
              setSheetStatus(__t("sys.errGeneric", { msg: e.message }), "err");
              useBtn.disabled = false;
            }
          });
          row.appendChild(useBtn);
        }
        box.appendChild(row);
      };

      if (users.length) {
        groupHeader(__t("sheet.group.mine"));
        users.forEach(buildRow);
      }
      if (openAI.length) {
        groupHeader(__t("sheet.group.ai"), __t("sheet.badge.aiSuggestionTip"));
        openAI.forEach(buildRow);
      }
      if (closedAI.length) {
        const detail = document.createElement("div");
        detail.className = "preset-closed-list hidden";
        for (const p of closedAI) {
          const nm = document.createElement("div");
          nm.className = "preset-closed-name";
          nm.textContent = p.name;
          nm.title = __t("sheet.badge.aiClosedTip");
          detail.appendChild(nm);
        }
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "preset-closed-toggle";
        toggle.textContent = __t("sheet.closedSummary", { n: closedAI.length });
        toggle.addEventListener("click", () =>
          detail.classList.toggle("hidden"),
        );
        box.appendChild(toggle);
        box.appendChild(detail);
      }
    }

    const pnPopup = $("#paramnotes-popup");
    const pnList = $("#paramnotes-popup-list");
    const pnOpenBtn = $("#btn-open-paramnotes");
    const pnCloseBtn = $("#pn-popup-close");
    const pnCountdown = $("#pn-countdown");
    const pnSaveAll = $("#pn-save-all");
    const pnSaveStatus = $("#pn-save-status");
    const pnSearch = $('#pn-search');
    let pnTimer = null;
    const pnStuckIds = new Set();

    // Mode pose panel parameter: dicentang = model tetap diam selama popup
    // terbuka (tanpa hitung mundur); tidak = gerak idle kembali otomatis
    // PN_FREEZE_SECONDS setelah geseran terakhir. Pilihan persist di
    // localStorage — preferensi UI, bukan config karakter.
    const PN_FREEZE_SECONDS = 10;
    const PN_POSE_KEY = "l2d_pn_pose_mode";
    const pnPoseMode = $("#pn-pose-mode");
    let pnPoseOn = false;
    try {
      pnPoseOn = localStorage.getItem(PN_POSE_KEY) === "1";
    } catch (e) {}
    if (pnPoseMode) {
      pnPoseMode.checked = pnPoseOn;
      pnPoseMode.addEventListener("change", () => {
        pnPoseOn = !!pnPoseMode.checked;
        try {
          localStorage.setItem(PN_POSE_KEY, pnPoseOn ? "1" : "0");
        } catch (e) {}
        // Beku yang sedang berjalan langsung mengikuti mode baru (teks &
        // hitung mundur) tanpa menunggu geseran berikutnya.
        if (state.frozen) pnFreeze();
      });
    }
    function pnFreeze() {
      freezeModelForEdit(pnCountdown, pnPoseOn);
    }

    function setPnStatus(row, msg, kind) {
      const el = row.querySelector(".pn-status");
      if (!el) return;
      el.textContent = msg || "";
      el.className = "pn-status" + (kind ? " " + kind : "");
    }

    function readAny(id, isPart) {
      try {
        const cm = coreModel();
        if (!cm) return null;
        const gm = cm.getModel ? cm.getModel() : cm;
        if (isPart)
          return typeof gm.getPartOpacityById === "function"
            ? gm.getPartOpacityById(id)
            : null;
        return typeof gm.getParameterValueById === "function"
          ? gm.getParameterValueById(id)
          : null;
      } catch (e) {
        return null;
      }
    }

    let _freezeStatusEl = null;
    let _freezeTimer = null;

    function freezeModelForEdit(statusEl, persistent) {
      stopPackReaction();
      state.frozen = true;
      const snap = (id) =>
        state.caps.params && state.caps.params.has(id) ? readParam(id) : 0;
      if (typeof state.aiPose === "object") {
        state.aiPose.ax = snap(roleId("angleX"));
        state.aiPose.ay = snap(roleId("angleY"));
        state.aiPose.ex = snap(roleId("eyeBallX"));
        state.aiPose.ey = snap(roleId("eyeBallY"));
        state.aiPose.bodyX = snap(roleId("bodyAngleX"));
        state.aiPose.bodyY = snap(roleId("bodyAngleY"));
        state.aiPose.bodyZ = snap(roleId("bodyAngleZ"));
        state.aiPose.mouthForm = snap(roleId("mouthForm"));
      }
      if (!state.aiLock) {
        state.aiLock = true;
      }
      const im = state.model && state.model.internalModel;
      if (im && !state._frozenRefs) {
        state._frozenRefs = {
          physics: im.physics,
          eyeBlink: im.eyeBlink,
          breath: im.breath,
        };
        try {
          im.motionManager.stopAllMotions();
        } catch (e) {}
        try {
          if (im.motionManager.expressionManager)
            im.motionManager.expressionManager.resetExpression();
        } catch (e) {}

        im.eyeBlink = null;
        im.breath = null;
        if (im.focusController) {
          im.focusController.x = 0;
          im.focusController.y = 0;
        }
      }
      _freezeStatusEl = statusEl || null;
      if (_freezeTimer) clearTimeout(_freezeTimer);
      if (_freezeStatusEl) {
        _freezeStatusEl.classList.add("frozen");
        _freezeStatusEl.textContent = persistent
          ? __t("pn.freezePose")
          : __t("pn.freezeAuto", { t: PN_FREEZE_SECONDS });
      }

      if (persistent) return;
      let remaining = PN_FREEZE_SECONDS;
      const tickCountdown = () => {
        remaining--;
        if (remaining > 0) {
          if (_freezeStatusEl)
            _freezeStatusEl.textContent = __t("pn.freezeAuto", { t: remaining });
          _freezeTimer = setTimeout(tickCountdown, 1000);
        } else {
          unfreezeModelForEdit();
        }
      };
      _freezeTimer = setTimeout(tickCountdown, 1000);
    }

    function unfreezeModelForEdit() {
      if (_freezeTimer) {
        clearTimeout(_freezeTimer);
        _freezeTimer = null;
      }
      const im = state.model && state.model.internalModel;
      if (im && state._frozenRefs) {
        im.physics = state._frozenRefs.physics;
        im.eyeBlink = state._frozenRefs.eyeBlink;
        im.breath = state._frozenRefs.breath;
        state._frozenRefs = null;
      }
      state.frozen = false;
      if (state.aiLock) state.aiLock = false;
      if (_freezeStatusEl) {
        _freezeStatusEl.classList.remove("frozen");
        _freezeStatusEl.textContent = __t("pn.freezeRestore");
      }
      _freezeStatusEl = null;
    }

    editorFreezeApi = {
      freeze: freezeModelForEdit,
      unfreeze: unfreezeModelForEdit,
    };

    function renderParamNotesPopup(sheet) {
      if (!pnList) return;
      pnList.textContent = "";
      const params = (sheet && sheet.params) || [];
      const parts = (sheet && sheet.parts) || [];
      if (!params.length && !parts.length) {
        const p = document.createElement("div");
        p.className = "pn-empty";
        p.textContent = __t("pn.emptySheet");
        pnList.appendChild(p);
        return;
      }

      const groups = [];
      const byGroup = new Map();
      for (const p of params) {
        if (
          !p ||
          !p.id ||
          typeof p.min !== "number" ||
          typeof p.max !== "number"
        )
          continue;
        const g = resolveParamGroup(state.lastSheet || {}, p.id, p.group);
        if (!byGroup.has(g)) {
          byGroup.set(g, []);
          groups.push(g);
        }
        byGroup.get(g).push(p);
      }

      for (const g of groups) {
        const members = byGroup.get(g);
        appendGroupHeader(pnList, g, members.length);
        for (const p of members) {
          appendNoteRow(
            pnList,
            p.id,
            p.label || "",
            g,
            p.min,
            p.max,
            p.def,
            false,
            typeof p.userNote === "string" ? p.userNote : "",
          );
        }
      }
      if (parts.length) {
        appendGroupHeader(pnList, __t("sheet.groupParts"), parts.length);
        for (const p of parts) {
          if (!p || !p.id) continue;
          appendNoteRow(
            pnList,
            p.id,
            p.id,
            __t("sheet.groupParts"),
            0,
            1,
            typeof p.def === "number" ? p.def : 1,
            true,
            "",
          );
        }
      }
      applyPnFilter();
    }

    function applyPnFilter() {
      if (!pnList) return;
      const q = ((pnSearch && pnSearch.value) || "").trim().toLowerCase();
      let visible = 0;
      const rows = Array.prototype.slice.call(
        pnList.querySelectorAll(".pn-row"),
      );
      for (const row of rows) {
        const noteEl = row.querySelector(".pn-input");
        const hay =
          (row.dataset.hay || "") + " " + (noteEl ? noteEl.value : "");
        const show = !q || hay.toLowerCase().includes(q);
        row.classList.toggle("pn-hidden", !show);
        if (show) visible++;
      }
      let header = null,
        anyInGroup = false;
      for (const el of pnList.children) {
        if (el.classList.contains('pn-group-header')) {
          if (header) header.classList.toggle('pn-hidden', !anyInGroup);
          header = el;
          anyInGroup = false;
        } else if (!el.classList.contains("pn-hidden")) {
          anyInGroup = true;
        }
      }
      if (header) header.classList.toggle('pn-hidden', !anyInGroup);
      let empty = pnList.querySelector(".pn-empty-search");
      if (q && !visible) {
        if (!empty) {
          empty = document.createElement("div");
          empty.className = "pn-empty pn-empty-search";
          pnList.prepend(empty);
        }
        empty.textContent = __t("pn.noMatch", { q });
      } else if (empty) empty.remove();
    }

    function appendGroupHeader(list, title, count) {
      const h = document.createElement("div");
      h.className = 'pn-group-header';
      const t = document.createElement("span");
      t.className = "t";
      t.textContent = title;
      const c = document.createElement("span");
      c.className = "c";
      c.textContent = count + ' param';
      h.appendChild(t);
      h.appendChild(c);
      list.appendChild(h);
      return h;
    }

    function appendNoteRow(
      list,
      id,
      label,
      group,
      min,
      max,
      def,
      isPart,
      note,
    ) {
      const cur = readAny(id, isPart);
      const startVal = cur != null && Number.isFinite(cur) ? cur : def;
      const resolvedGroup = resolveParamGroup(state.lastSheet || {}, id, group);
      const { row } = buildParamSliderRow({
        id,
        label,

        group: "",
        min,
        max,
        def,
        isPart,
        value: startVal,
        onInput: (id, v, isPart) => {
          if (isPart) window.__live2dAgent.setPartOpacity(id, v);
          else window.__live2dAgent.setParameter(id, v);
          pnStuckIds.add(id);
          pnFreeze();
        },
        onCommit: () => {
          unfreezeMaybe();
        },
      });
      row.classList.toggle("saved", !!note.trim());
      row.dataset.id = id;
      row.dataset.part = isPart ? "1" : "";

      row.dataset.hay = (id + " " + label + " " + resolvedGroup).toLowerCase();

      const input = document.createElement("textarea");
      input.className = "pn-input";
      input.rows = 1;
      input.maxLength = 300;
      input.placeholder = __t("pn.notePh");
      input.value = note;
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          input.blur();
        }
      });
      input.addEventListener("input", () => {
        const cnt = row.querySelector(".pn-count");
        if (cnt) cnt.textContent = input.value.length + "/300";
        row.classList.toggle("saved", input.value.trim().length > 0);
        if (pnTimer) clearTimeout(pnTimer);
        pnTimer = setTimeout(() => commitPn(row, id, input.value), 500);
      });
      input.addEventListener("blur", () => {
        if (pnTimer) {
          clearTimeout(pnTimer);
          pnTimer = null;
        }
        commitPn(row, id, input.value);
      });
      row.appendChild(input);

      const meta = document.createElement("div");
      meta.className = "pn-meta";
      const cnt = document.createElement("span");
      cnt.className = "pn-count";
      cnt.textContent = input.value.length + "/300";
      const st = document.createElement("span");
      st.className = "pn-status";
      meta.appendChild(cnt);
      meta.appendChild(st);
      row.appendChild(meta);

      list.appendChild(row);
    }

    function fmtNum(n) {
      const x = Number(n);
      if (!Number.isFinite(x)) return "0";
      return (
        (Math.abs(x) >= 100 ? x.toFixed(1) : x.toFixed(2)).replace(
          /\.?0+$/,
          "",
        ) || "0"
      );
    }

    function buildParamSliderRow(opts) {
      const id = opts.id,
        label = opts.label || "",
        group = opts.group || "";
      const min = opts.min,
        max = opts.max,
        def = opts.def;
      const isPart = !!opts.isPart;
      const startVal =
        opts.value != null && Number.isFinite(opts.value) ? opts.value : def;

      const row = document.createElement("div");
      row.className = "pn-row";

      // ID param = teks utama; label (cdi3/AI) hanya pelengkap — nama asli
      // parameter tidak boleh tersembunyi di balik deskripsi bahasa apa pun.
      const head = document.createElement("div");
      head.className = "pn-head";
      const idEl = document.createElement("span");
      idEl.className = "pn-id";
      idEl.textContent = id;
      head.appendChild(idEl);
      if (label && label !== id) {
        const lEl = document.createElement("span");
        lEl.className = "pn-group";
        lEl.textContent = "· " + label;
        head.appendChild(lEl);
      }
      if (group) {
        const gEl = document.createElement("span");
        gEl.className = "pn-group";
        gEl.textContent = "· " + group;
        head.appendChild(gEl);
      }
      row.appendChild(head);

      const sliderRow = document.createElement("div");
      sliderRow.className = "pn-slider-row";
      const range = document.createElement("input");
      range.type = "range";
      range.className = "pn-range";
      range.min = String(min);
      range.max = String(max);
      range.step = "any";
      range.value = String(startVal);
      const valEl = document.createElement("span");
      valEl.className = "pn-val";
      valEl.textContent =
        fmtNum(startVal) + "  [" + fmtNum(min) + ".." + fmtNum(max) + "]";
      sliderRow.appendChild(range);
      sliderRow.appendChild(valEl);
      row.appendChild(sliderRow);

      range.addEventListener("input", () => {
        const v = Number(range.value);
        valEl.textContent =
          fmtNum(v) + "  [" + fmtNum(min) + ".." + fmtNum(max) + "]";
        if (opts.onInput) opts.onInput(id, v, isPart);
      });
      range.addEventListener("change", () => {
        if (opts.onCommit) opts.onCommit(id, Number(range.value), isPart);
      });

      return { row, range, valEl };
    }

    function unfreezeMaybe() {
      if (state.frozen) pnFreeze();
    }

    async function commitPn(row, paramId, value) {
      const api = window.__live2dAgent && window.__live2dAgent.sheet;
      if (!api || !api.saveParamNote) return;
      try {
        await api.saveParamNote(paramId, value);
        setPnStatus(row, __t("sys.saved"), "ok");
      } catch (e) {
        setPnStatus(row, __t("sys.errGeneric", { msg: e.message }), "err");
      }
    }

    async function saveAllParamNotes() {
      if (pnTimer) {
        clearTimeout(pnTimer);
        pnTimer = null;
      }
      const rows = pnList ? Array.from(pnList.querySelectorAll(".pn-row")) : [];
      let count = 0,
        failed = 0;
      for (const row of rows) {
        const id = row.dataset && row.dataset.id;
        if (!id) continue;
        const ta = row.querySelector(".pn-input");
        const val = ta ? ta.value : "";
        try {
          const api = window.__live2dAgent && window.__live2dAgent.sheet;
          if (!api || !api.saveParamNote)
            throw new Error("API sheet tidak tersedia");
          await api.saveParamNote(id, val);
          count++;
        } catch (e) {
          failed++;
          setPnStatus(row, __t("sys.errGeneric", { msg: e.message }), "err");
        }
      }
      if (pnSaveStatus) {
        if (failed) {
          pnSaveStatus.textContent = __t("pn.savedPartial", { ok: count, fail: failed });
          pnSaveStatus.className = "note-status err";
        } else {
          pnSaveStatus.textContent = __t("pn.savedAll", { n: count });
          pnSaveStatus.className = "note-status ok";
        }
      }
    }

    function openParamNotesPopup() {
      const sheet = state.lastSheet || loadCharacterSheet();
      if (!sheet || (!sheet.params && !sheet.parts)) {
        if (window.__addChat)
          window.__addChat("agent", __t("sheet.emptyChatHint"));
        return;
      }

      renderParamNotesPopup(sheet);
      if (pnPopup) {
        pnPopup.classList.remove("hidden");
        pnPopup.setAttribute("aria-hidden", "false");
      }
    }

    function closeParamNotesPopup() {
      if (pnPopup) {
        pnPopup.classList.add("hidden");
        pnPopup.setAttribute("aria-hidden", "true");
      }

      for (const id of pnStuckIds) {
        try {
          delete state.overrides[id];
        } catch (e) {}
      }
      pnStuckIds.clear();
      unfreezeModelForEdit();
    }

    if (pnOpenBtn) pnOpenBtn.addEventListener("click", openParamNotesPopup);
    if (pnSearch) pnSearch.addEventListener('input', applyPnFilter);

    window.__pnRefreshIfOpen = () => {
      if (pnPopup && !pnPopup.classList.contains("hidden") && state.lastSheet) {
        renderParamNotesPopup(state.lastSheet);
      }
    };
    if (pnCloseBtn) pnCloseBtn.addEventListener("click", closeParamNotesPopup);
    if (pnSaveAll) pnSaveAll.addEventListener("click", saveAllParamNotes);

    function paintDraft() {
      const box = shEls.values;
      if (!box) return;
      box.textContent = "";
      const rows = Object.entries(draft.values)
        .map(([k, v]) => [k, v, "param"])
        .concat(Object.entries(draft.parts).map(([k, v]) => [k, v, "part"]));
      if (!rows.length) {
        const p = document.createElement("div");
        p.className = "preset-empty";
        p.textContent = __t("pe.noValues");
        box.appendChild(p);
        return;
      }
      for (const [id, v, kind] of rows) {
        const r = document.createElement("div");
        r.className = "pv-row";
        const a = document.createElement("span");
        a.textContent = (kind === "part" ? "◧ " : "") + id;
        a.title = kind === "part" ? __t("pe.partTip") : __t("pe.paramTip");
        const b = document.createElement("span");
        b.textContent = Number(v).toFixed(2);
        r.appendChild(a);
        r.appendChild(b);
        box.appendChild(r);
      }
    }

    function releasePresetPreview() {
      for (const id of presetStuckIds) {
        try {
          delete state.overrides[id];
        } catch (e) {}
      }
      presetStuckIds.clear();
      unfreezeModelForEdit();
    }

    function renderPresetSliders(sheet) {
      if (!presetSliders) return;
      presetSliders.textContent = "";
      const params = (sheet && sheet.params) || [];
      const parts = (sheet && sheet.parts) || [];
      if (!params.length && !parts.length) {
        const p = document.createElement("div");
        p.className = "pn-empty";
        p.textContent = __t("sheet.emptyPlain");
        presetSliders.appendChild(p);
        return;
      }
      for (const p of params) {
        if (
          !p ||
          !p.id ||
          typeof p.min !== "number" ||
          typeof p.max !== "number"
        )
          continue;
        const dflt = Number.isFinite(p.def) ? p.def : 0;
        const live = readAny(p.id, false);
        const startVal =
          draft.values[p.id] != null
            ? draft.values[p.id]
            : live != null && Number.isFinite(live)
              ? live
              : dflt;
        const { row } = buildParamSliderRow({
          id: p.id,
          label: p.label || "",
          group: resolveParamGroup(sheet, p.id, p.group),
          min: p.min,
          max: p.max,
          def: dflt,
          isPart: false,
          value: startVal,
          onInput: (id, v) => {
            if (Math.abs(v - dflt) > 1e-3)
              draft.values[id] = Number(v.toFixed(3));
            else delete draft.values[id];
            window.__live2dAgent.setParameter(id, v);
            presetStuckIds.add(id);
            freezeModelForEdit(presetFreezeInfo, true);
            paintDraft();
          },
          onCommit: () => {
            if (state.frozen) freezeModelForEdit(presetFreezeInfo, true);
          },
        });
        presetSliders.appendChild(row);
      }
      for (const p of parts) {
        if (!p || !p.id) continue;
        const dflt = typeof p.def === "number" ? p.def : 1;
        const live = readAny(p.id, true);
        const startVal =
          draft.parts[p.id] != null
            ? draft.parts[p.id]
            : live != null && Number.isFinite(live)
              ? live
              : dflt;
        const { row } = buildParamSliderRow({
          id: p.id,
          label: p.id,
          group: __t("sheet.groupParts"),
          min: 0,
          max: 1,
          def: dflt,
          isPart: true,
          value: startVal,
          onInput: (id, v) => {
            if (Math.abs(v - dflt) > 1e-3)
              draft.parts[id] = Number(v.toFixed(3));
            else delete draft.parts[id];
            window.__live2dAgent.setPartOpacity(id, v);
            presetStuckIds.add(id);
            freezeModelForEdit(presetFreezeInfo, true);
            paintDraft();
          },
          onCommit: () => {
            if (state.frozen) freezeModelForEdit(presetFreezeInfo, true);
          },
        });
        presetSliders.appendChild(row);
      }
    }

    function captureCurrentPose() {
      const sheet = state.lastSheet || loadCharacterSheet();
      if (!sheet) return { ok: false, message: __t("sheet.emptyPlain") };
      if (!state.model)
        return { ok: false, message: __t("sheet.loadFirstShort") };
      const values = {};
      let skipped = 0;
      for (const p of sheet.params || []) {
        if (!p || !p.id) continue;
        const cur = readParam(p.id);
        const def = Number.isFinite(p.def) ? p.def : 0;

        if (Math.abs(cur - def) > 1e-3) values[p.id] = Number(cur.toFixed(3));
        else skipped++;
      }
      const parts = {};
      const cm = coreModel();
      const gm = cm && cm.getModel ? cm.getModel() : cm;
      for (const pt of sheet.parts || []) {
        const id = pt && pt.id ? pt.id : pt;
        if (!id) continue;
        let cur = null;
        try {
          if (gm && typeof gm.getPartOpacityById === "function")
            cur = gm.getPartOpacityById(id);
        } catch (e) {
          cur = null;
        }
        if (cur === null || !Number.isFinite(cur)) continue;
        const def = pt && Number.isFinite(pt.def) ? pt.def : 1;
        if (Math.abs(cur - def) > 1e-3) parts[id] = Number(cur.toFixed(3));
      }
      return { ok: true, values, parts, skipped };
    }

    if (shEls.capture) {
      shEls.capture.addEventListener("click", () => {
        const res = captureCurrentPose();
        if (!res.ok) {
          if (shEls.captureInfo) {
            shEls.captureInfo.textContent = res.message;
            shEls.captureInfo.className = "note-status err";
          }
          return;
        }
        draft = { values: res.values, parts: res.parts };
        paintDraft();
        renderPresetSliders(state.lastSheet || loadCharacterSheet());
        freezeModelForEdit(presetFreezeInfo, true);
        const n =
          Object.keys(res.values).length + Object.keys(res.parts).length;
        if (shEls.captureInfo) {
          shEls.captureInfo.textContent = n
            ? n + " nilai diambil (" + res.skipped + " param default dilewati)"
            : "model masih di pose default — tidak ada yang diambil";
          shEls.captureInfo.className = "note-status" + (n ? " ok" : "");
        }
      });
    }

    if (shEls.clear) {
      shEls.clear.addEventListener("click", () => {
        draft = { values: {}, parts: {} };
        if (shEls.name) shEls.name.value = "";
        releasePresetPreview();
        paintDraft();
        renderPresetSliders(state.lastSheet || loadCharacterSheet());
        setPresetStatus(__t("pe.cleared"), "");
        if (shEls.captureInfo) {
          shEls.captureInfo.textContent = "";
          shEls.captureInfo.className = "note-status";
        }
      });
    }

    if (shEls.name && shEls.cat) {
      const preflight = () => {
        if (shEls.cat.value !== "gerak") {
          setPresetStatus("");
          return;
        }
        const nm = shEls.name.value.trim();
        if (!nm) {
          setPresetStatus("");
          return;
        }
        const chk = checkGerakName(nm, state.lastSheet);
        if (!chk.ok) {
          // checkGerakName dijaga guard legacy (diekstrak via vm, tanpa i18n)
          // — pesannya dilokalkan di sini berdasarkan code verdict.
          const msg =
            chk.code === "empty"
              ? __t("pe.nameEmpty")
              : chk.code === "motion-group"
                ? __t("pe.nameTaken", {
                    name: nm,
                    conflict: chk.conflictWith || "",
                  })
                : chk.message;
          setPresetStatus(
            msg + " " + __t("pe.suggest", { s: chk.suggestion }),
            "err",
          );
        } else setPresetStatus(__t("pe.nameOk"), "ok");
      };
      shEls.name.addEventListener("input", preflight);
      shEls.cat.addEventListener("change", preflight);
    }

    if (shEls.save) {
      shEls.save.addEventListener("click", async () => {
        const name = shEls.name ? shEls.name.value.trim() : "";
        const category = shEls.cat ? shEls.cat.value : "properti";
        if (!name) {
          setPresetStatus(__t("pe.nameRequired"), "err");
          return;
        }

        if (category === "gerak") {
          setPresetStatus(__t("pe.gerakNeedsSteps"), "err");
          return;
        }
        if (
          !Object.keys(draft.values).length &&
          !Object.keys(draft.parts).length
        ) {
          setPresetStatus(__t("pe.noValuesCapture"), "err");
          return;
        }
        shEls.save.disabled = true;
        setPresetStatus(__t("sys.saving"));
        try {
          const saved = await saveUserPreset({
            name,
            category,
            values: draft.values,
            parts: draft.parts,
          });
          setPresetStatus(__t("pe.savedNamed", { name: saved.name }), "ok");
          sheetCatFilter = saved.category;
          releasePresetPreview();
          refreshSheetUI();
        } catch (e) {
          const msg =
            e.code === "motion-group"
              ? __t("pe.nameTaken", {
                  name: e.gerakName || "",
                  conflict: e.conflictWith || "",
                }) +
                " " +
                __t("pe.suggest", { s: e.suggestion || "" })
              : e.message;
          setPresetStatus(__t("sys.errGeneric", { msg }), "err");
        } finally {
          shEls.save.disabled = false;
        }
      });
    }

    if (shEls.analyze) {
      shEls.analyze.addEventListener("click", async () => {
        shEls.analyze.disabled = true;
        setSheetStatus(__t("sheet.analyzing"), "busy");

        const [labels, presets] = await Promise.allSettled([
          triggerAIParamClassification(),
          analyzeSheetPresets(),
        ]);
        try {
          const parts = [];
          if (presets.status === "fulfilled") {
            const v = presets.value || { count: 0 };
            const n = v.count ? v.count : 0;
            parts.push(
              n
                ? __t("sheet.suggestCount", { n })
                : __t("sheet.noNewSuggestions"),
            );
            if (v.note) parts.push(v.note);
          } else {
            parts.push(__t("sheet.presetFail", { msg: presets.reason.message }));
          }
          if (labels.status === "fulfilled") {
            const n =
              labels.value && labels.value.count ? labels.value.count : 0;
            if (n) parts.push(__t("sheet.labeled", { n }));
          } else {
            parts.push(__t("sheet.labelFail", { msg: labels.reason.message }));
          }
          const bad =
            presets.status === "rejected" || labels.status === "rejected";
          setSheetStatus(parts.join(" · "), bad ? "err" : "ok");
          refreshSheetUI();
        } finally {
          shEls.analyze.disabled = false;
        }
      });
    }

    if (shEls.reloadFile) {
      shEls.reloadFile.addEventListener("click", async () => {
        shEls.reloadFile.disabled = true;
        try {
          const sheet = await fetchSheetFile();
          if (!sheet) {
            shEls.reloadStatus.textContent = __t("sheet.noFileOnServer");
            shEls.reloadStatus.className = "note-status err";
            return;
          }
          if (!sheet.presets || typeof sheet.presets !== "object")
            sheet.presets = { user: [], ai: [] };
          state.lastSheet = sheet;
          try {
            localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
          } catch (e) {}
          hydrateCaps(sheet);
          draft = { values: {}, parts: {} };
          refreshSheetUI();
          if (
            presetEditorPopup &&
            !presetEditorPopup.classList.contains("hidden")
          ) {
            paintDraft();
            renderPresetSliders(sheet);
          }
          shEls.reloadStatus.textContent = __t("sheet.reloaded");
          shEls.reloadStatus.className = "note-status ok";
        } catch (e) {
          shEls.reloadStatus.textContent = __t("sys.errGeneric", { msg: e.message });
          shEls.reloadStatus.className = "note-status err";
        } finally {
          shEls.reloadFile.disabled = false;
        }
      });
    }

    const adEls = {
      list: $("#adoption-list"),
      save: $("#btn-adoption-save"),
      status: $("#adoption-status"),
    };
    let adDisabled = new Set();

    refreshSheetUI = () => {
      const sheet = state.lastSheet || loadCharacterSheet();
      paintSheetSummary(sheet);
      paintSheetCats(sheet);
      paintPresetList(sheet);

      if (pnPopup && !pnPopup.classList.contains("hidden"))
        renderParamNotesPopup(sheet);
      paintDraft();
      renderPresetSliders(sheet);
      loadAdoption();
    };
    refreshSheetUI();

    function currentModelFolder() {
      const parts = String(state.modelPath || "").split("/");
      return parts.length >= 2 ? parts[1] : null;
    }

    async function loadAdoption() {
      if (!adEls.list) return;
      const folder = currentModelFolder();
      if (!folder) {
        setAdoptionMsg(__t("sheet.loadFirstShort"), "");
        return;
      }
      try {
        const r = await fetch(
          API +
            "/api/model/expressions-adoption?name=" +
            encodeURIComponent(folder),
        );
        if (!r.ok) throw new Error("HTTP " + r.status);
        const info = await r.json();
        const exprs = Array.isArray(info.expressions) ? info.expressions : [];
        adDisabled = new Set(Array.isArray(info.disabled) ? info.disabled : []);
        if (!exprs.length) {
          setAdoptionMsg(__t("sheet.noExp3"), "");
          return;
        }
        adEls.list.textContent = "";
        for (const e of exprs) {
          const row = document.createElement("div");
          row.className = "preset-item" + (e.declared ? " is-ai" : "");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = !!e.enabled;
          cb.id = "adopt_" + e.Name;
          cb.addEventListener("change", () => {
            if (cb.checked) adDisabled.delete(e.Name);
            else adDisabled.add(e.Name);
          });
          const lbl = document.createElement("label");
          lbl.className = "p-name";
          lbl.htmlFor = cb.id;
          lbl.textContent =
            e.Name + (e.declared ? __t("sheet.declaredSuffix") : __t("sheet.orphanSuffix"));
          row.appendChild(cb);
          row.appendChild(lbl);

          const testBtn = document.createElement("button");
          testBtn.type = "button";
          testBtn.className = "p-act";
          testBtn.textContent = __t("sheet.testBtn");
          testBtn.title = __t("sheet.testExprTip");
          testBtn.addEventListener("click", async () => {
            if (!state.model) {
              setAdoptionMsg(__t("sheet.loadFirstShort"), "err");
              return;
            }
            testBtn.disabled = true;
            try {
              // Vocabulary ekspresi dikumpulkan sekali saat model dimuat;
              // file .exp3 yang muncul sesudahnya tampil di daftar ini tapi
              // tak dikenal jalur apply — muat ulang model dulu, baru pasang.
              const known = (state.modelExpressions || []).some(
                (n) => String(n).toLowerCase() === String(e.Name).toLowerCase(),
              );
              if (!known) {
                setSheetStatus(
                  __t("sheet.exprReloading", { name: e.Name }),
                  "busy",
                );
                await loadModel(state.modelPath);
              }
              // Langsung lewat facade: tombol ini menguji file .exp3 spesifik,
              // bukan routing emosi (preset/klip) yang bisa menangkap nama sama.
              const ok = state.model
                ? await state.model.expression(e.Name)
                : false;
              if (ok)
                setSheetStatus(
                  __t("sheet.exprApplied", { name: e.Name }),
                  "ok",
                );
              else
                setSheetStatus(
                  __t("sheet.exprFail", { name: e.Name }),
                  "err",
                );
            } catch (err) {
              setSheetStatus(
                __t("sheet.exprFail", { name: e.Name }) + " · " + err.message,
                "err",
              );
            } finally {
              testBtn.disabled = false;
            }
          });
          row.appendChild(testBtn);
          adEls.list.appendChild(row);
        }
      } catch (e) {
        setAdoptionMsg(__t("sheet.loadFail", { msg: e.message }), "err");
      }
    }

    function setAdoptionMsg(msg, kind) {
      if (!adEls.list) return;
      adEls.list.textContent = "";
      const d = document.createElement("div");
      d.className = "preset-empty" + (kind ? " " + kind : "");
      d.textContent = msg;
      adEls.list.appendChild(d);
    }

    if (adEls.save) {
      adEls.save.addEventListener("click", async () => {
        adEls.save.disabled = true;
        if (adEls.status) {
          adEls.status.textContent = __t("sys.saving");
          adEls.status.className = "note-status";
        }
        const folder = currentModelFolder();
        if (!folder) {
          if (adEls.status) adEls.status.textContent = __t("sheet.loadFirstShort");
          adEls.save.disabled = false;
          return;
        }
        try {
          const r = await fetch(API + "/api/model/expressions-adoption", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: folder,
              disabled: Array.from(adDisabled),
            }),
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.ok) throw new Error(d.error || "HTTP " + r.status);
          if (adEls.status) {
            adEls.status.textContent =
              "tersimpan (" + adDisabled.size + " dimatikan)";
            adEls.status.className = "note-status ok";
          }

          if (state.model) {
            try {
              await loadModel(state.modelPath);
            } catch (e) {
              console.warn("[adoption] reload failed:", e.message);
            }
          }
        } catch (e) {
          if (adEls.status) {
            adEls.status.textContent = __t("sys.errGeneric", { msg: e.message });
            adEls.status.className = "note-status err";
          }
        } finally {
          adEls.save.disabled = false;
        }
      });
    }

  }

  const SHEET_SCHEMA_VERSION = 5;

  const USER_AUTHORED_FIELDS = ['userNote', 'config', 'paramGroups', 'presets', 'probeApprovals'];

  const PRESET_CATEGORIES = ["emosi", "properti", "aksesoris", "gerak"];

  // Label tampilan kategori dipisah dari nilai penyimpanan: kategori di sheet
  // memakai key tetap (emosi/properti/...), teks tab/option mengikuti i18n.
  const PRESET_CAT_LABELS = {
    emosi: "sheet.cat.emosi",
    properti: "sheet.cat.properti",
    aksesoris: "sheet.cat.aksesoris",
    gerak: "sheet.cat.gerak",
  };
  const catLabel = (cat) => __t(PRESET_CAT_LABELS[cat] || cat);

  // Bounds for the SEMANTIC pose fields used by a 'gerak' preset's steps.
  //
  // ±30 for bodyX/bodyY/bodyZ is DELIBERATE and matches applyActions() in
  // agent.js — see the long comment there. Do not narrow either one to ±20
  // without changing both: the whole point is that a preset the user designed
  // and a directive the LLM emitted obey the same limit.
  const STEP_FIELD_BOUNDS = {
    ax: 30,
    ay: 30,
    az: 30,
    bodyX: 30,
    bodyY: 30,
    bodyZ: 30,
    ex: 1,
    ey: 1,
    mouthForm: 1,
    browLY: 1,
    browRY: 1,
    browLF: 1,
    browRF: 1,
    smileL: 1,
    smileR: 1,
    mouthOpen: 1,
  };

  const STEP_MS_MIN = 40;
  const STEP_MS_MAX = 3000;
  const STEP_COUNT_MAX = 12;
  const STEP_TOTAL_MS_MAX = 8000;

  const MODEL_CONFIG_DEFAULTS = {
    blink: true,
    idle: true,
    framing: "upper",
    gazeHead: 1,
    gazeEyes: 1,
    gazeBody: 1,
    ttsRate: 1,
    ttsPitch: 1.15,
    // Penekanan resonansi hidung (cempreng) — khusus SuperTonic native.
    ttsNasal: 0,
    // Default "auto" = suara mengikuti bahasa teks balasan.
    ttsLang: "auto",
    ttsVoiceName: "",

    displayName: "",

    bgColor: "",
    bgImage: "",
    bgDim: 0.45,
  };

  const FRAMING_MODES = ["upper", "full"];

  const TTS_RATE_RANGE = { min: 0.5, max: 2 };
  const TTS_PITCH_RANGE = { min: 0, max: 2 };
  const TTS_NASAL_RANGE = { min: 0, max: 1 };

  state.modelConfig = Object.assign({}, MODEL_CONFIG_DEFAULTS);

  wireUI();

  (async () => {
    // Satu-exe: pastikan basis HTTP sudah loopback proses-sendiri (IPC
    // server_port) sebelum fetch boot pertama.
    await refreshApiBase();
    const q = new URLSearchParams(location.search).get("model");
    if (q) {
      try {
        const r = await fetch(
          API + "/api/model/path?name=" + encodeURIComponent(q),
        );
        if (r.ok) {
          const d = await r.json();
          if (d.path) {
            await loadModel(d.path);
            return;
          }
        }
      } catch (e) {
        console.warn("[boot] ?model load failed, using default", e);
      }
    }

    let names = [];
    try {
      names = await window.__transport.modelList();
    } catch (e) {
      console.warn("[boot] model list failed", e);
    }
    if (!names.length) {
      showNoModelState();
      return;
    }

    let pick = names[0];
    try {
      const last = localStorage.getItem("live2d_last_model");
      if (last && names.includes(last)) pick = last;
    } catch (e) {
      /* localStorage bisa terlarang — pakai model pertama */
    }
    try {
      const r = await fetch(
        API + "/api/model/path?name=" + encodeURIComponent(pick),
      );
      if (r.ok) {
        const d = await r.json();
        if (d.path) {
          await loadModel(d.path);
          return;
        }
      }
    } catch (e) {
      console.warn("[boot] last/default load failed", e);
    }
    loadModel();
  })();

  app.ticker.add(() => {
    if (state.model && !$("#loader").classList.contains("done")) {
      // Loader hilang cepat begitu model siap (dulu 600+650 ms — overlay
      // menghalangi panggung hampir 1,5 dtk setelah model termuat).
      $("#loader").classList.add("done");
      setTimeout(() => {
        $("#loader").classList.add("fade-out");
        setTimeout(() => $("#loader").classList.add("hidden"), 300);
      }, 200);
    }
  });

  // Amplitudo & durasi sengaja diperbesar (±14-18°, 0.9-1.6 dtk) — gerakan
  // perlu TERLIHAT jelas di panggung; versi lama (±6-12°, 0.6 dtk) terlalu
  // halus sehingga dianggap tidak berjalan.
  // GESTURE_LIBRARY (9 gesture prosedural bawaan) DIHAPUS (keputusan user,
  // 2026-09-27): model Live2D tidak bisa memakainya secara bermakna — gerak
  // kini seluruhnya dari klip native milik model + motion buatan user/preset.

  const haveMotionSystem =
    typeof MotionRegistry !== "undefined" &&
    typeof MotionRuntime !== "undefined" &&
    typeof MotionDSL !== "undefined";
  const motionRegistry = haveMotionSystem
    ? MotionRegistry.createRegistry()
    : null;

  let motionApplied = {};
  const motionRoleIds = new Set();
  const POSE_FIELDS = {
    ax: 1,
    ay: 1,
    az: 1,
    ex: 1,
    ey: 1,
    bodyX: 1,
    bodyY: 1,
    bodyZ: 1,
    mouthForm: 1,
    browLY: 1,
    browRY: 1,
    browLF: 1,
    browRF: 1,
    smileL: 1,
    smileR: 1,
    mouthOpen: 1,
  };
  function unwindMotionDelta() {
    motionRoleIds.clear();
    const P = state.aiPose;
    for (const k in motionApplied) {
      if (motionApplied[k]) P[k] = (P[k] || 0) - motionApplied[k];
    }
    motionApplied = {};
  }
  const motionBridge = haveMotionSystem
    ? {
        transitionPose: () => state.model?.transitionPose?.(),
        now: () => performance.now(),
        getPoseBase: () => {
          const P = state.aiPose;
          return {
            ax: P.ax || 0,
            ay: P.ay || 0,
            az: P.az || 0,
            ex: P.ex || 0,
            ey: P.ey || 0,
            bodyX: P.bodyX || 0,
            bodyY: P.bodyY || 0,
            bodyZ: P.bodyZ || 0,
            mouthForm: P.mouthForm || 0,
            browLY: P.browLY || 0,
            browRY: P.browRY || 0,
            browLF: P.browLF || 0,
            browRF: P.browRF || 0,
            smileL: P.smileL || 0,
            smileR: P.smileR || 0,
            mouthOpen: P.mouthOpen || 0,
          };
        },
        getSupports: () => {
          const s = new Set();
          if (state.caps.hasHead) s.add("head");
          if (state.caps.hasEyes) s.add("eyes");
          if (state.caps.hasMouth) s.add("mouth");
          if (state.caps.hasBody) s.add("body");
          const RI = state.caps.ids || {};
          if (
            state.caps.hasBrow ||
            RI.browLY ||
            RI.browRY ||
            RI.browLForm ||
            RI.browRForm
          )
            s.add("brow");
          return s;
        },

        getOwnedParams: () => (state.caps && state.caps.params) || null,
        readParam: (id) => readParam(id),

        applyParamDrive: (vals) => setRawDrive(stripApertureDrive(vals)),
        releaseParamDrive: (ids) => {
          if (!ids || !ids.length) return;
          const patch = {};
          for (const id of ids) {
            // Kedip framework kembali mengendalikan kelopak pada frame
            // berikutnya. Jangan pulihkan sampel lama dari tengah kedip.
            if (state.rawDrivePrev && (id === roleId("eyeLOpen") || id === roleId("eyeROpen")))
              delete state.rawDrivePrev[id];
            patch[id] = null;
          }
          setRawDrive(patch);
        },
        applyPoseDelta: (d) => {
          unwindMotionDelta();
          const P = state.aiPose;
          for (const k in d) {
            if (!POSE_FIELDS[k]) continue;
            const id = roleId(MotionDSL.ROLE_FOR_FIELD[k]);
            if (id) motionRoleIds.add(id);
            if (!d[k]) continue;
            P[k] = (P[k] || 0) + d[k];
            motionApplied[k] = d[k];
          }
        },
        clearPoseDelta: unwindMotionDelta,
        playNative: (g, nat) => {
          try {
            // Resolusi exact: entri registry/state dulu (punya durasi + loop),
            // lalu data native dari runtime, terakhir jalur lama (grup acak).
            const known = (state.nativeClips || []).find(
              (c) => c.id === "motion_" + g,
            );
            const exact =
              known ||
              (nat &&
              nat.group != null &&
              typeof nat.index === "number" &&
              nat.index >= 0
                ? nat
                : null);
            if (exact) {
              playNativeClip(exact);
            } else {
              // Jalur lama: id tanpa data native → grup acak (index -1).
              state.model.motion(g, -1, 2);
              state.clipStartedAt = performance.now();
              state.clipUntil = state.clipStartedAt + 2200 + 250;
              state.clipName = g;
              state.impulse = Math.min(1.0, state.impulse + 0.3);
            }
          } catch (e) {
            console.warn("[motion] native play failed:", g, e.message);
          }
        },
      }
    : null;
  const motionRuntime = haveMotionSystem
    ? MotionRuntime.createRuntime(motionRegistry, motionBridge)
    : null;

  // Reaksi otomatis hanya memakai klip paket model aktif. Jangan menghentikan
  // preview manual yang kebetulan memainkan ID yang sama.
  let packReaction = null;
  function stopPackReaction(trigger) {
    if (packReaction && (!trigger || packReaction.trigger === trigger))
      motionRuntime.stop(packReaction.id);
  }
  function playPackReaction(trigger) {
    if (!motionRuntime || !state.model || !state.idleEnabled || state.frozen ||
        state.isDragging || state.talking || state.speechReserved || state.aiLock || clipIsPlaying() ||
        document.hidden || window.__modeRuntime?.active !== "chat" ||
        $("#toggle-brain")?.checked === false) return 0;
    if (trigger !== "listen" && window.voiceInput?.isBusy?.()) return 0;
    if (trigger !== "return" && window.__agent?.isBusy?.()) return 0;
    if (motionRuntime.isPlaying() && !packReaction) return 0;
    const asset = motionRegistry.nextReaction(trigger);
    if (!asset) return 0;
    if (trigger === "listen" || trigger === "return") stopPackReaction();
    if (motionRuntime.isPlaying()) return 0;
    const intensity = (trigger === "idle" ? 0.58 : 0.75) + Math.random() * 0.2;
    const ok = motionRuntime.play(asset.id, {
      priority: 20, intensity,
      onDone: () => { packReaction = null; },
    });
    if (!ok) return 0;
    packReaction = { id: asset.id, trigger };
    return asset.duration * 1000;
  }

  /** Kumpulkan klip motion native model aktif. Prioritas: state.nativeClips
   * (dibangun buildModelSettings dari manifest adopsi + peta durasi disk),
   * lalu rebuild dari manifest, fallback terakhir definitions facade (grup +
   * jumlah, tanpa durasi). Dipakai initMotionRegistry & buildTaxonomyFromNames. */
  function collectNativeClips() {
    if (state.nativeClips && state.nativeClips.length) return state.nativeClips;
    const build = window.__nativeClips;
    if (!build) return [];
    const fr = state.modelManifest && state.modelManifest.FileReferences;
    let clips = fr
      ? build.build(fr.Motions, state.nativeClipMeta, state.nativeAliases)
      : [];
    if (!clips.length) {
      try {
        const im =
          state.model &&
          state.model.internalModel &&
          state.model.internalModel.motionManager;
        if (im && im.definitions) clips = build.buildFromCounts(im.definitions);
      } catch (e) {}
    }
    return clips;
  }

  /** Muat overlay alias klip native (rename non-destruktif, file model tidak
   * disentuh). Gagal = map kosong — alias garnish, tak boleh mematikan load. */
  async function fetchNativeAliases() {
    try {
      const key = characterSheetKey().replace("live2d_sheet_", "");
      const r = await fetch(
        API + "/api/motions/native-alias?model=" + encodeURIComponent(key),
      );
      if (!r.ok) return {};
      const d = await r.json();
      return d && d.aliases && typeof d.aliases === "object" ? d.aliases : {};
    } catch (e) {
      return {};
    }
  }

  function paintPackStatus(pack, notify) {
    const active = pack?.count > 0;
    const text = !pack ? "" : active ? __t("cfg.packActive", { n: pack.count })
      : pack.matched ? __t("cfg.packReserved")
      : state.model.mocSha256 ? __t("cfg.packUnknown") : __t("cfg.packUnchecked");
    $("#pack-info").hidden = !pack;
    $("#pack-sources").hidden = active;
    $("#pack-browse").hidden = !pack || !motionRegistry.list().length;
    $$(".pack-status").forEach(el => {
      el.textContent = text;
      el.classList.toggle("available", active);
    });
    if (notify) window.showToast?.(text, active ? "success" : "info");
  }

  async function initMotionRegistry(notifyPack = false) {
    if (!haveMotionSystem || !state.model) return;
    const model = state.model;
    // Grup fresh dari manifest (termasuk hasil adopsi) — sheet cache bisa
    // basi karena dibuat saat model belum diadopsi/masih versi lama.
    const manifestGroups =
      state.modelManifest &&
      state.modelManifest.FileReferences &&
      state.modelManifest.FileReferences.Motions &&
      typeof state.modelManifest.FileReferences.Motions === "object"
        ? Object.keys(state.modelManifest.FileReferences.Motions)
        : [];
    if (state.caps) state.caps.motionGroups = manifestGroups;
    const tags = {};
    const T = state.motionTaxonomy;
    if (T && T.clipMeta) {
      for (const c of Object.values(T.clipMeta)) {
        if (!c || !c.name || !c.verb || tags[c.name]) continue;
        tags[c.name] = [c.verb];
      }
    }
    const clips = collectNativeClips();
    const n = motionRegistry.registerNativeClips(clips, tags);
    console.log(
      "[motion] registry:",
      n,
      "klip native (per-klip" + (clips.length ? "" : ", fallback grup") + ")",
    );

    try {
      const key = characterSheetKey().replace("live2d_sheet_", "");
      const r = await fetch(
        API + "/api/motions?model=" + encodeURIComponent(key),
      );
      if (!r.ok) return;
      const data = await r.json();
      if (state.model !== model) return;
      const kept = [];
      for (const a of data.motions || []) {
        const prev = motionRegistry.get(a.id);
        if (!prev || prev.fromPack || prev.source === "user") {
          kept.push(a);
          continue;
        }
        console.warn(
          '[motion] "' + a.id + '" bentrok dengan entri bawaan — dilewati',
        );
      }
      const n = motionRegistry.replaceUserMotions(kept);
      if (n) console.log("[motion] registry:", n, "user motion(s) dimuat");
    } catch (e) {
      console.warn("[motion]", e);
    } finally {
      if (state.model === model) {
        const reserved = (state.lastSheet?.presets?.user || [])
          .filter(p => p.category === "gerak").map(p => p.name);
        model.setPackOwner?.(param => motionRuntime?.packOwner(param));
        const pack = motionRegistry.registerPack(model.mocSha256, __t, reserved, {
          roles: state.caps.ids || {}, ranges: state.paramRange,
        });
        model.setSteppedParams?.(motionRegistry.list().filter(a => a.fromPack)
          .flatMap(a => a.tracks.filter(t => t.param && t.interp === "stepped").map(t => t.param)));
        paintPackStatus(pack, notifyPack);
        window.__agent?.invalidateCapabilityProfile?.();
        window.dispatchEvent(new Event("motion:registry"));
      }
    }
  }

  const PRESET_MOTION_PREFIX = "preset_";
  const presetMotionCache = new Map();
  function playStepsViaRuntime(name, steps) {
    if (!haveMotionSystem) return false;
    const sig = JSON.stringify(steps);
    let hit = presetMotionCache.get(name);
    if (!hit || hit.sig !== sig) {
      const totalMs = steps.reduce((s, st) => s + ((st && st.ms) || 0), 0);
      const r = MotionDSL.sanitizeMotionAsset(
        {
          id:
            PRESET_MOTION_PREFIX +
            name.replace(/[^A-Za-z0-9_\-]/g, "_").slice(0, 48),
          name,
          source: "builtin",
          type: "gesture",
          aiEnabled: false,
          description: "Preset gerak: " + name,
          duration: Math.max(0.2, totalMs / 1000),
          tracks: MotionDSL.stepsToTracks(steps),
        },
        { requireTracks: true, source: "builtin" },
      );
      if (!r.ok) {
        console.warn("[motion] preset", name, "ditolak:", r.errors.join("; "));
        return false;
      }
      hit = { sig, asset: r.asset };
      presetMotionCache.set(name, hit);
    }
    motionRegistry.register(hit.asset, { overwrite: true });
    return motionRuntime.play(hit.asset.id, { priority: 60 });
  }

  function legacyPlaySteps(steps) {
    const P = state.aiPose;
    const base = {
      ax: P.ax || 0,
      ay: P.ay || 0,
      ex: P.ex || 0,
      ey: P.ey || 0,
      bodyX: P.bodyX || 0,
      bodyY: P.bodyY || 0,
      bodyZ: P.bodyZ || 0,
      mouthForm: P.mouthForm || 0,
    };
    const myToken = ++gestureToken;
    let t = 0;
    for (const step of steps) {
      setTimeout(() => {
        if (myToken !== gestureToken) return;
        const d = step.d || {};
        for (const k in base) P[k] = base[k] + (d[k] || 0);
        state.impulse = Math.min(1.0, state.impulse + 0.22);
      }, t);
      t += step.ms;
    }
  }

  // Sheet yang sedang dilihat user di panel: lastSheet bila sudah terisi
  // (simpan/inspeksi/chat pertama), kalau tidak — cache localStorage, sumber
  // yang sama dengan render daftar preset. Dulu applyPreset/findPreset
  // membaca state.lastSheet saja: daftar bisa menampilkan preset dari cache
  // sementara jalur apply membaca kosong, jadi Terap gagal "tidak ada target
  // valid" sampai user pencet Muat Ulang dari File.
  function visibleSheet() {
    return state.lastSheet || loadCharacterSheet();
  }

  function findPreset(name, category) {
    if (!name || typeof name !== "string") return null;
    const sheet = visibleSheet();
    if (!sheet || !sheet.presets) return null;
    const want = name.trim().toLowerCase();
    for (const branch of ['user', 'ai']) {
      const list = sheet.presets[branch] || [];
      for (const p of list) {
        if (category && p.category !== category) continue;
        if (p.name.toLowerCase() === want) return p;
      }
    }
    return null;
  }

  function findGerakPreset(name) {
    return findPreset(name, "gerak");
  }

  // ── Gesture namespace: collision prevention at the point of CREATION ────
  //
  // playGesture() resolves in the order: native motion group → user 'gerak'
  // preset. That order is deliberate and stays: a model's own .motion3.json
  // groups are INTRINSIC data, the same class as .exp3 native expressions —
  // not an "AI suggestion" that a user preset is allowed to beat. The user
  // must never lose access to the model's real motions.
  //
  // The user > ai precedence rule does NOT apply here: that rule is for two
  // sources competing for the SAME slot (presets.user vs presets.ai). Native
  // motion is a different namespace entirely.
  //
  // So instead of letting either side win a name fight, we make the fight
  // impossible: a 'gerak' preset may not be SAVED under a name that already
  // resolves to something else. Then both remain callable, under distinct
  // names, and no lookup is ever silently shadowed.
  //
  // Both spellings of a motion group are reserved because playGesture() strips
  // the prefix — a preset called "motion_Idle" would be swallowed by the group
  // "Idle" just as surely as one called "Idle".
  //
  // (Tabel gesture bawaan dulu ikut di-reserve di sini; tabel itu sudah
  // dihapus — tak ada lagi nama yang direservasi dari sisi aplikasi.)
  function reservedGestureNames(sheet) {
    const s = sheet || state.lastSheet || {};
    const out = new Map();

    for (const g of Array.isArray(s.motionGroups) ? s.motionGroups : []) {
      if (!g) continue;
      const disp = String(g);
      out.set(disp.toLowerCase(), { kind: "motion", display: disp });
      out.set(("motion_" + disp).toLowerCase(), {
        kind: "motion",
        display: "motion_" + disp,
      });
    }
    return out;
  }

  function checkGerakName(name, sheet) {
    const clean = String(name == null ? "" : name)
      .trim()
      .slice(0, 60);
    if (!clean)
      return {
        ok: false,
        code: "empty",
        message: "Nama preset tidak boleh kosong.",
      };
    const hit = reservedGestureNames(sheet).get(clean.toLowerCase());
    if (hit) {
      // Satu-satunya sumber bentrok yang tersisa: motion bawaan MODEL
      // (tabel gesture bawaan aplikasi sudah dihapus).
      return {
        ok: false,
        code: "motion-group",
        conflictWith: hit.display,
        message:
          'Nama "' +
          clean +
          '" sudah dipakai motion bawaan model ("' +
          hit.display +
          '"). Pilih nama lain.',
        suggestion: suggestGerakName(clean, sheet),
      };
    }
    return { ok: true, name: clean };
  }

  function suggestGerakName(name, sheet) {
    const base =
      String(name == null ? "" : name)
        .trim()
        .slice(0, 55) || "Gerak";
    const reserved = reservedGestureNames(sheet);
    const s = sheet || state.lastSheet || {};
    const mine = new Set(
      ((s.presets || {}).user || [])
        .filter(
          (p) => p && p.category === "gerak" && typeof p.name === "string",
        )
        .map((p) => p.name.toLowerCase()),
    );
    const taken = (n) =>
      reserved.has(n.toLowerCase()) || mine.has(n.toLowerCase());
    if (!taken(base)) return base;
    for (let i = 2; i <= 99; i++) {
      const cand = base + " " + i;
      if (!taken(cand)) return cand;
    }
    return base + " " + Date.now();
  }

  function deshadowGerakPresets(sheet) {
    if (!sheet || !sheet.presets || !Array.isArray(sheet.presets.user))
      return sheet;
    const reserved = reservedGestureNames(sheet);
    if (!reserved.size) return sheet;
    for (const p of sheet.presets.user) {
      if (!p || p.category !== "gerak" || typeof p.name !== "string") continue;
      const hit = reserved.get(p.name.toLowerCase());
      if (!hit) continue;
      const from = p.name;
      p.name = suggestGerakName(from, sheet);
      p.renamedFrom = from;
      console.warn(
        '[sheet] gerak preset "' +
          from +
          '" collided with ' +
          (hit.kind === "motion" ? "native motion group" : "builtin gesture") +
          ' "' +
          hit.display +
          '" — renamed to "' +
          p.name +
          '"',
      );
    }
    return sheet;
  }

  async function sheetForWrite() {
    let sheet = state.lastSheet || loadCharacterSheet();
    if (!sheet) sheet = await fetchSheetFile();
    if (!sheet) {
      if (!state.model)
        throw new Error(__t("pe.saveLoadFirst"));
      sheet = inspectModel();
      if (!sheet) throw new Error(__t("pe.sheetCreateFail"));
    }
    if (!sheet.presets) sheet.presets = { user: [], ai: [] };
    if (!Array.isArray(sheet.presets.user)) sheet.presets.user = [];
    if (!Array.isArray(sheet.presets.ai)) sheet.presets.ai = [];
    return sheet;
  }

  async function persistSheet(sheet) {
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    state.lastSheet = sheet;

    let localOk = true;
    try {
      localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
    } catch (e) {
      localOk = false;
      console.warn("[sheet] localStorage save failed:", e.message);
    }

    const res = await fetch(API + "/api/sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelName: sheet.modelName, sheet }),
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(
        (detail.error || "server HTTP " + res.status) +
          (localOk ? " (tersimpan lokal saja)" : ""),
      );
    }
    try {
      window.__agent &&
        window.__agent.invalidateCapabilityProfile &&
        window.__agent.invalidateCapabilityProfile();
    } catch (e) {}
    return sheet;
  }

  async function saveUserPreset(input) {
    const p = normalizePreset(input, "user");
    if (!p) throw new Error(__t("pe.presetInvalid"));

    const sheet = await sheetForWrite();

    if (p.category === "gerak") {
      const verdict = checkGerakName(p.name, sheet);
      if (!verdict.ok) {
        const err = new Error(verdict.message);
        err.code = verdict.code;
        err.suggestion = verdict.suggestion;
        err.conflictWith = verdict.conflictWith;
        err.gerakName = p.name;
        throw err;
      }
    }

    const list = sheet.presets.user;
    const at = list.findIndex(
      (x) =>
        x.category === p.category &&
        x.name.toLowerCase() === p.name.toLowerCase(),
    );
    if (at === -1) list.push(p);
    else list[at] = p;

    projectEmotionPresets(sheet);
    await persistSheet(sheet);
    return p;
  }

  async function deleteUserPreset(category, name) {
    const sheet = await sheetForWrite();
    const want = String(name || "")
      .trim()
      .toLowerCase();
    const at = sheet.presets.user.findIndex(
      (x) => x.category === category && x.name.toLowerCase() === want,
    );
    if (at === -1) return false;
    const [gone] = sheet.presets.user.splice(at, 1);

    if (gone.category === "emosi") {
      if (sheet.supportedEmotions) delete sheet.supportedEmotions[gone.name];
      if (state.supportedEmotions) delete state.supportedEmotions[gone.name];
    }
    await persistSheet(sheet);
    return true;
  }

  async function applyAISuggestion(category, name) {
    const sheet = await sheetForWrite();
    const want = String(name || "")
      .trim()
      .toLowerCase();
    const src = sheet.presets.ai.find(
      (x) => x.category === category && x.name.toLowerCase() === want,
    );
    if (!src) throw new Error('Saran AI "' + name + '" tidak ditemukan.');

    return saveUserPreset(Object.assign({}, src, { source: "user" }));
  }

  const presetPoseParams = new Set();
  const presetPoseParts = new Map();

  // Reset total: hapus SEMUA override yang menempel (preset, aksesori part,
  // impulse/energy dari gesture), hentikan motion & gesture yang berjalan,
  // reset ekspresi + target emosi, lalu kembalikan tiap param ke nilai default
  // model. Dipanggil tombol Reset Pose.
  function releasePresetPose() {
    if (!state.model) return 0;
    let released = 0;

    // 1) Hapus override preset + SEMUA override param lain (aksesori lewat
    //    setPartOpacity juga menulis state.overrides — kalau tidak dibersihkan,
    //    override guard akan menulis ulang nilai lama tiap frame).
    released += Object.keys(state.overrides).length;
    for (const id in state.overrides) delete state.overrides[id];
    presetPoseParams.clear();

    // 2) Part opacity (aksesori/properti): kembalikan ke opacity sebelum
    //    preset dipasang (atau 1 = tampil) lalu tulis langsung ke core model.
    if (presetPoseParts.size) {
      try {
        const cm = state.model.internalModel.coreModel;
        const partDefs = new Map(
          ((state.lastSheet && state.lastSheet.parts) || []).map((p) => [
            (p && p.id) || p,
            typeof p.def === "number" ? p.def : 1,
          ]),
        );
        for (const [id, prev] of presetPoseParts) {
          const v =
            prev != null && Number.isFinite(prev)
              ? prev
              : partDefs.has(id)
                ? partDefs.get(id)
                : 1;
          try {
            cm.setPartOpacityById(id, Math.max(0, Math.min(1, v)));
            released++;
          } catch (e) {}
        }
      } catch (e) {}
      presetPoseParts.clear();
    }

    // 3) Motion & gesture yang sedang berjalan: hentikan semua layer, lalu
    //    mulai idle lagi supaya karakter tidak membeku di pose terakhir.
    try {
      if (window.__live2dAgent?.stopAllMotions) window.__live2dAgent.stopAllMotions();
      else if (window.MotionRuntime?.stopAll) window.MotionRuntime.stopAll();
      startIdleMotion();
    } catch (e) {}

    // 3b) aiPose — pose buatan directive AI ([HEAD:] [EYES:] [MOUTH:] [BODY:])
    //     DITULIS ULANG tiap frame oleh tick loop, jadi kalau tidak di-nol-kan
    //     di sini wajah/badan kembali "marah" seketika setelah reset.
    try {
      state.aiPose = {
        ax: 0, ay: 0, ex: 0, ey: 0,
        bodyX: 0, bodyY: 0, bodyZ: 0,
        mouthForm: 0, breath: 0.45,
      };
      state.aiPoseDirectiveAt = 0;
    } catch (e) {}

    // 4) Nada/gaya dari gesture terakhir + kecepatan animasi kembali normal.
    try {
      state.impulse = 0;
      state.energyBoost = 0;
    } catch (e) {}

    // 5) Ekspresi (.exp3) & target emosi → netral.
    resetEmotion();

    // 6) Tulis nilai default semua parameter model — frame ini langsung
    //    netral (tidak menunggu idle melunak). paramRange mungkin kosong
    //    (API enumerasi berbeda antar versi Cubism core) → fallback baca
    //    langsung dari core model: parameters.{ids,defaultValues,...}.
    try {
      const cm = state.model.internalModel.coreModel;
      const gm = cm && cm.getModel ? cm.getModel() : cm;
      if (gm && gm.parameters && gm.parameters.ids) {
        const P = gm.parameters;
        const ids = P.ids || [];
        const mins = P.minimumValues || [];
        const maxs = P.maximumValues || [];
        const defs = P.defaultValues || [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          if (!id) continue;
          // pastikan paramRange terisi (sekali ini juga memperbaiki reset
          // emosi berikutnya yang bergantung pada range/def)
          if (state.paramRange && !state.paramRange[id]) {
            const lo = mins[i], hi = maxs[i];
            if (typeof lo === "number" && typeof hi === "number") {
              state.paramRange[id] = {
                min: lo, max: hi,
                def: typeof defs[i] === "number" ? defs[i] : (lo + hi) / 2,
              };
            }
          }
          const def =
            state.paramRange && state.paramRange[id] && typeof state.paramRange[id].def === "number"
              ? state.paramRange[id].def
              : typeof defs[i] === "number"
                ? defs[i]
                : 0;
          try { cm.setParameterValueById(id, def, 1); } catch (e) {}
        }
      } else if (cm && state.paramRange) {
        for (const id in state.paramRange) {
          const r = state.paramRange[id];
          if (r && typeof r.def === "number") {
            try { cm.setParameterValueById(id, r.def, 1); } catch (e) {}
          }
        }
      }
    } catch (e) {}

    state.activeProperty = "default";
    state.activeEmotion = "";
    return released;
  }

  function applyPreset(nameOrPreset, category) {
    if (!state.model) return false;
    const preset =
      typeof nameOrPreset === "string"
        ? findPreset(nameOrPreset, category)
        : nameOrPreset;
    if (!preset) return false;

    if (preset.category === 'gerak') { playGesture(preset.name); return true; }

    const sheet = visibleSheet() || {};
    const byId = new Map(
      (sheet.params || []).filter((p) => p && p.id).map((p) => [p.id, p]),
    );
    const partIds = new Set(
      (sheet.parts || []).map((p) => (p && p.id) || p).filter(Boolean),
    );

    let applied = 0;
    for (const [id, raw] of Object.entries(preset.values || {})) {
      const meta = byId.get(id);
      if (!meta) continue;
      const lo = Number.isFinite(meta.min) ? meta.min : -1;
      const hi = Number.isFinite(meta.max) ? meta.max : 1;
      setSticky(id, Math.max(lo, Math.min(hi, Number(raw))), 1);
      presetPoseParams.add(id);
      applied++;
    }
    for (const [id, raw] of Object.entries(preset.parts || {})) {
      if (!partIds.has(id)) continue;
      const v = Math.max(0, Math.min(1, Number(raw)));
      try {
        const cm = state.model.internalModel.coreModel;
        if (!presetPoseParts.has(id)) {
          let prev = null;
          try {
            const gm = cm && cm.getModel ? cm.getModel() : null;
            if (gm && typeof gm.getPartOpacityById === "function")
              prev = gm.getPartOpacityById(id);
          } catch (e) {}
          presetPoseParts.set(id, prev);
        }
        cm.setPartOpacityById(id, v);
        applied++;
      } catch (e) {
        /* part vanished with a model swap — ignore */
      }
    }
    state.impulse = Math.min(1.0, state.impulse + 0.25);
    console.log(
      "[preset] applied",
      preset.category + ":" + preset.name,
      "(" + applied + " targets, source=" + preset.source + ")",
    );
    return applied > 0;
  }

  function projectEmotionPresets(sheet) {
    if (!sheet || !sheet.presets) return;
    if (
      !sheet.supportedEmotions ||
      typeof sheet.supportedEmotions !== "object" ||
      Array.isArray(sheet.supportedEmotions)
    )
      sheet.supportedEmotions = {};

    const userNames = new Set(
      (sheet.presets.user || [])
        .filter((p) => p.category === "emosi")
        .map((p) => p.name),
    );
    // Sheet hanya menyimpan PRESET EMOSI USER. Dulu emosi sintetis hardcode
    // (builtin) ikut diproyeksikan ke sini lalu menimpa ekspresi bawaan
    // model di applyExpression — itu yang bikin .exp3 karakter tak pernah
    // kepakai. Sekarang nama non-user dibuang; vocab model tetap di
    // state.supportedEmotions (refreshRoleEmotions), preset user ditambahkan
    // sebagai lapisan tertinggi.
    for (const name in sheet.supportedEmotions) {
      if (!userNames.has(name)) delete sheet.supportedEmotions[name];
    }
    for (const p of (sheet.presets.user || [])) {
      if (p.category !== "emosi") continue;
      sheet.supportedEmotions[p.name] = p.values || {};
    }
    if (state.supportedEmotions) {
      Object.assign(state.supportedEmotions, sheet.supportedEmotions);
    }
  }

  let gestureToken = 0;

  /** Putar satu klip native exact (grup + index) — dipakai playGesture dan
   * bridge.playNative. clipUntil mengikuti durasi klip bila diketahui; klip
   * Meta.Loop dihentikan saat clipUntil habis supaya auto-idle kembali. */
  function playNativeClip(clip) {
    if (!state.model || !clip) return;
    try {
      state.model.motion(clip.group, clip.index, 2);
      state.clipStartedAt = performance.now();
      const durMs =
        clip.duration && clip.duration > 0 ? clip.duration * 1000 : 2200;
      state.clipUntil = state.clipStartedAt + durMs + 250;
      state.clipName = clip.name || clip.id;
      state.impulse = Math.min(1.0, state.impulse + 0.3);
      if (state._clipStopTimer) {
        clearTimeout(state._clipStopTimer);
        state._clipStopTimer = null;
      }
      if (clip.loop) {
        state._clipStopTimer = setTimeout(() => {
          state._clipStopTimer = null;
          try {
            if (state.model && state.model.stopMotions) state.model.stopMotions();
          } catch (e) {}
        }, durMs + 250);
      }
    } catch (e) {
      console.warn("[motion] native clip play failed:", clip.id, e.message);
    }
  }

  function playNativeGroup(g) {
    if (haveMotionSystem && motionRuntime.play("motion_" + g, { priority: 90 }))
      return;
    try {
      state.model.motion(g, -1, 2);
      state.impulse = Math.min(1.0, state.impulse + 0.3);
    } catch (e) {
      console.warn("[Live2D] Failed to play native motion:", e);
    }
  }

  function playGesture(name) {
    if (!state.model || !name) return;

    if (typeof name === "string") {
      // 1) id klip native exact (motion_<stem>) — resolusi (grup, index) dari
      //    manifest, mencakup grup "" dan grup multi-klip yang dulu hilang.
      const clip = (state.nativeClips || []).find((c) => c.id === name);
      if (clip) {
        playNativeClip(clip);
        return;
      }
      // 2) grup native (paritas registerNativeGroups lama) — data .motion3.json
      //    intrinsic, tetap di-resolve SEBELUM preset user.
      const g = name.replace(/^motion_/, "");
      if (state.caps && state.caps.motionGroups && state.caps.motionGroups.includes(g)) {
        playNativeGroup(g);
        return;
      }
    }

    const preset = findGerakPreset(name);
    if (preset) {
      const steps = sanitizeSteps(preset.steps);
      if (steps && steps.length) {
        if (!(haveMotionSystem && playStepsViaRuntime(name, steps)))
          legacyPlaySteps(steps);
        return;
      }
    }

    if (haveMotionSystem && motionRegistry.has(name))
      motionRuntime.play(name, { priority: 60 });
  }

  function applyRawDrive() {
    const d = state.rawDrive;
    if (!d) return;
    const cm = coreModel();
    if (!cm) return;
    state._rawDriveTicks = (state._rawDriveTicks || 0) + 1;
    const wrote = {};
    for (const id in d) {
      let v = d[id];
      if (!Number.isFinite(v)) continue;
      const r = state.paramRange && state.paramRange[id];
      if (r) v = Math.max(r.min, Math.min(r.max, v));
      wrote[id] = v;
      try {
        cm.setParameterValueById(id, v, 1);
      } catch (e) {}
    }
    state._rawDriveLast = wrote;
  }

  // Offset Lab Mulut: ADD per frame lewat antrean yang sama dengan poke
  // app.js (flush order 900) — menumpuk di atas lipsync (450), bukan
  // menimpanya. Mode SET di lab memakai setSticky (overrides) yang memang
  // menimpa — itu poin eksperimennya.
  function applyMouthLabOffsets() {
    const d = state.mouthLab && state.mouthLab.offsets;
    if (!d) return;
    const cm = coreModel();
    if (!cm) return;
    for (const id in d) {
      const v = d[id];
      if (!Number.isFinite(v) || v === 0) continue;
      try {
        cm.addParameterValueById(id, v, 1);
      } catch (e) {}
    }
  }

  // Gerbang anti-freeze paramDrive: param bukaan mulut (role-resolved) tidak
  // boleh ditulis absolut oleh siapa pun — SET di order 900 menimpa
  // LipsyncUpdater (450) → mulut beku selama bicara. Sumber: Director
  // (paramDrive), bukan jalur manual lab (setSticky sengaja tidak lewat sini).
  function apertureIds() {
    return [roleId("mouthOpenY"), roleId("mouthOpenX")].filter(Boolean);
  }
  function stripApertureDrive(vals) {
    if (!vals || typeof vals !== "object") return vals;
    const owned = apertureIds();
    if (!owned.length) return vals;
    const out = {};
    let dropped = [];
    for (const id in vals) {
      if (owned.includes(id)) {
        dropped.push(id);
        continue;
      }
      out[id] = vals[id];
    }
    if (dropped.length)
      console.warn(
        "[paramDrive] param bukaan mulut ditolak (milik lipsync):",
        dropped.join(", "),
      );
    return Object.keys(out).length ? out : null;
  }

  function setRawDrive(patch) {
    if (!patch || typeof patch !== "object") return;
    if (!state.rawDrive) state.rawDrive = {};
    if (!state.rawDrivePrev) state.rawDrivePrev = {};
    for (const id in patch) {
      const v = patch[id];
      if (v == null) {
        if (id in state.rawDrivePrev) {
          try {
            const cm = coreModel();
            if (cm) cm.setParameterValueById(id, state.rawDrivePrev[id], 1);
          } catch (e) {}
          delete state.rawDrivePrev[id];
        }
        delete state.rawDrive[id];
      } else if (Number.isFinite(Number(v))) {
        if (!(id in state.rawDrivePrev)) state.rawDrivePrev[id] = readParam(id);
        state.rawDrive[id] = Number(v);
      }
    }
    if (!Object.keys(state.rawDrive).length) state.rawDrive = null;
    applyRawDrive();
  }
  function clearRawDrive() {
    const prev = state.rawDrivePrev;
    if (prev) {
      const cm = coreModel();
      for (const id in prev) {
        try {
          if (cm) cm.setParameterValueById(id, prev[id], 1);
        } catch (e) {}
      }
    }
    state.rawDrive = null;
    state.rawDrivePrev = null;
  }

  function listModelParams() {
    const sheet = state.lastSheet;
    if (sheet && Array.isArray(sheet.params) && sheet.params.length) {
      return sheet.params
        .map((p) => ({
          id: p.id,
          label: p.label || p.id,
          group: resolveParamGroup(sheet, p.id, p.group),
          min: Number(p.min),
          max: Number(p.max),
          def: Number(p.def),
          userNote: p.userNote || "",
          estimated: !!p.estimated,
        }))
        .filter((p) => Number.isFinite(p.min) && Number.isFinite(p.max));
    }
    const out = [];
    const cm = coreModel();
    if (!cm) return out;

    try {
      const gm = cm.getModel ? cm.getModel() : cm;
      const P = gm && gm.parameters;
      if (P && P.ids && P.ids.length) {
        for (let i = 0; i < P.ids.length; i++) {
          const id = P.ids[i];
          if (!id) continue;
          out.push({
            id,
            label: id,
            group: "Lainnya",
            min: Number(P.minimumValues[i]),
            max: Number(P.maximumValues[i]),
            def: Number(P.defaultValues[i]),
            userNote: '',
            estimated: false,
          });
        }
      } else if (
        typeof gm.getParameterCount === "function" &&
        typeof gm.getParameterIds === "function"
      ) {
        const ids = gm.getParameterIds();
        const mins = gm.getParameterMinimumValues();
        const maxs = gm.getParameterMaximumValues();
        const defs = gm.getParameterDefaultValues();
        for (let i = 0; i < gm.getParameterCount(); i++) {
          const id = ids[i];
          if (!id) continue;
          out.push({
            id,
            label: id,
            group: "Lainnya",
            min: Number(mins[i]),
            max: Number(maxs[i]),
            def: Number(defs[i]),
            userNote: '',
            estimated: false,
          });
        }
      }
    } catch (e) {
      console.warn("[params] enumerasi langsung gagal:", e.message);
    }
    return out.filter((p) => Number.isFinite(p.min) && Number.isFinite(p.max));
  }

  window.__live2dAgent = {
    playPackReaction,
    stopPackReaction,
    isSpeaking: () => !!state.talking,
    speak,
    stopSpeaking,
    setExpression: applyExpression,
    playSpeechClip: function playSpeechClip(emotion, text, estimateMs, continuation = false) {
      if (!state.model || state.frozen || state.isDragging || motionRuntime?.isPlaying() ||
          clipIsPlaying() || !state.talking || !state.aiLock) return;
      const a = state.ttsAudio;
      const seconds = a && !a.paused && Number.isFinite(a.duration)
        ? (a.duration - a.currentTime) / a.playbackRate : estimateMs / 1000;
      if (!continuation && motionRuntime && a && !a.paused) {
        // Sisakan ruang untuk ekspresi dan pergeseran berat badan. Setelah
        // gestur selesai, cari tekanan berikutnya; jangan ulang di tiap kata.
        let rest = 0;
        let lastTime = a.currentTime;
        let attemptedSrc = "";
        state.continueSpeechGesture = audio => {
          const delta = Math.max(0, audio.currentTime - lastTime) / audio.playbackRate;
          lastTime = audio.currentTime;
          if (motionRuntime.isPlaying() || clipIsPlaying()) { rest = 0; return; }
          if (attemptedSrc === audio.src) return;
          rest += delta;
          if (rest < 0.85 || (rest < 1.6 && state.activeLip?.active && state.speechEnergy < 0.28)) return;
          if ((audio.duration - audio.currentTime) / audio.playbackRate < 1.8) return;
          rest = 0;
          if (!playSpeechClip(emotion, text, estimateMs, true)) attemptedSrc = audio.src;
        };
      }
      const asset = motionRuntime && motionRegistry.speechMotion(text, emotion, seconds, performance.now());
      if (asset) {
        // Lepas hanya gestur otomatis milik ucapan ini. Preview dengan ID
        // sama yang menggantikannya sudah melepas callback lewat onDone.
        const stop = () => motionRuntime.stop(asset.id);
        const started = motionRuntime.play(asset.id, {
          priority: 40, speechGesture: true, intensity: 0.92,
          fitToMs: Math.min(seconds, asset.duration * 1.18) * 1000,
          onDone: () => {
            if (state.stopSpeechGesture === stop) state.stopSpeechGesture = null;
          },
        });
        if (started) {
          state.stopSpeechGesture = stop;
          return true;
        }
      }
      if (!continuation && emotion !== "normal" && Object.hasOwn(window.MotionTaxonomy?.EMOTION_VERBS || {}, emotion))
        playEmotionClip(emotion);
    },

    setAccessory: (paramIdOrName, val) => {
      const preset = findPreset(paramIdOrName, 'aksesoris');
      if (preset) return applyPreset(preset);
      return toggleAccessory(paramIdOrName, val);
    },
    applyPreset,
    findPreset,
    setParameter: (id, v) => {
      setSticky(id, v, 1);
    },

    setPartOpacity: (id, v) => {
      const cm = coreModel();
      if (!cm) return;
      const val = Number(v);
      if (!Number.isFinite(val)) return;
      const clamped = Math.max(0, Math.min(1, val));
      state.overrides[id] = clamped;
      try {
        cm.setPartOpacityById(id, clamped);
      } catch (e) {}
    },
    isReady: () => !!state.model,
    characterFolderName,
    getApertureIds: apertureIds,
    getMouth: () => {
      const mId = roleId("mouthOpenY");
      return mId && state.overrides[mId] != null
        ? state.overrides[mId]
        : state.mouthRest;
    },
    // Character Runtime produksi: singleton lazy (bridge produksi di dalam)
    // + bendera routing. Dipakai jalur behavior idle dan Runtime Lab —
    // instance sama supaya log keputusan lab memperlihatkan keputusan live.
    getCharacterRuntime,
    isRuntimeRouting,
    frameModel,
    zoom: setScaleAroundCenter,
    _getSupportedEmotions: () => state.supportedEmotions || {},

    getExpressibleEmotions: () => {
      const out = {};
      const add = (name, via) => {
        if (name && !out[name]) out[name] = via;
      };
      // Prioritas first-wins: preset emosi user (param) → ekspresi bawaan
      // model (.exp3 "native") → klip emote terukur. supportedEmotions kini
      // HANYA berisi emosi milik model (preset user + klip; nilai null =
      // klip) — emosi sintetis hardcode sengaja TIDAK diiklankan sebagai
      // kemampuan model.
      for (const k of Object.keys(state.supportedEmotions || {}))
        add(k, state.supportedEmotions[k] ? "param" : "clip");
      for (const n of state.modelExpressions || []) add(n, "native");
      const T = state.motionTaxonomy;
      if (T && T.byVerb && typeof MotionTaxonomy !== "undefined") {
        const EV = MotionTaxonomy.EMOTION_VERBS || {};
        for (const emo of Object.keys(EV)) {
          if (emo === "normal") continue;
          const hasClip = EV[emo].some((v) => (T.byVerb[v] || []).length > 0);
          if (hasClip) add(emo, "clip");
        }
      }
      return out;
    },

    expressEmotion: (name) => {
      if (!state.model || !name) return null;
      const via = window.__live2dAgent.getExpressibleEmotions()[name];
      if (!via) return null;
      if (via === "param" || via === "native") {
        applyExpression(name);
        return via;
      }
      return playEmotionClip(name) ? "clip" : null;
    },

    // Diagnostik runtime: satu readout untuk semua mismatch senyap yang
    // pernah menyusup (versi core vs moc, patch lib aktif, pemetaan role,
    // rentang param model). Console.table(window.__live2dAgent.diagnostics())
    diagnostics: () => {
      const cm = coreModel();
      const core = window.Live2DCubismCore;
      const m = state.model;
      const mocBytes = m && m.internalModel && m.internalModel.settings;
      let mocVersion = null;
      try {
        const mocSrc = m && m.internalModel && m.internalModel.__moc;
        if (mocSrc)
          mocVersion = core.Version.getMocVersion(mocSrc, 0) || null;
      } catch (e) {}
      const patches = {
        renderOrdersGetter: false,
        offGroupFactor: false,
        blendModesReader: false,
        premultiplyUpload: false,
      };
      try {
        patches.renderOrdersGetter =
          !!cm &&
          cm.getModel &&
          !!cm.getModel() &&
          cm.getModel().drawables.renderOrders !== undefined;
        patches.offGroupFactor =
          !!(cm && cm.getModel && cm.getModel() &&
          typeof cm.getModel().__offGroupFactor === "function");
        patches.blendModesReader =
          !!cm && cm.getDrawableBlendMode
            ? String(cm.getDrawableBlendMode).includes("blendModes")
            : false;
        patches.premultiplyUpload = String(
          window.Texture && window.Texture.fromURL
            ? window.Texture.fromURL
            : "",
        ).includes("alphaMode");
      } catch (e) {}
      const roles = {};
      for (const role of Object.keys(state.caps.ids || {}))
        roles[role] = state.caps.ids[role];
      const ranges = {};
      for (const role of [
        "angleX",
        "eyeLOpen",
        "mouthOpenY",
        "bodyAngleZ",
        "breath",
      ]) {
        const id = roleId(role);
        if (id && state.paramRange[id])
          ranges[role] = id + " [" + state.paramRange[id].min + ".." +
            state.paramRange[id].max + "] def " + state.paramRange[id].def;
      }
      return {
        model: (m && m.internalModel && m.internalModel.settings &&
          m.internalModel.settings.name) || null,
        coreVersion: core && core.Version
          ? core.Version.csmGetVersion()
          : null,
        mocVersion,
        mocVersionNote:
          mocVersion != null &&
          core && core.Version &&
          core.Version.csmGetLatestMocVersion() < mocVersion
            ? "CORE BASI — moc lebih baru dari core. Update live2dcubismcore.min.js!"
            : null,
        canvasAlpha: typeof window.__l2dCanvasAlpha === "function"
          ? window.__l2dCanvasAlpha()
          : null,
        patches,
        roleCount: Object.keys(roles).length,
        roles,
        paramRanges: ranges,
        emotions: Object.keys(
          window.__live2dAgent.getExpressibleEmotions(),
        ),
        sheetStale: state.sheetStale || null,
        capProbe: state.capProbe || null,
        sheetKey: typeof currentModelKey === "function" ? currentModelKey() : null,
      };
    },

    lockAI: () => {
      // Reservasi rantai mencegah klip idle baru, tetapi gaze, gerak idle
      // dan interaksi pointer tetap berjalan selama sintesis.
      state.speechReserved = true;
      stopPackReaction();
      state.aiPose = {
        ax: 0, ay: 0, ex: 0, ey: 0, bodyX: 0, bodyY: 0, bodyZ: 0,
        mouthForm: 0, breath: 0.45, ...motionApplied,
      };
    },
    beginSpeechPose: () => {
      if (!state.speechReserved || !state.talking || state.frozen) return;
      state.aiLock = true;
      if (state.gazeReturnTimer) {
        clearTimeout(state.gazeReturnTimer);
        state.gazeReturnTimer = null;
      }

      // Lepaskan target kursor lama agar tidak ditarik kembali saat selesai.
      window.__live2dView?.setLookTarget?.(0, 0);
      state.gazeIntent = {
        kind: "face-user",
        startedAt: Date.now(),
        until: Date.now() + 2000,
      };

      startGestureScheduler();
      console.log("[Live2D] AI lock ON — user interaction paused");
    },
    unlockAI: () => {
      state.speechReserved = false;
      if (!state.frozen) {
        if (state.aiLock) state.model?.transitionPose?.(0.46);
        state.aiLock = false;
        state.aiPose = {
          ax: 0, ay: 0, ex: 0, ey: 0, bodyX: 0, bodyY: 0, bodyZ: 0,
          mouthForm: 0, breath: 0.45, ...motionApplied,
        };
      }

      stopGestureScheduler();

      state.look.tax = state.look.tay = 0;
      state.look.tex = state.look.tey = 0;

      // Saat routing aktif, expression state milik Character Runtime —
      // resetEmotion() legacy tidak dipanggil (pelepasan lewat clearExpression
      // di bridge, dipanggil runtime sendiri). Jalur legacy tetap reset penuh.
      if (!isRuntimeRouting()) resetEmotion();
      console.log("[Live2D] AI lock OFF — user control restored");
    },

    // Intent pandangan dari luar (brain.ts: fase mikir, event, dsb).
    setGazeIntent: (kind, opts) => setGazeIntent(kind, opts),

    setAIPose: (pose) => {
      if (!pose || typeof pose !== "object") return;
      // Directive pose AI masuk → tandai segar; scheduler gaze-intent mundur
      // beberapa detik supaya tidak menimpa ekspresi yang AI tentukan sendiri.
      state.aiPoseDirectiveAt = Date.now();
      const P = state.aiPose;
      if (pose.head) {
        if (pose.head.x != null) P.ax = pose.head.x;
        if (pose.head.y != null) P.ay = pose.head.y;
      }
      if (pose.eyes) {
        if (pose.eyes.x != null) P.ex = pose.eyes.x;
        if (pose.eyes.y != null) P.ey = pose.eyes.y;
      }
      if (pose.mouth) {
        if (pose.mouth.form != null) P.mouthForm = pose.mouth.form;
      }
      if (pose.body) {
        if (pose.body.x != null) P.bodyX = pose.body.x;
        if (pose.body.y != null) P.bodyY = pose.body.y;
        if (pose.body.z != null) P.bodyZ = pose.body.z;
      }

      state.impulse = Math.min(1.0, state.impulse + 0.3);
      state.energyBoost = Math.min(0.9, state.energyBoost + 0.22);
    },

    playGesture,
      gestureNames: () => [],

    playMotion: (id, opts) =>
      haveMotionSystem ? motionRuntime.play(id, opts) : false,
    stopMotion: (id) => (haveMotionSystem ? motionRuntime.stop(id) : false),
    stopAllMotions: () => {
      if (haveMotionSystem) motionRuntime.stopAll();
    },
    getActiveMotion: () =>
      haveMotionSystem ? motionRuntime.getActive() : null,

    registerUserMotion: (asset) => {
      if (!haveMotionSystem)
        return { ok: false, error: "modul motion tidak termuat" };
      const r = MotionDSL.sanitizeMotionAsset(asset, {
        requireTracks: true,
        source: "user",
      });
      if (!r.ok) return { ok: false, error: r.errors.join("; ") };
      if (motionRegistry.has(r.asset.id)) {
        const prev = motionRegistry.get(r.asset.id);
        if (prev.source !== "user")
          return {
            ok: false,
            error: 'nama "' + r.asset.id + '" dipakai entri ' + prev.source,
          };
      }
      motionRegistry.register(r.asset, { overwrite: true });
      return { ok: true, asset: r.asset };
    },
    removeUserMotion: (id) =>
      haveMotionSystem ? motionRegistry.remove(id, "user") : false,
    listRegistryMotions: () => (haveMotionSystem ? motionRegistry.list() : []),

    /** Rename klip native via overlay alias (file model TIDAK disentuh).
     * name kosong = hapus alias (kembali ke nama asli). Setelah sukses:
     * daftar klip + registry dibangun ulang, katalog LLM di-refresh. */
    renameNativeMotion: async (file, name) => {
      const f = String(file || "");
      if (!f || f.split(/[\\/]/).includes(".."))
        return { ok: false, error: "path klip tidak valid" };
      try {
        const key = characterSheetKey().replace("live2d_sheet_", "");
        const r = await fetch(API + "/api/motions/native-alias", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: key, file: f, name: String(name || "") }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, error: d.error || "HTTP " + r.status };
        state.nativeAliases = d.aliases || {};
        const fr = state.modelManifest && state.modelManifest.FileReferences;
        if (fr && window.__nativeClips) {
          state.nativeClips = window.__nativeClips.build(
            fr.Motions,
            state.nativeClipMeta,
            state.nativeAliases,
          );
        }
        await initMotionRegistry();
        try {
          window.__agent &&
            window.__agent.invalidateCapabilityProfile &&
            window.__agent.invalidateCapabilityProfile();
        } catch (e) {}
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },

    /** Ambil isi file klip native (untuk impor ke Motion Studio). Path File
     * relatif folder model3.json — URL dirakit dari path model aktif. */
    fetchNativeMotionText: async (file) => {
      const f = String(file || "");
      const mp = String(state.modelPath || "");
      if (!f || !mp || f.split(/[\\/]/).includes(".."))
        throw new Error("path klip tidak valid");
      const dir = mp.split("/").slice(0, -1).join("/");
      const rel = f.startsWith("model/") ? f : dir ? dir + "/" + f : f;
      const r = await fetch(
        API + "/" + rel.split("/").map(encodeURIComponent).join("/"),
      );
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    },

    modelKey: currentModelKey,

    freezeForEdit: (statusEl, persistent) => {
      if (editorFreezeApi) editorFreezeApi.freeze(statusEl, persistent);
    },
    unfreezeForEdit: () => {
      if (editorFreezeApi) editorFreezeApi.unfreeze();
    },

    roleIdFor: (role) => roleId(role),

    setRawDrive,
    clearRawDrive,

    _rawDrive: () => ({
      values: state.rawDrive ? Object.assign({}, state.rawDrive) : null,
      ticks: state._rawDriveTicks || 0,
      tickCount: state._tickCount || 0,
      hasCore: !!coreModel(),
      lastWrite: state._rawDriveLast || null,
      rangeCount: state.paramRange ? Object.keys(state.paramRange).length : 0,
      range: state.rawDrive
        ? Object.keys(state.rawDrive).map((id) => ({
            id,
            r: state.paramRange && state.paramRange[id],
          }))
        : [],
    }),

    listModelParams,

    readParameter: (id) => readParam(id),

    getCapabilityProfile,

    sheet: {
      load: loadCharacterSheet,
      fetchFile: fetchSheetFile,
      inspect: inspectModel,
      resolvePresets,
      resolveParamGroup,
      findPreset,
      categories: () => PRESET_CATEGORIES.slice(),
      builtinGestures: () => [],

      checkGerakName,
      suggestGerakName,

      savePreset: saveUserPreset,
      deletePreset: deleteUserPreset,
      applySuggestion: applyAISuggestion,
      applyPreset,
      saveNote: saveUserNote,

      saveParamNote,
      getParamNote,
      saveConfig: saveModelConfig,

      classifyParams: triggerAIParamClassification,

      approveProbe: approveProbeParams,
      removeProbeApproval,
      getProbeApprovals,
      roleOverridesFromSheet,

      analyzePresets: analyzeSheetPresets,
    },
  };

  function currentModelKey() {
    const p = state.modelPath || "default";
    // \p{L}\p{N}: huruf/angka SEMUA aksara (kanji/kana/romawi) — harus IDENTIK
    // dengan sanitizeKey server; dulu kana dibuang jadi "_".
    return p.replace(/[^\p{L}\p{N}_]/gu, "_");
  }

  function characterSheetKey() {
    return "live2d_sheet_" + currentModelKey();
  }

  function normalizeModelConfig(raw) {
    const c = Object.assign({}, MODEL_CONFIG_DEFAULTS);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return c;
    if (typeof raw.blink === "boolean") c.blink = raw.blink;
    if (typeof raw.idle === "boolean") c.idle = raw.idle;
    if (FRAMING_MODES.indexOf(raw.framing) !== -1) c.framing = raw.framing;

    // Gain keekspresivan gaze per grup sendi (0..2; 1 = netral stack lama).
    for (const k of ["gazeHead", "gazeEyes", "gazeBody"]) {
      const g = Number(raw[k]);
      if (Number.isFinite(g)) c[k] = Math.max(0, Math.min(2, g));
    }

    const r = Number(raw.ttsRate);
    if (Number.isFinite(r))
      c.ttsRate = clamp(r, TTS_RATE_RANGE.min, TTS_RATE_RANGE.max);
    const p = Number(raw.ttsPitch);
    if (Number.isFinite(p))
      c.ttsPitch = clamp(p, TTS_PITCH_RANGE.min, TTS_PITCH_RANGE.max);
    const n = Number(raw.ttsNasal);
    if (Number.isFinite(n))
      c.ttsNasal = clamp(n, TTS_NASAL_RANGE.min, TTS_NASAL_RANGE.max);
    if (
      typeof raw.ttsLang === "string" &&
      (/^[a-zA-Z]{2}(-[a-zA-Z0-9]{2,8})*$/.test(raw.ttsLang) ||
        raw.ttsLang === "auto")
    ) {
      c.ttsLang = raw.ttsLang;
    }
    // Nama voice Web Speech pilihan user (dari dropdown Suara Sistem).
    // Kosong = otomatis: pickVoice cari berdasarkan bahasa seperti dulu.
    if (typeof raw.ttsVoiceName === "string") {
      c.ttsVoiceName = raw.ttsVoiceName
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .slice(0, 120);
    }

    if (typeof raw.displayName === "string") {
      c.displayName = raw.displayName
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .trim()
        .slice(0, 40);
    }

    if (typeof raw.bgColor === "string") {
      const v = raw.bgColor
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .trim()
        .slice(0, 64);
      c.bgColor = v;
    }
    if (
      typeof raw.bgImage === "string" &&
      /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(
        raw.bgImage,
      ) &&
      raw.bgImage.length <= 4 * 1024 * 1024 + 32
    ) {
      c.bgImage = raw.bgImage;
    }
    const d = Number(raw.bgDim);
    if (Number.isFinite(d)) c.bgDim = Math.max(0, Math.min(0.9, d));
    return c;
  }

  function sanitizeSteps(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    let total = 0;
    for (const step of raw) {
      if (out.length >= STEP_COUNT_MAX) break;
      if (!step || typeof step !== "object") continue;
      const d = {};
      const src = step.d && typeof step.d === "object" ? step.d : {};
      for (const k in STEP_FIELD_BOUNDS) {
        const n = Number(src[k]);

        if (Number.isFinite(n) && n !== 0) {
          const b = STEP_FIELD_BOUNDS[k];
          d[k] = Math.max(-b, Math.min(b, n));
        }
      }
      let ms = Number(step.ms);
      if (!Number.isFinite(ms)) ms = STEP_MS_MIN;
      ms = Math.max(STEP_MS_MIN, Math.min(STEP_MS_MAX, Math.round(ms)));
      if (total + ms > STEP_TOTAL_MS_MAX) break;
      total += ms;
      out.push({ d, ms });
    }
    return out;
  }

  function normalizePreset(raw, source) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const name = String(raw.name == null ? "" : raw.name)
      .trim()
      .slice(0, 60);
    if (!name) return null;
    const category =
      PRESET_CATEGORIES.indexOf(raw.category) !== -1
        ? raw.category
        : "properti";
    const num = (obj) => {
      const o = {};
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) return o;
      for (const k of Object.keys(obj)) {
        const n = Number(obj[k]);
        if (typeof k === "string" && k && Number.isFinite(n)) o[k] = n;
      }
      return o;
    };
    const p = {
      name,
      category,

      values: num(raw.values),
      parts: num(raw.parts),
      source: source === "ai" ? "ai" : "user",
      updatedAt:
        typeof raw.updatedAt === "string"
          ? raw.updatedAt
          : new Date().toISOString(),
    };

    if (category === "gerak") p.steps = sanitizeSteps(raw.steps);

    if (typeof raw.renamedFrom === "string" && raw.renamedFrom.trim()) {
      p.renamedFrom = raw.renamedFrom.trim().slice(0, 60);
    }
    return p;
  }

  function normalizePresetList(raw, source) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const p = normalizePreset(item, source);
      if (!p) continue;

      const key = p.category + "\u0000" + p.name.toLowerCase();
      if (seen.has(key))
        out.splice(
          out.findIndex(
            (x) => x.category + "\u0000" + x.name.toLowerCase() === key,
          ),
          1,
        );
      seen.add(key);
      out.push(p);
    }
    return out;
  }

  function normalizePresets(raw) {
    const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return {
      user: normalizePresetList(r.user, "user"),
      ai: normalizePresetList(r.ai, "ai"),
    };
  }

  function normalizeGroupMap(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const k of Object.keys(raw)) {
      const label = String(raw[k] == null ? "" : raw[k])
        .trim()
        .slice(0, 40);
      if (k && label) out[k] = label;
    }
    return out;
  }

  // Normalisasi probeApprovals (v5): {user: {paramId: entri}}. Layer user =
  // hasil approve panel probe — mutlak, tidak pernah ditimpa scan/AI.
  // Entri diawetkan selama bentuknya objek; field numerik di-clamp,
  // string di-trim/cap supaya sheet tidak membesar tanpa batas.
  function normalizeProbeApprovals(raw) {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const userSrc = src.user && typeof src.user === "object" && !Array.isArray(src.user) ? src.user : {};
    const user = {};
    for (const pid of Object.keys(userSrc)) {
      const e = userSrc[pid];
      if (!e || typeof e !== "object" || Array.isArray(e)) continue;
      const id = String(pid).slice(0, 120);
      const out = {};
      if (typeof e.role === "string" && e.role) out.role = e.role.slice(0, 40);
      else out.role = null;
      out.label = typeof e.label === "string" ? e.label.trim().slice(0, 80) : "";
      out.region = typeof e.region === "string" ? e.region.trim().slice(0, 40) : "";
      if (e.sign === 1 || e.sign === -1 || e.sign === 0) out.sign = e.sign;
      if (Array.isArray(e.safeRange) && e.safeRange.length === 2
        && Number.isFinite(e.safeRange[0]) && Number.isFinite(e.safeRange[1])
        && e.safeRange[0] <= e.safeRange[1]) {
        out.safeRange = [Number(e.safeRange[0]), Number(e.safeRange[1])];
      }
      if (Number.isFinite(e.confidence)) out.confidence = Math.max(0, Math.min(1, Number(e.confidence)));
      if (typeof e.modelHash === "string") out.modelHash = e.modelHash.slice(0, 32);
      if (Number.isFinite(e.approvedAt)) out.approvedAt = Number(e.approvedAt);
      if (typeof e.notes === "string") out.notes = e.notes.trim().slice(0, 300);
      user[id] = out;
    }
    return { user };
  }

  function normalizeParamGroups(raw) {
    const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return { user: normalizeGroupMap(r.user), ai: normalizeGroupMap(r.ai) };
  }

  function resolveParamGroup(sheet, paramId, heuristic) {
    const g = (sheet && sheet.paramGroups) || {};
    return (
      (g.user && g.user[paramId]) ||
      (g.ai && g.ai[paramId]) ||
      heuristic ||
      "Kustom"
    );
  }

  function resolvePresets(sheet, category) {
    const P = (sheet && sheet.presets) || {};

    const users = (P.user || [])
      .filter((p) => !category || p.category === category)
      .map((p) => Object.assign({}, p, { source: "user" }));
    const taken = new Set(users.map((p) => p.name.toLowerCase()));
    const ais = (P.ai || [])
      .filter((p) => !category || p.category === category)
      .map((p) =>
        Object.assign({}, p, {
          source: "ai",
          suggestion: taken.has(p.name.toLowerCase()),
        }),
      );
    return users.concat(ais);
  }

  function migrateSheet(sheet) {
    if (!sheet || typeof sheet !== "object" || Array.isArray(sheet))
      return null;
    const v = Number(sheet.schemaVersion) || 0;
    if (v > SHEET_SCHEMA_VERSION) {
      console.warn(
        "[sheet] schemaVersion",
        v,
        "> supported",
        SHEET_SCHEMA_VERSION,
        "— using as-is, not migrating",
      );
      return sheet;
    }
    if (v < 1) {
      if (typeof sheet.userNote !== "string") sheet.userNote = "";
      sheet.schemaVersion = 1;
      console.log(
        "[sheet] migrated v0 -> v1 for",
        sheet.modelName || "(unnamed)",
      );
    }
    if (v < 2) {
      sheet.config = normalizeModelConfig(sheet.config);
      sheet.schemaVersion = 2;
      console.log(
        "[sheet] migrated v1 -> v2 for",
        sheet.modelName || "(unnamed)",
      );
    }
    if (v < 3) {
      if (!sheet.rangeSource) {
        sheet.rangesEstimated = true;
        sheet.rangeSource = "estimated-legacy";
        sheet.needsReinspect = true;
        if (Array.isArray(sheet.params)) {
          for (const p of sheet.params) {
            if (!p || typeof p !== "object") continue;
            p.estimated = true;
            p.estimateSource = p.estimateSource || "legacy-unmeasured";
          }
        }
        if (sheet.paramRange && typeof sheet.paramRange === "object") {
          for (const k in sheet.paramRange) {
            if (
              sheet.paramRange[k] &&
              typeof sheet.paramRange[k] === "object"
            ) {
              sheet.paramRange[k].estimated = true;
            }
          }
        }
        console.warn(
          "[sheet] " +
            (sheet.modelName || "(unnamed)") +
            ": pre-v3 sheet — ranges " +
            "were never measured from Cubism. Flagged as estimated; re-inspect to get real ranges.",
        );
      }
      sheet.schemaVersion = 3;
      console.log(
        "[sheet] migrated v2 -> v3 for",
        sheet.modelName || "(unnamed)",
      );
    }
    if (v < 4) {
      sheet.schemaVersion = 4;
      console.log(
        "[sheet] migrated v3 -> v4 for",
        sheet.modelName || "(unnamed)",
      );
    }
    if (v < 5) {
      sheet.schemaVersion = 5;
      console.log(
        "[sheet] migrated v4 -> v5 for",
        sheet.modelName || "(unnamed)",
      );
    }

    if (typeof sheet.userNote !== "string") sheet.userNote = "";

    sheet.config = normalizeModelConfig(sheet.config);
    if (!Array.isArray(sheet.params)) sheet.params = [];

    for (const p of sheet.params) {
      if (!p || typeof p !== "object") continue;
      if (typeof p.userNote !== "string") p.userNote = "";
      else if (p.userNote.length > 300) p.userNote = p.userNote.slice(0, 300);
    }

    sheet.paramGroups = normalizeParamGroups(sheet.paramGroups);
    sheet.probeApprovals = normalizeProbeApprovals(sheet.probeApprovals);
    sheet.presets = normalizePresets(sheet.presets);
    if (!Array.isArray(sheet.parts)) sheet.parts = [];
    if (!Array.isArray(sheet.accessories)) sheet.accessories = [];
    if (!Array.isArray(sheet.nativeExpressions)) sheet.nativeExpressions = [];
    if (!Array.isArray(sheet.motionGroups)) sheet.motionGroups = [];

    deshadowGerakPresets(sheet);

    const asMap = (v) =>
      v && typeof v === "object" && !Array.isArray(v) ? v : {};
    sheet.roleIds = asMap(sheet.roleIds);
    sheet.paramRange = asMap(sheet.paramRange);
    sheet.supportedEmotions = asMap(sheet.supportedEmotions);
    sheet.controls = asMap(sheet.controls);
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    return sheet;
  }

  function existingUserFields() {
    const carried = {};
    let prev = null;
    try {
      const raw = localStorage.getItem(characterSheetKey());
      if (raw) prev = JSON.parse(raw);
    } catch (e) {}
    if (!prev && state.lastFileSheet) prev = state.lastFileSheet;
    if (!prev && state.lastSheet) prev = state.lastSheet;
    if (!prev) return carried;
    for (const f of USER_AUTHORED_FIELDS) {
      if (prev[f] !== undefined && prev[f] !== null && prev[f] !== "")
        carried[f] = prev[f];
    }

    if (carried.config) carried.config = normalizeModelConfig(carried.config);
    if (carried.paramGroups)
      carried.paramGroups = normalizeParamGroups(carried.paramGroups);
    if (carried.presets) carried.presets = normalizePresets(carried.presets);

    carried.__paramNotes = {};
    if (Array.isArray(prev.params)) {
      for (const p of prev.params) {
        if (
          p &&
          typeof p === "object" &&
          p.id &&
          typeof p.userNote === "string" &&
          p.userNote
        ) {
          carried.__paramNotes[p.id] = p.userNote.slice(0, 300);
        }
      }
    }
    return carried;
  }

  function characterName() {
    const cfg = currentModelConfig();
    if (cfg.displayName) return cfg.displayName;

    const m = /^model\/([^/]+)\//.exec(state.modelPath || "");
    if (m) {
      try {
        return decodeURIComponent(m[1]);
      } catch (e) {
        return m[1];
      }
    }
    return "Lumimi";
  }

  function characterInitial() {
    const n = characterName();
    return Array.from(n)[0] || "?";
  }

  // Folder model = segmen pertama di bawah data/model/ — tempat file avatar
  // (mis. avatar.png / png lain di root folder) dicari oleh /api/model/avatar.
  function characterFolderName() {
    const m = /^model\/([^/]+)/.exec(state.modelPath || "");
    if (!m) return "";
    try {
      return decodeURIComponent(m[1]);
    } catch (e) {
      return m[1];
    }
  }

  function characterAvatarURL() {
    const f = characterFolderName();
    return f
      ? API + "/api/model/avatar?name=" + encodeURIComponent(f)
      : "";
  }

  // Isi satu elemen avatar: <img> dari /api/model/avatar kalau model punya
  // file gambar, kalau tidak → inisial huruf seperti biasa.
  function paintAvatarEl(el, initial) {
    if (!el) return;
    const url = characterAvatarURL();
    const want = url ? url + "&v=" + encodeURIComponent(state.modelPath || "") : "welcome.svg#portrait";
    el.textContent = "";
    let img = el.querySelector("img");
    if (!img) {
      img = document.createElement("img");
      img.alt = initial;
      img.draggable = false;
      img.onerror = () => {
        // Model ternyata tanpa gambar — kembali ke inisial.
        img.remove();
        el.classList.remove("has-image");
        if (!el.textContent) el.textContent = initial;
      };
      el.appendChild(img);
    }
    if (img.getAttribute("src") !== want) img.src = want;
    el.classList.add("has-image");
  }

  function applyCharacterIdentity() {
    const name = characterName();
    const initial = characterInitial();
    document.title = name === "Lumimi" ? name : name + " — Lumimi";
    const nameEl = $(".sb-name");
    if (nameEl) nameEl.textContent = name;

    const avatars = [$(".sb-avatar")].concat(
      Array.from($$(".msg.agent .msg-avatar")),
    );
    for (const el of avatars) {
      if (el) paintAvatarEl(el, initial);
    }
    window.dispatchEvent(new Event("chat:availability"));
  }

  function currentModelConfig() {
    return state.modelConfig || MODEL_CONFIG_DEFAULTS;
  }

  function applyModelConfig(cfg) {
    const c = normalizeModelConfig(cfg);
    state.modelConfig = c;
    state.blinkEnabled = c.blink;
    state.idleEnabled = c.idle;
    if (!state.idleEnabled) stopPackReaction();
    state.gazeGain = { head: c.gazeHead, eyes: c.gazeEyes, body: c.gazeBody };
    window.__live2dView.setGazeGain(state.gazeGain);

    if (state.model) {
      try {
        frameModel(c.framing);
      } catch (e) {
        console.warn("[config] framing failed:", e.message);
      }
    }

    try {
      applyStageBackground(c);
    } catch (e) {
      console.warn("[stage-bg] apply failed:", e.message);
    }

    try {
      applyCharacterIdentity();
    } catch (e) {
      console.warn("[identity] repaint failed:", e.message);
    }
    return c;
  }

  function applyStageBackground(cfg) {
    if (!app || app.destroyed) return;
    const c = normalizeModelConfig(cfg);
    try {
      // Warna atau gambar pilihan pengguna selalu mengalahkan latar tema.
      const stageEl = document.getElementById("stage");
      if (stageEl) stageEl.style.background = c.bgColor || "";
    } catch (e) {
      console.warn("[stage-bg] color invalid:", c.bgColor);
    }

    const want = c.bgImage || "";
    if (!want) {
      removeStageBgImage();
      return;
    }
    if (state._bgImageKey === want) {
      fitStageBgImage(c.bgDim);
      return;
    }
    removeStageBgImage();
    // Gambar latar = <img> DOM di belakang canvas (object-fit: cover).
    const img = document.getElementById("stage-bg");
    if (!img) return;
    img.onload = () => {
      if (img.getAttribute("src") !== want) return;
      img.hidden = false;
      state._bgImageKey = want;
      fitStageBgImage(c.bgDim);
    };
    img.onerror = () => console.warn("[stage-bg] gambar gagal dimuat");
    img.src = want;
  }
  function fitStageBgImage(dim) {
    // object-fit: cover menangani fit; sisa pekerjaan = opacity dim.
    const img = document.getElementById("stage-bg");
    const dimEl = document.getElementById("stage-dim");
    if (img && img.src && !img.hidden && dimEl)
      dimEl.style.opacity = String(Math.max(0, Math.min(0.9, Number(dim) || 0)));
  }
  function removeStageBgImage() {
    const img = document.getElementById("stage-bg");
    const dimEl = document.getElementById("stage-dim");
    if (img) {
      img.removeAttribute("src");
      img.hidden = true;
    }
    if (dimEl) dimEl.style.opacity = "0";
    state._bgImageKey = null;
  }

  function cssColorToHex(str) {
    const s = String(str || "")
      .trim()
      .toLowerCase();
    let m = s.match(/^#([0-9a-f]{3})$/);
    if (m)
      return parseInt(
        m[1]
          .split("")
          .map((ch) => ch + ch)
          .join(""),
        16,
      );
    m = s.match(/^#([0-9a-f]{6})$/);
    if (m) return parseInt(m[1], 16);
    m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
    if (m)
      return (
        (Math.min(255, +m[1]) << 16) |
        (Math.min(255, +m[2]) << 8) |
        Math.min(255, +m[3])
      );
    const named = {
      black: 0x000000,
      white: 0xffffff,
      red: 0xff0000,
      green: 0x008000,
      blue: 0x0000ff,
      gray: 0x808080,
      grey: 0x808080,
      navy: 0x000080,
      teal: 0x008080,
      purple: 0x800080,
      pink: 0xffc0cb,
      orange: 0xffa500,
      yellow: 0xffff00,
      brown: 0xa52a2a,
    };
    if (s in named) return named[s];
    throw new Error("warna tidak dikenal: " + s);
  }

  function loadModelConfigLocal() {
    const sheet = state.lastSheet || loadCharacterSheet();
    return normalizeModelConfig(sheet && sheet.config);
  }

  async function saveModelConfig(patch, { note, voiceOnly } = {}) {
    const model = state.model;
    let sheet = loadCharacterSheet() || state.lastSheet || state.lastFileSheet;
    if (!sheet && model) sheet = await fetchSheetFile();
    if (model !== state.model) throw new Error(__t("cfg.settingsLoadFirst"));
    if (!sheet) {
      if (!state.model)
        throw new Error(__t("cfg.settingsLoadFirst"));
      sheet = inspectModel();
      if (!sheet)
        throw new Error(
          "Inspeksi model gagal, pengaturan tidak bisa disimpan.",
        );
    }
    const merged = normalizeModelConfig(
      Object.assign({}, sheet.config, patch || {}),
    );
    sheet.config = merged;
    if (note !== undefined) sheet.userNote = sanitizeUserNote(note);
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;

    try {
      localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
    } catch (e) {
      console.warn("[config] localStorage write failed:", e.message);
    }
    state.lastSheet = sheet;
    // Menyimpan suara tidak boleh mereset zoom atau pratinjau latar pengguna.
    if (voiceOnly) Object.assign(state.modelConfig, patch);
    else applyModelConfig(merged);

    const key = characterSheetKey().replace("live2d_sheet_", "");
    const res = await fetch(API + "/api/sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelName: key, sheet: sheet }),
    });
    if (!res.ok) {
      let detail = {};
      try {
        detail = await res.json();
      } catch (e) {}
      throw new Error(detail.error || "server HTTP " + res.status);
    }
    try {
      window.__agent &&
        typeof window.__agent.invalidateCapabilityProfile === "function" &&
        window.__agent.invalidateCapabilityProfile();
    } catch (e) {}
    return merged;
  }

  const MAX_USER_NOTE = 2000;

  function sanitizeUserNote(text) {
    let s = String(text == null ? "" : text).replace(/\r\n?/g, "\n");

    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    if (s.length > MAX_USER_NOTE) {
      s = s.slice(0, MAX_USER_NOTE);

      const last = s.charCodeAt(s.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1);
    }
    return s;
  }

  async function saveUserNote(rawText) {
    const note = sanitizeUserNote(rawText);
    let sheet = state.lastSheet || loadCharacterSheet();
    if (!sheet) sheet = await fetchSheetFile();
    if (!sheet) {
      if (!state.model)
        throw new Error(__t("cfg.notesLoadFirst"));
      sheet = inspectModel();
      if (!sheet) throw new Error(__t("pe.sheetCreateFail"));
    }
    sheet.userNote = note;
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    state.lastSheet = sheet;

    let localOk = true;
    try {
      localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
    } catch (e) {
      localOk = false;
      console.warn("[note] localStorage save failed:", e.message);
    }

    const res = await fetch(API + "/api/sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelName: sheet.modelName, sheet }),
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(
        detail.error ||
          "server HTTP " +
            res.status +
            (localOk ? " (tersimpan lokal saja)" : ""),
      );
    }

    try {
      window.__agent &&
        window.__agent.invalidateCapabilityProfile &&
        window.__agent.invalidateCapabilityProfile();
    } catch (e) {}
    return note;
  }

  const MAX_PARAM_NOTE = 300;

  function sanitizeParamNote(text) {
    let s = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    if (s.length > MAX_PARAM_NOTE) {
      s = s.slice(0, MAX_PARAM_NOTE);
      const last = s.charCodeAt(s.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1);
    }
    return s;
  }

  async function saveParamNote(paramId, rawText) {
    if (typeof paramId !== "string" || !paramId)
      throw new Error("paramId wajib ada.");
    const note = sanitizeParamNote(rawText);
    const sheet = await sheetForWrite();
    if (!Array.isArray(sheet.params)) sheet.params = [];
    const pObj = sheet.params.find((p) => p && p.id === paramId);
    if (!pObj)
      throw new Error(
        'Parameter "' + paramId + '" tidak ada di sheet model ini.',
      );
    pObj.userNote = note;
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    await persistSheet(sheet);
    return note;
  }

  function getParamNote(paramId) {
    const sheet = state.lastSheet || loadCharacterSheet();
    const p = ((sheet && sheet.params) || []).find(
      (p) => p && p.id === paramId,
    );
    return p && typeof p.userNote === "string" ? p.userNote : "";
  }

  // ── Probe approvals (sheet v5, layer user) ────────────────────────
  // Satu pintu promosi hasil probe panel → layer `user`. Entri:
  // {paramId, role|null, label, region, sign, safeRange, confidence,
  //  modelHash, notes}. role diisi = override role kanonik (jalur A);
  // role null = param ekstra untuk beat planner (jalur B).
  // Sekalian menulis label kategori ke paramGroups.user supaya slider
  // param berkategori benar (resolveParamGroup: user ?? ai ?? heuristik).
  async function approveProbeParams(entries) {
    if (!Array.isArray(entries) || !entries.length)
      throw new Error("entries kosong");
    const sheet = await sheetForWrite();
    if (!sheet.probeApprovals || typeof sheet.probeApprovals !== "object")
      sheet.probeApprovals = { user: {} };
    if (!sheet.probeApprovals.user || typeof sheet.probeApprovals.user !== "object")
      sheet.probeApprovals.user = {};
    if (!sheet.paramGroups) sheet.paramGroups = { user: {}, ai: {} };
    if (!sheet.paramGroups.user || typeof sheet.paramGroups.user !== "object")
      sheet.paramGroups.user = {};

    const saved = [];
    for (const raw of entries) {
      if (!raw || typeof raw !== "object") continue;
      const pid = String(raw.paramId || "").trim().slice(0, 120);
      if (!pid) continue;
      const entry = {
        role: (typeof raw.role === "string" && raw.role) ? raw.role.slice(0, 40) : null,
        label: String(raw.label || "").trim().slice(0, 80),
        region: String(raw.region || "").trim().slice(0, 40),
      };
      if (raw.sign === 1 || raw.sign === -1 || raw.sign === 0) entry.sign = raw.sign;
      if (Array.isArray(raw.safeRange) && raw.safeRange.length === 2
        && Number.isFinite(raw.safeRange[0]) && Number.isFinite(raw.safeRange[1])
        && raw.safeRange[0] <= raw.safeRange[1]) {
        entry.safeRange = [Number(raw.safeRange[0]), Number(raw.safeRange[1])];
      }
      if (Number.isFinite(raw.confidence))
        entry.confidence = Math.max(0, Math.min(1, Number(raw.confidence)));
      if (typeof raw.modelHash === "string") entry.modelHash = raw.modelHash.slice(0, 32);
      entry.approvedAt = Date.now();
      if (typeof raw.notes === "string" && raw.notes.trim())
        entry.notes = raw.notes.trim().slice(0, 300);

      sheet.probeApprovals.user[pid] = entry;
      // Label kategori slider: label user > region evidensa.
      const cat = entry.label || entry.region;
      if (cat) sheet.paramGroups.user[pid] = cat;
      saved.push({ paramId: pid, ...entry });
    }

    if (!saved.length) throw new Error("tidak ada entri valid");
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    await persistSheet(sheet);
    // Override role baru harus terlihat runtime + roleMap tanpa reload.
    try { applyRoleOverrides(); } catch (e) { console.warn("[sheet] applyRoleOverrides gagal:", e); }
    return saved;
  }

  async function removeProbeApproval(paramId) {
    const pid = String(paramId || "").trim();
    if (!pid) return false;
    const sheet = await sheetForWrite();
    if (!sheet.probeApprovals || !sheet.probeApprovals.user || !(pid in sheet.probeApprovals.user))
      return false;
    delete sheet.probeApprovals.user[pid];
    if (sheet.paramGroups && sheet.paramGroups.user) delete sheet.paramGroups.user[pid];
    sheet.schemaVersion = SHEET_SCHEMA_VERSION;
    await persistSheet(sheet);
    try { applyRoleOverrides(); } catch (e) { console.warn("[sheet] applyRoleOverrides gagal:", e); }
    return true;
  }

  function getProbeApprovals() {
    const sheet = state.lastSheet || loadCharacterSheet();
    const pa = sheet && sheet.probeApprovals;
    return (pa && pa.user && typeof pa.user === "object") ? pa.user : {};
  }

  // Override role dari layer user: {role: paramId} untuk entri ber-role.
  // Validasi keanggotaan paramSet dilakukan di konsumen (mapRoles /
  // applyRoleOverrides) — sumber di sini murni ekstraksi sheet.
  function roleOverridesFromSheet(sheet) {
    const out = {};
    const pa = sheet && sheet.probeApprovals;
    const user = pa && pa.user && typeof pa.user === "object" ? pa.user : {};
    for (const pid of Object.keys(user)) {
      const e = user[pid];
      if (e && typeof e === "object" && typeof e.role === "string" && e.role)
        out[e.role] = pid;
    }
    return out;
  }

  // Terapkan override role user (sheet v5) di atas peta role aktif. Dipanggil
  // dari getCapabilityProfile (setelah sheet model ini termuat — jangan dari
  // buildCaps: state.lastSheet bisa masih sheet model LAMA) dan dari
  // approveProbeParams setelah simpan. Override diverifikasi ulang terhadap
  // paramSet model aktif — id basi dari model lain tidak pernah bocor.
  // Invariant mouthOpenY !== mouthForm dijaga ulang setelah merge (murah).
  function applyRoleOverrides() {
    const ov = roleOverridesFromSheet(state.lastSheet || loadCharacterSheet());
    const valid = {};
    if (state.modelParams instanceof Set) {
      for (const role of Object.keys(ov)) {
        if (state.modelParams.has(ov[role])) valid[role] = ov[role];
        else
          console.warn(
            "[roles] override user ditolak (param tak dimiliki model):",
            role,
            "->",
            ov[role],
          );
      }
    }
    if (Object.keys(valid).length) {
      state.caps.ids = Object.assign({}, state.caps.ids, valid);
      if (
        state.caps.ids.mouthOpenY &&
        state.caps.ids.mouthOpenY === state.caps.ids.mouthForm
      ) {
        delete state.caps.ids.mouthOpenY;
        console.warn(
          "[roles] override membuat mouthOpenY alias mouthForm — mouthOpenY dilepas",
        );
      }
    }
    // Runtime renderer membangun peta role sendiri (RoleController) — dorong
    // subset yang tervalidasi; setRoleOverrides menangani rebuild murah.
    try {
      const v = window.__live2dView;
      if (v && typeof v.setRoleOverrides === "function")
        v.setRoleOverrides(valid);
    } catch (e) {
      console.warn("[roles] setRoleOverrides gagal:", e);
    }
    return Object.keys(valid).length;
  }

  async function refreshUserNoteUI() {
    const box = $("#input-user-note");
    if (!box) return;
    const model = state.model;
    delete box.dataset.edited;
    box.value = "";
    let sheet = state.lastSheet || loadCharacterSheet();
    if (!sheet) sheet = await fetchSheetFile();
    if (model !== state.model || box.dataset.edited) return;
    box.value =
      sheet && typeof sheet.userNote === "string" ? sheet.userNote : "";
    const status = $("#note-status");
    if (status) {
      status.textContent = "";
      status.className = "note-status";
    }
  }

  function inspectModel() {
    if (!state.model) return null;
    const cm = coreModel();
    const m = state.model;

    const rawParams = [];
    let rangeSource = "none";
    try {
      const gm = cm && cm.getModel ? cm.getModel() : null;
      const pp = gm && gm.parameters;

      if (
        pp &&
        pp.ids &&
        pp.minimumValues &&
        pp.maximumValues &&
        pp.defaultValues
      ) {
        rangeSource = "core-arrays";
        const n = pp.count != null ? pp.count : pp.ids.length;
        for (let i = 0; i < n; i++) {
          const id = pp.ids[i];
          if (!id) continue;
          rawParams.push({
            id,
            min: pp.minimumValues[i],
            max: pp.maximumValues[i],
            def: pp.defaultValues[i],

            type: pp.types ? pp.types[i] : undefined,
          });
        }
      } else if (
        (gm || cm) &&
        typeof (gm || cm).getParameterCount === "function" &&
        typeof (gm || cm).getParameterMinimumValue === "function"
      ) {
        // Stack baru (Pixi 8): accessor range ada di wrapper hasil
        // coreModel.getModel() (gm), bukan di backend coreModel (cm) —
        // cm hanya pintu tulis. Stack lama: gm === cm (objek yang sama).
        rangeSource = "wrapper-accessors";
        const src = gm && typeof gm.getParameterMinimumValue === "function" ? gm : cm;
        const count = src.getParameterCount();
        const ids =
          typeof src.getParameterIds === "function"
            ? src.getParameterIds()
            : null;
        for (let i = 0; i < count; i++) {
          // Fallback per-indeks: backend tanpa getParameterIds() plural
          // tidak boleh meloloskan semua param (id kosong → skip semua →
          // sheet jatuh ke rentang tebakan diam-diam).
          let id = ids ? ids[i] : "";
          if (!id && typeof src.getParameterId === "function") {
            const raw = src.getParameterId(i);
            id =
              typeof raw === "string"
                ? raw
                : raw && typeof raw.getString === "function"
                  ? raw.getString()
                  : "";
          }
          if (!id) continue;
          rawParams.push({
            id,
            min: src.getParameterMinimumValue(i),
            max: src.getParameterMaximumValue(i),
            def: src.getParameterDefaultValue(i),
          });
        }
      }

      const bad = rawParams.filter(
        (p) =>
          !Number.isFinite(p.min) ||
          !Number.isFinite(p.max) ||
          !Number.isFinite(p.def) ||
          !(p.min <= p.def && p.def <= p.max),
      );
      if (bad.length) {
        console.warn(
          "[inspect] " +
            bad.length +
            " params failed the min<=def<=max sanity " +
            "check (source=" +
            rangeSource +
            "); discarding measured ranges. First:",
          bad[0],
        );
        rawParams.length = 0;
        rangeSource = "none";
      }
    } catch (e) {
      console.warn("[inspect] param enumeration failed:", e.message);
      rawParams.length = 0;
      rangeSource = "none";
    }
    if (rawParams.length) {
      console.log(
        "[inspect] measured " +
          rawParams.length +
          " parameter ranges from the engine " +
          "(source=" +
          rangeSource +
          ")",
      );
    }

    let rangesEstimated = false;
    if (!rawParams.length && state.modelParams) {
      rangesEstimated = true;
      console.warn(
        "[inspect] enumeration failed — falling back to ESTIMATED ranges for",
        state.modelParams.length,
        "params. AI will be told these are unmeasured.",
      );
      for (const pid of state.modelParams) {
        const meta = findParamMeta(pid);
        rawParams.push({
          id: pid,
          min: meta ? meta.min : -1,
          max: meta ? meta.max : 1,
          def: meta ? meta.def : 0,
          estimated: true,

          estimateSource: meta ? "cubism-standard" : "neutral-default",
        });
      }
    }

    const cdiById = (state.cdiInfo && state.cdiInfo.byId) || null;
    const classified = [];
    const used = new Set();
    for (const rp of rawParams) {
      const label = (cdiById && cdiById.get(rp.id) && cdiById.get(rp.id).label) || rp.id;
      let group;
      if (cdiById && cdiById.get(rp.id) && cdiById.get(rp.id).group) {
        group = cdiGroupTitle(cdiById.get(rp.id).group);
      } else {
        group = "Lainnya";
        if (/physics/i.test(rp.id)) {
          group = "Physics";
        } else {
          for (const gname in PARAM_META) {
            if (PARAM_META[gname][rp.id]) {
              group = gname;
              break;
            }
          }
          if (group === "Lainnya") {
            if (/^ParamAngle/.test(rp.id)) group = "Sudut (Angle)";
            else if (/^ParamEye/.test(rp.id)) group = "Mata (Eye)";
            else if (/^ParamBrow/.test(rp.id)) group = "Alis (Eyebrow)";
            else if (/^ParamMouth/.test(rp.id)) group = "Mulut (Mouth)";
            else if (/^ParamBody/.test(rp.id)) group = "Badan (Body)";
            else if (/^ParamHair/.test(rp.id)) group = "Rambut (Hair)";
            else group = "Kustom";
          }
        }
      }
      const entry = {
        id: rp.id,
        min: rp.min,
        max: rp.max,
        def: rp.def,
        group,
        label,
      };

      if (rp.type === 1) entry.blendShape = true;

      if (rp.estimated) {
        entry.estimated = true;
        entry.estimateSource = rp.estimateSource;
      }
      classified.push(entry);
      used.add(rp.id);
    }

    const parts = enumerateParts().map((p) => ({ ...p, type: "part" }));

    const roleIds = mapRoles(
      new Set(rawParams.map((p) => p.id)),
      getOfficialGroups(m),
    );
    Object.assign(roleIds, m.physicsRoles);
    const ROLE_ID_SET = new Set(Object.values(roleIds).filter(Boolean));

    const isToggleShaped = (p) =>
      p.min >= 0 &&
      p.max <= 1 &&
      p.def === 0 &&
      !ROLE_ID_SET.has(p.id) &&
      !/physics/i.test(p.id);
    const accessories = classified
      .filter(
        (p) =>
          isToggleShaped(p) &&
          (/^Param\d+$/.test(p.id) || p.group === "Kustom"),
      )
      .map((p) => p.id)
      .concat(parts.filter((p) => p.def === 0).map((p) => p.id));

    // supportedEmotions di sheet = HANYA preset emosi buatan user. Dulu
    // hasil inspeksi menanam emosi sintetis buildRoleEmotions() ke sini —
    // itu yang membuat template hardcode menimpa .exp3 bawaan model.
    // Vocab sintetis tetap tersedia sebagai fallback runtime lewat
    // state.roleEmotions (refreshRoleEmotions), bukan disimpan di sheet.
    const supportedEmotions = {};

    const nativeExprs = state.modelExpressions || [];

    let motionGroups = [];
    try {
      const mm = m.internalModel && m.internalModel.motionManager;
      if (mm && mm.definitions) motionGroups = Object.keys(mm.definitions);
    } catch (e) {}

    const paramRange = {};
    for (const p of classified) {
      paramRange[p.id] = { min: p.min, max: p.max, def: p.def };
      if (p.estimated) paramRange[p.id].estimated = true;
    }

    const sheet = {
      schemaVersion: SHEET_SCHEMA_VERSION,
      modelName: currentModelKey(),
      inspectedAt: new Date().toISOString(),
      paramCount: rawParams.length,

      rangesEstimated: rangesEstimated,

      rangeSource: rangesEstimated ? "estimated" : rangeSource,
      params: classified,
      parts: parts,
      paramRange: paramRange,
      roleIds: roleIds,
      accessories: accessories,
      supportedEmotions: supportedEmotions,
      nativeExpressions: nativeExprs,
      motionGroups: motionGroups,

      userNote: '',

      config: Object.assign({}, MODEL_CONFIG_DEFAULTS),

      paramGroups: { user: {}, ai: {} },
      presets: { user: [], ai: [] },
      controls: {
        head: !!(roleIds.angleX || roleIds.angleY),
        eyes: !!(
          roleIds.eyeBallX ||
          roleIds.eyeBallY ||
          roleIds.eyeLOpen ||
          roleIds.eyeROpen
        ),
        eyebrows: !!(roleIds.browLForm || roleIds.browRForm),
        mouth: !!(roleIds.mouthOpenY || roleIds.mouthForm),
        body: !!(
          roleIds.bodyAngleX ||
          roleIds.bodyAngleY ||
          roleIds.bodyAngleZ
        ),
        hair: classified.some((p) => /hair/i.test(p.id)),
      },
    };

    const carriedFields = existingUserFields();
    const carriedNotes = carriedFields.__paramNotes || {};
    delete carriedFields.__paramNotes;
    Object.assign(sheet, carriedFields);

    for (const p of sheet.params) {
      if (p && typeof p === "object" && carriedNotes[p.id])
        p.userNote = carriedNotes[p.id];
    }

    projectEmotionPresets(sheet);
    state.lastSheet = sheet;

    triggerAIParamClassification(sheet, classified, roleIds).catch((e) =>
      console.warn("[inspect] classify failed:", e.message),
    );

    try {
      localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
      console.log(
        "[inspect] character sheet saved:",
        sheet.paramCount,
        "params,",
        accessories.length,
        "accessories,",
        nativeExprs.length,
        "expressions",
      );
    } catch (e) {
      console.warn("[inspect] failed to save sheet:", e.message);
    }

    try {
      fetch(API + "/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelName: sheet.modelName, sheet }),
      })
        .then((r) => r.json().catch(() => ({})))
        .then((j) =>
          console.log(
            "[inspect] character sheet file saved:",
            j.path || j.error || "(unknown)",
          ),
        )
        .catch(() => {});
    } catch (e) {
      console.warn("[inspect] failed to push sheet to server:", e.message);
    }

    return sheet;
  }

  async function triggerAIParamClassification(sheet, classified, roleIds) {
    if (!sheet) {
      sheet = state.lastSheet || loadCharacterSheet();
      if (!sheet) throw new Error(__t("sheet.emptyPlain"));
    }
    if (!Array.isArray(classified)) classified = sheet.params || [];
    if (!roleIds) roleIds = sheet.roleIds || {};
    if (!sheet.roleIds) sheet.roleIds = {};
    if (!Array.isArray(sheet.accessories)) sheet.accessories = [];
    try {
      if (!sheet.paramGroups) sheet.paramGroups = { user: {}, ai: {} };

      // The .ai branch is a suggestion cache, so it is rebuilt from scratch on
      // every run rather than accumulating stale labels from older classifies.
      // .user is never touched here.
      sheet.paramGroups.ai = {};
      const mappedParamIds = new Set(Object.values(roleIds || {}));
      const unmapped = classified.filter(
        (p) =>
          !mappedParamIds.has(p.id) && !p.id.toLowerCase().includes("physics"),
      );
      if (!unmapped.length) return { count: 0 };

      const res = await fetch(API + "/api/model/classify-params", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          params: unmapped.map((p) => ({
            id: p.id,
            min: p.min,
            max: p.max,
            def: p.def,
          })),
          currentRoles: roleIds,
        }),
      });
      if (!res.ok)
        throw new Error(__t("sys.serverRejected", { code: res.status }));
      const data = await res.json();
      const items = data.classifications || [];
      if (!items.length) return { count: 0 };

      let changed = false;

      // The LLM may only add SEMANTIC meaning (role / group / label / accessory
      // flag). The numeric truth of a parameter — min, max, def — comes from
      // Cubism Core and is never touched here, even if the response contains
      // those fields. We copy field-by-field instead of merging objects so a
      // rogue payload physically cannot reach the range values.
      for (const item of items) {
        if (!item || !item.id) continue;
        const pObj = sheet.params.find((p) => p.id === item.id);

        if (!pObj) continue;
        if (item.role && !sheet.roleIds[item.role]) {
          sheet.roleIds[item.role] = item.id;
          changed = true;
        }

        if (item.group) {
          sheet.paramGroups.ai[item.id] = String(item.group)
            .trim()
            .slice(0, 40);
          changed = true;
        }
        if (item.label) {
          // Label analyzer hanya melengkapi param TANPA nama rigger (cdi3):
          // label === id berarti tidak ada cdi3. Nama asli rigger tidak boleh
          // ditimpa terjemahan LLM.
          if (pObj.label === pObj.id) {
            pObj.label = item.label;
            changed = true;
          }
        }
        if (item.isAccessory && !sheet.accessories.includes(item.id)) {
          sheet.accessories.push(item.id);
          changed = true;
        }
      }

      if (changed) {
        console.log(
          "[inspect] AI classified",
          items.length,
          "parameters successfully!",
        );
        hydrateCaps(sheet);
        localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
        fetch(API + "/api/sheet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelName: sheet.modelName, sheet }),
        }).catch(() => {});
      }
      return { count: items.length, changed };
    } catch (e) {
      console.warn(
        "[inspect] AI param classification skipped/failed:",
        e.message,
      );

      throw e;
    }
  }

  async function analyzeSheetPresets(sheet) {
    if (!sheet) {
      sheet = state.lastSheet || loadCharacterSheet();
      if (!sheet) throw new Error(__t("sheet.emptyPlain"));
    }
    if (!sheet.presets || typeof sheet.presets !== "object")
      sheet.presets = { user: [], ai: [] };
    if (!Array.isArray(sheet.presets.user)) sheet.presets.user = [];
    if (!Array.isArray(sheet.presets.ai)) sheet.presets.ai = [];

    const allParams = (sheet.params || [])
      .filter(
        (p) => p && p.id && Number.isFinite(p.min) && Number.isFinite(p.max),
      )
      .map(p => ({ id: p.id, min: p.min, max: p.max, def: p.def, label: p.label || '',
        group: resolveParamGroup(sheet, p.id, p.group) }));
    const params = allParams;
    if (!params.length) return { count: 0 };

    const parts = (sheet.parts || [])
      .map((p) => (p && p.id) || p)
      .filter(Boolean);

    const existingNames = sheet.presets.user.map((p) => p.name);

    const notes = {};
    for (const p of sheet.params || []) {
      if (p && p.id && typeof p.userNote === "string" && p.userNote.trim()) {
        notes[p.id] = p.userNote.trim().slice(0, 300);
      }
    }

    const res = await fetch(API + "/api/model/analyze-sheet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params, parts, existingNames, notes }),
    });
    if (!res.ok)
      throw new Error(__t("sys.serverRejected", { code: res.status }));
    const data = await res.json();
    if (data.warning) console.warn("[analyze-sheet]", data.warning);

    const incoming = normalizePresetList(
      (data.presets || []).filter((p) => p && p.category !== "gerak"),
      "ai",
    );
    if (!incoming.length) {
      // Sama sekali tidak ada saran + server memberi warning (mis. provider
      // LLM HTTP 402/429, balasan tak terparse, semua usulan dibuang
      // penyaring) → lempar supaya status menampilkan PENYEBABNYA, bukan
      // "tidak ada saran preset baru" yang menyesatkan.
      if (data.warning) throw new Error(data.warning);
      return { count: 0 };
    }
    // Beberapa usulan mungkin dibuang penyaring (nama bentrok preset milikmu,
    // id parameter tak ada) — sampaikan angkanya, jangan senyap.
    const st = data.stats || null;
    const note =
      st && st.droppedDup + st.droppedInvalid > 0
        ? st.droppedDup +
          st.droppedInvalid +
          " usulan AI dibuang (" +
          st.droppedDup +
          " nama sudah ada" +
          (Array.isArray(st.dupNames) && st.dupNames.length
            ? ": " + st.dupNames.join(", ")
            : "") +
          ", " +
          st.droppedInvalid +
          " id tak valid)"
        : "";

    sheet.presets.ai = incoming;
    projectEmotionPresets(sheet);
    localStorage.setItem(characterSheetKey(), JSON.stringify(sheet));
    try {
      await fetch(API + "/api/sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelName: sheet.modelName, sheet }),
      });
    } catch (e) {
      console.warn(
        "[analyze-sheet] file write failed, kept locally:",
        e.message,
      );
    }
    try {
      window.__agent &&
        typeof window.__agent.invalidateCapabilityProfile === "function" &&
        window.__agent.invalidateCapabilityProfile();
    } catch (e) {}
    return { count: incoming.length, note };
  }

  function loadCharacterSheet() {
    try {
      const raw = localStorage.getItem(characterSheetKey());
      return raw ? migrateSheet(JSON.parse(raw)) : null;
    } catch (e) {
      return null;
    }
  }

  function sheetKeyPrefixForModelName(name) {
    const sanitized = String(name || "").replace(
      // Identik dengan sanitizeKey server + currentModelKey: huruf/angka
      // semua aksara dipertahankan (kanji/kana/romawi).
      /[^\p{L}\p{N}_]/gu,
      "_",
    );
    return "live2d_sheet_model_" + sanitized + "_";
  }

  function deleteCharacterSheet(modelName) {
    try {
      const prefix = sheetKeyPrefixForModelName(modelName);
      const doomed = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) doomed.push(k);
      }
      for (const k of doomed) localStorage.removeItem(k);
      if (doomed.length)
        console.log(
          "[sheet] removed",
          doomed.length,
          "sheet(s) for deleted model",
          modelName,
        );
    } catch (e) {}
  }

  const PARAM_META = {
    "Sudut (Angle)": {
      ParamAngleX: { min: -30, max: 30, def: 0 },
      ParamAngleY: { min: -30, max: 30, def: 0 },
      ParamAngleZ: { min: -30, max: 30, def: 0 },
    },
    "Mata (Eye)": {
      ParamEyeLOpen: { min: 0, max: 1, def: 1 },
      ParamEyeROpen: { min: 0, max: 1, def: 1 },
      ParamEyeLSmile: { min: -1, max: 1, def: 0 },
      ParamEyeRSmile: { min: -1, max: 1, def: 0 },
      ParamEyeBallX: { min: -1, max: 1, def: 0 },
      ParamEyeBallY: { min: -1, max: 1, def: 0 },
      ParamEyeForm: { min: -1, max: 1, def: 0 },
    },
    "Alis (Eyebrow)": {
      ParamBrowLX: { min: -1, max: 1, def: 0 },
      ParamBrowRX: { min: -1, max: 1, def: 0 },
      ParamBrowLY: { min: -1, max: 1, def: 0 },
      ParamBrowRY: { min: -1, max: 1, def: 0 },
      ParamBrowLAngle: { min: -1, max: 1, def: 0 },
      ParamBrowRAngle: { min: -1, max: 1, def: 0 },
      ParamBrowLForm: { min: -1, max: 1, def: 0 },
      ParamBrowRForm: { min: -1, max: 1, def: 0 },
    },
    "Mulut (Mouth)": {
      ParamMouthForm: { min: -1, max: 1, def: 0 },
      ParamMouthOpenY: { min: 0, max: 1, def: 0 },
      ParamMouthOpenX: { min: -1, max: 1, def: 0 },
    },
    "Badan (Body)": {
      ParamBodyAngleX: { min: -20, max: 20, def: 0 },
      ParamBodyAngleY: { min: -20, max: 20, def: 0 },
      ParamBodyAngleZ: { min: -20, max: 20, def: 0 },
      ParamBreath: { min: 0, max: 1, def: 0 },
    },
  };

  function findParamMeta(pid) {
    for (const g in PARAM_META) {
      if (PARAM_META[g][pid]) return PARAM_META[g][pid];
    }
    return null;
  }

  async function fetchSheetFile() {
    try {
      const model = state.model;
      const key = characterSheetKey().replace("live2d_sheet_", "");
      const res = await fetch(
        API + "/api/sheet?name=" + encodeURIComponent(key),
      );
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (model !== state.model) return null;

      // Sheet disk = cache scan. Server menandai _stale bila scannerVersion
      // tidak cocok (logika role-mapping berubah) — jangan dipakai diam-diam:
      // tampilkan peringatan + simpan flag untuk diagnostics.
      if (data && data._stale) {
        state.sheetStale = data._stale;
        console.warn(
          "[sheet] CACHE SCAN BASI — sheet di disk dibuat scanner versi lama",
          "(punya:", data._stale.have ?? "(kosong)",
          "perlu:", data._stale.want + ")",
          ". Hasil resolusi role bisa sudah salah — jalankan re-scan model.",
        );
      } else if (state.sheetStale) {
        state.sheetStale = null;
      }

      const migrated = data && data.params ? migrateSheet(data) : null;

      if (migrated) state.lastFileSheet = migrated;
      return migrated;
    } catch (e) {
      return null;
    }
  }

  function hydrateCaps(sheet) {
    if (!sheet) return;
    const set = new Set((sheet.params || []).map((p) => p.id));
    state.caps.params = set;

    if (sheet.roleIds && typeof sheet.roleIds === "object")
      state.caps.ids = { ...sheet.roleIds, ...state.model?.physicsRoles };
    const c = sheet.controls || {};
    state.caps.hasHead = !!c.head;
    state.caps.hasEyes = !!c.eyes;
    state.caps.hasMouth = !!c.mouth;
    state.caps.hasBody = !!c.body;
    state.caps.hasBrow = !!c.eyebrows;
    state.caps.hasHair = !!c.hair;
    state.caps.motionGroups = Array.isArray(sheet.motionGroups)
      ? sheet.motionGroups
      : [];
    console.log("[caps] hydrated:", {
      count: set.size,
      head: state.caps.hasHead,
      eyes: state.caps.hasEyes,
      mouth: state.caps.hasMouth,
      body: state.caps.hasBody,
      brow: state.caps.hasBrow,
      gestures: state.caps.motionGroups.length,
    });
  }

  function capabilityPropertyNames(sheet) {
    const out = [];
    for (const p of (sheet.presets.user || [])) {
      if (
        p &&
        p.category === "properti" &&
        typeof p.name === "string" &&
        p.name.trim()
      ) {
        out.push(p.name.trim());
      }
    }
    return out;
  }

  async function getCapabilityProfile() {
    const model = state.model;
    if (!model) return null;

    let sheet = await fetchSheetFile();
    if (model !== state.model) return null;

    if (!sheet) sheet = loadCharacterSheet();

    if (!sheet) sheet = inspectModel();

    if (!sheet) return null;

    hydrateCaps(sheet);
    state.lastSheet = sheet;
    // Override role user (probeApprovals) di atas cache scan roleIds —
    // setelah state.lastSheet terisi supaya sumbernya sheet model INI.
    try { applyRoleOverrides(); } catch (e) {}

    projectEmotionPresets(sheet);

    // Only USER presets are promoted to capabilities. An .ai suggestion echoed
    // back into the LLM's own prompt would read as a capability the user had
    // already approved, blurring exactly the user/AI boundary this precedence
    // rule exists to keep sharp. AI entries stay UI suggestions until saved.
    const userPresets = (sheet.presets && sheet.presets.user) || [];
    const presetNames = (cat) =>
      userPresets.filter((p) => p.category === cat).map((p) => p.name);

    return {
      modelParams: sheet.params.map((p) => p.id),

      // Gunakan hasil hidrasi: sheet lama masih bisa menunjuk output physics.
      roleIds: { ...state.caps.ids },

      paramGroups: sheet.params.reduce((acc, p) => {
        if (p && p.id) acc[p.id] = resolveParamGroup(sheet, p.id, p.group);
        return acc;
      }, {}),
      paramDetails: sheet.params,
      // Kosakata [EMOTION:] untuk prompt LLM: emosi MILIK model dulu
      // (exp3/klip/preset user), lalu nama template sintetis sebagai
      // cadangan kosakata. Runtime-nya tetap prioritaskan yang asli —
      // nama yang sama tidak pernah menimpa ekspresi bawaan model.
      emotions: Array.from(
        new Set(
          Object.keys(sheet.supportedEmotions).concat(
            Object.keys(EMOTION_ROLE_TEMPLATES),
          ),
        ),
      ),
      nativeExpressions: sheet.nativeExpressions,

      accessories: sheet.accessories.concat(presetNames('aksesoris')),

      properties: capabilityPropertyNames(sheet),

      userNote: typeof sheet.userNote === "string" ? sheet.userNote : "",

      gestures: (() => {
        // Tabel gesture bawaan dihapus — gerakan = klip native per-file
        // (termasuk hasil adopsi .motion3.json yatim) + motion user + preset
        // 'gerak'. Id yang BENAR-BENAR ada di registry, bukan tebakan.
        const list = (haveMotionSystem
          ? motionRegistry
              .list()
              .filter(
                (a) =>
                  (a.fromPack || a.source === "native" || a.source === "user") &&
                  a.aiEnabled !== false,
              )
              .map((a) => a.id)
          : Array.isArray(sheet.motionGroups)
            ? sheet.motionGroups
                .filter((g) => typeof g === "string" && g)
                .map((g) => "motion_" + g)
            : []
        ).concat(presetNames('gerak'));
        return list;
      })(),

      motionCatalog: haveMotionSystem
        ? motionRegistry
            .list()
            .filter(
              (a) =>
                (a.fromPack || a.source === "user") &&
                a.aiEnabled !== false &&
                (a.description || a.tags.length),
            )
            // Lebih dulu deskripsikan klip percakapan dalam katalog Director.
            // Klip reaktif juga tetap tersedia lewat daftar ID gesture.
            .sort((a, b) => Number(!!a.reaction) - Number(!!b.reaction))
            .map((a) => MotionDSL.summaryForLLM(a))
        : [],
      hasHeadControl: sheet.controls.head,
      hasEyeControl: sheet.controls.eyes,
      hasMouthControl: sheet.controls.mouth,
      hasBodyControl: sheet.controls.body,
      hasBrowControl: sheet.controls.eyebrows,
      sheet: sheet,
    };
  }

  async function loadMotionTaxonomy() {
    const model = state.model;
    state.motionTaxonomy = null;

    const folder = characterFolderName();
    if (!folder) return null;
    try {
      const r = await fetch(
        API + "/api/model/motion-taxonomy?name=" + encodeURIComponent(folder),
      );
      if (!r.ok) throw new Error("HTTP " + r.status);
      const data = await r.json();
      if (model !== state.model) return null;
      if (!data || !data.byVerb) throw new Error("malformed taxonomy");

      if (!data.clipCount) {
        console.log(
          "[taxonomy] server found 0 clips for",
          folder,
          "— trying sheet names",
        );
        return buildTaxonomyFromNames();
      }

      const clipMeta = {};
      for (const c of data.clips || []) clipMeta[c.name] = c;
      state.motionTaxonomy = {
        byVerb: data.byVerb,
        clipMeta,
        stats: data.stats || {},
      };
      console.log(
        "[taxonomy]",
        data.clipCount,
        "clips ->",
        Object.entries(data.byVerb)
          .map(([v, l]) => `${v}:${l.length}`)
          .join(" "),
      );
      return state.motionTaxonomy;
    } catch (e) {
      if (model !== state.model) return null;
      console.warn(
        "[taxonomy] unavailable, falling back to name-only classification:",
        e.message,
      );

      return buildTaxonomyFromNames();
    }
  }

  function buildTaxonomyFromNames() {
    if (typeof MotionTaxonomy === "undefined") return null;
    const clips = collectNativeClips();
    if (!clips.length) return null;
    const built = MotionTaxonomy.buildTaxonomy(
      clips.map((c) => ({ name: c.name, motion3: null })),
    );
    const byClipName = new Map(clips.map((c) => [c.name, c]));
    const clipMeta = {};
    for (const c of built.clips) {
      const src = byClipName.get(c.name);
      clipMeta[c.name] = {
        name: c.name,
        verb: c.verb,
        group: src ? src.group : c.name,
        index: src ? src.index : -1,
      };
    }
    state.motionTaxonomy = {
      byVerb: built.byVerb,
      clipMeta,
      stats: built.stats,
      nameOnly: true,
    };
    console.log(
      "[taxonomy] name-only fallback:",
      Object.entries(built.byVerb)
        .map(([v, l]) => `${v}:${l.length}`)
        .join(" "),
    );
    return state.motionTaxonomy;
  }

  function clipIsPlaying() {
    return state.clipUntil > performance.now();
  }

  /**
   * Play a motion clip appropriate to `emotion`. Returns the clip name, or null
   * when the model has nothing emotionally compatible (caller should then use a
   * synthetic gesture rather than playing something contradictory).
   */
  function playEmotionClip(emotion) {
    const T = state.motionTaxonomy;
    if (!T || !state.model || typeof MotionTaxonomy === "undefined")
      return null;
    if (clipIsPlaying()) return null;

    const pick = MotionTaxonomy.pickClipForEmotion(
      T.byVerb,
      emotion || state.activeEmotion || "normal",
    );
    if (!pick) return null;

    const meta = T.clipMeta[pick.name] || {};
    try {
      if (meta.group && typeof meta.index === "number" && meta.index >= 0) {
        state.model.motion(meta.group, meta.index, 1);
      } else {
        state.model.motion(meta.group || pick.name, -1, 1);
      }
    } catch (e) {
      console.warn("[clip] play failed", pick.name, e.message);
      return null;
    }

    const dur =
      (meta.duration && meta.duration > 0 ? meta.duration * 1000 : 2200) + 250;
    state.clipStartedAt = performance.now();
    state.clipUntil = state.clipStartedAt + dur;
    state.clipName = pick.name;
    console.log(
      `[clip] ${pick.name} (verb=${pick.verb}, emotion=${emotion}) for ${Math.round(dur)}ms`,
    );
    return pick.name;
  }

  // ── Gaze berbasis intent ────────────────────────────────────────────────
  // Default menghadap user; alih pandang hanya sebagai ekspresi yang
  // disengaja (mikir, malu, penasaran) dan SELALU pulang. Semua pose
  // ABSOLUT di sekitar (0,0) — bukan delta yang menumpuk. Konvensi: X
  // positif sama sisi kepala & mata, Y positif = ke atas.
  const GAZE_INTENTS = {
    "face-user": {
      hold: [1800, 3200],
      pose: (R) => ({
        ax: R(-2, 2),
        ay: R(-2, 2),
        ex: R(-0.06, 0.06),
        ey: R(-0.05, 0.05),
      }),
    },
    glance: {
      hold: [500, 1100],
      pose: (R) => {
        const s = R() < 0.5 ? -1 : 1;
        return { ax: s * R(4, 9), ay: R(-3, 3), ex: s * R(0.3, 0.55), ey: R(-0.1, 0.1) };
      },
    },
    // Sedang berpikir: mata melayang ke atas-samping, kepala ikut sedikit.
    think: {
      hold: [1600, 3000],
      pose: (R) => {
        const s = R() < 0.5 ? -1 : 1;
        return { ax: s * R(4, 9), ay: R(2, 5), ex: s * R(0.35, 0.55), ey: R(0.15, 0.3) };
      },
    },
    // Alih pandang ke bawah-samping: malu, sedih, ragu.
    "lookaway-down": {
      hold: [1200, 2400],
      pose: (R) => {
        const s = R() < 0.5 ? -1 : 1;
        return { ax: s * R(8, 15), ay: R(-6, -2), ex: s * R(0.4, 0.7), ey: R(-0.4, -0.15) };
      },
    },
    // Melirik ke atas: kaget, senang, ide muncul.
    up: {
      hold: [600, 1200],
      pose: (R) => ({ ax: R(-4, 4), ay: R(4, 9), ex: R(-0.1, 0.1), ey: R(0.2, 0.4) }),
    },
  };

  function playGazePose(p) {
    const P = state.aiPose;
    P.ax = clamp(p.ax, -30, 30);
    P.ay = clamp(p.ay, -22, 22);
    P.ex = clamp(p.ex, -1, 1);
    P.ey = clamp(p.ey, -1, 1);
    state.impulse = Math.min(0.6, state.impulse + 0.1);
  }

  // Bobot intent mengikuti emosi aktif — konteks yang menentukan.
  function pickGazeIntent() {
    const emo = state.activeEmotion || "normal";
    const r = Math.random();
    if (emo === "malu" || emo === "sedih") {
      if (r < 0.38) return "face-user";
      return r < 0.66 ? "lookaway-down" : "glance";
    }
    if (emo === "kaget") {
      if (r < 0.7) return "face-user";
      return r < 0.85 ? "up" : "glance";
    }
    if (emo === "senang") {
      if (r < 0.62) return "face-user";
      return r < 0.8 ? "glance" : "up";
    }
    if (r < 0.68) return "face-user";
    return r < 0.88 ? "glance" : "think";
  }

  function setGazeIntent(kind, opts) {
    const def = GAZE_INTENTS[kind];
    if (!def || !state.model) return false;
    const R = (a, b) => a + Math.random() * (b - a);
    const hold = opts?.hold ?? R(def.hold[0], def.hold[1]);
    const p = def.pose(R);
    state.gazeIntent = { kind, startedAt: Date.now(), until: Date.now() + hold };

    if (state.aiLock) {
      playGazePose(p);
      return true;
    }
    // Belum bicara (fase mikir/idle): tulis look targets — cabang idle yang
    // mengejar. Pulang menghadap user sendiri setelah hold, kecuali mouse
    // user bergerak lebih dulu (user pegang kendali pandangan).
    state.look.tax = clamp(p.ax, -30, 30);
    state.look.tay = clamp(p.ay, -22, 22);
    state.look.tex = clamp(p.ex, -1, 1);
    state.look.tey = clamp(p.ey, -1, 1);
    state.look.tbx = clamp(p.ax, -30, 30) * 0.25;
    state.look.tby = clamp(p.ay, -22, 22) * 0.25;
    if (state.gazeReturnTimer) clearTimeout(state.gazeReturnTimer);
    const startedAt = state.gazeIntent.startedAt;
    state.gazeReturnTimer = setTimeout(() => {
      state.gazeReturnTimer = null;
      if (state.lookUserAt > startedAt) return;
      state.look.tax = state.look.tay = 0;
      state.look.tex = state.look.tey = 0;
      state.look.tbx = state.look.tby = 0;
      state.gazeIntent = {
        kind: "face-user",
        startedAt: Date.now(),
        until: Date.now() + 1500,
      };
    }, hold);
    return true;
  }

  // Scheduler saat AI bicara: tiap beberapa detik pilih intent sesuai konteks
  // (emosi) dan terapkan sebagai pose absolut. Directive AI ([HEAD:]/[EYES:])
  // lewat setAIPose() tetap menang — scheduler mundur selama directive segar.
  // Ownership: saat layer MotionRuntime aktif, pose dimiliki motion runtime
  // (applyPoseDelta unwind-then-apply tiap frame) — scheduler TIDAK menimpa
  // state.aiPose di sini, melainkan menunggu (paritas guard clipIsPlaying).
  // Saat talking tanpa motion aktif, gaze dibiaskan ke user dengan amplitudo
  // kecil (tidak ada glance/think besar yang merebut parameter speech).
  function startGestureScheduler() {
    stopGestureScheduler();
    const tick = () => {
      if (!state.aiLock || !state.model) {
        stopGestureScheduler();
        return;
      }

      if (clipIsPlaying()) {
        const wait = Math.max(120, state.clipUntil - performance.now() + 80);
        state.gesture.timer = setTimeout(tick, wait);
        return;
      }

      // Layer DSL aktif → pose milik motion runtime; scheduler mundur.
      try {
        if (
          typeof haveMotionSystem !== "undefined" &&
          haveMotionSystem &&
          typeof motionRuntime !== "undefined" &&
          motionRuntime &&
          typeof motionRuntime.isPlaying === "function" &&
          motionRuntime.isPlaying()
        ) {
          state.gesture.timer = setTimeout(tick, 300);
          return;
        }
      } catch (e) {}

      const now = Date.now();
      if (now - (state.aiPoseDirectiveAt || 0) < 3500) {
        state.gazeIntent = {
          kind: "ai-directive",
          startedAt: now,
          until: now + 3500,
        };
        state.gesture.timer = setTimeout(tick, 900);
        return;
      }

      const R = (a, b) => a + Math.random() * (b - a);
      // Saat benar-benar bicara (audio jalan): bias kuat ke user, gerakan
      // kecil. Glance/think besar hanya untuk fase non-talking (mikir/idle).
      if (state.talking) {
        const r = Math.random();
        const defFace = GAZE_INTENTS["face-user"];
        const holdFace = R(defFace.hold[0], defFace.hold[1]);
        if (r < 0.85) {
          state.gazeIntent = {
            kind: "face-user",
            startedAt: now,
            until: now + holdFace,
          };
          playGazePose(defFace.pose(R));
        } else {
          // Lirik kecil yang kalem: ±2-4° kepala, ±0.1-0.22 mata.
          const s = R() < 0.5 ? -1 : 1;
          const soft = {
            ax: s * R(2, 4),
            ay: R(-1.5, 1.5),
            ex: s * R(0.1, 0.22),
            ey: R(-0.05, 0.05),
          };
          state.gazeIntent = {
            kind: "glance-soft",
            startedAt: now,
            until: now + Math.min(holdFace, 1400),
          };
          playGazePose(soft);
        }
      } else {
        const kind = pickGazeIntent();
        const def = GAZE_INTENTS[kind];
        const hold = R(def.hold[0], def.hold[1]);
        state.gazeIntent = { kind, startedAt: now, until: now + hold };
        playGazePose(def.pose(R));
      }

      // Kedip sesekali tetap dipertahankan supaya bicara terasa hidup.
      if (Math.random() < 0.3) {
        try {
          pokeRoleNorm("eyeLOpen", 0);
          pokeRoleNorm("eyeROpen", 0);
          setTimeout(() => {
            pokeRoleNorm("eyeLOpen", 1);
            pokeRoleNorm("eyeROpen", 1);
          }, 130);
        } catch (e) {}
      }

      const next = 2400 + Math.random() * 2200;
      state.gesture.timer = setTimeout(tick, next);
    };
    state.gesture.timer = setTimeout(tick, 900);
    state.gesture.seed = Math.random() * 1000;
  }
  function stopGestureScheduler() {
    if (state.gesture && state.gesture.timer) {
      clearTimeout(state.gesture.timer);
      state.gesture.timer = null;
    }
  }

  // ── Toggle panel Review/Terminal/Browser dari header + auto-hide panggung ──
  // Tombol ini independen dari bundle.js: dia cuma baca/tulis class "collapsed"
  // di #agent-tech (sumber kebenaran yang sama dipakai tombol ‹/› internal
  // bundle.js) via MutationObserver, jadi tetap sinkron dari kedua arah tanpa
  // perlu tahu detail internal bundle.js/mode-runtime.js.
  (function wireTechToggleHeader() {
    const btn = document.getElementById("btn-tech-toggle");
    const techEl = document.getElementById("agent-tech");
    const modeAssistantEl = document.getElementById("mode-assistant");
    const appEl = document.querySelector(".app");
    if (!btn || !techEl || !modeAssistantEl || !appEl) return;

    const LS_KEY = "live2d.agentTech.collapsed";

    function isAssistantModeActive() {
      return !modeAssistantEl.classList.contains("hidden");
    }
    function isTechCollapsed() {
      return techEl.classList.contains("collapsed");
    }

    function syncButtonVisibility() {
      btn.classList.toggle("hidden", !isAssistantModeActive());
    }
    function syncStageForTech() {
      const open = isAssistantModeActive() && !isTechCollapsed();
      appEl.classList.toggle("agent-tech-open", open);
      btn.classList.toggle("active", open);
      btn.setAttribute("aria-pressed", open ? "true" : "false");
      const label = open
        ? (__t("as.tech.headerCloseTip") || "Tutup panel Review/Terminal/Browser")
        : (__t("as.tech.headerOpenTip") || "Buka panel Review/Terminal/Browser");
      btn.setAttribute("aria-label", label);
      btn.title = label;
    }

    btn.addEventListener("click", () => {
      const next = !isTechCollapsed();
      techEl.classList.toggle("collapsed", next);
      try {
        localStorage.setItem(LS_KEY, next ? "1" : "0");
      } catch (e) {}
      // Sinkronkan glyph tombol ‹/› bawaan bundle.js di dalam panel (kalau
      // sudah dirender) supaya tidak menunjuk arah yang salah.
      const innerBtn = techEl.querySelector(".as-tech-collapse");
      if (innerBtn) {
        innerBtn.textContent = next ? "‹" : "›";
        const innerLabel = __t(next ? "as.tech.expand" : "as.tech.collapse");
        innerBtn.title = innerLabel;
        innerBtn.setAttribute("aria-label", innerLabel);
        innerBtn.setAttribute("aria-expanded", next ? "false" : "true");
      }
      syncStageForTech();
    });

    new MutationObserver(syncStageForTech).observe(techEl, {
      attributes: true,
      attributeFilter: ["class"],
    });
    new MutationObserver(() => {
      syncButtonVisibility();
      syncStageForTech();
    }).observe(modeAssistantEl, { attributes: true, attributeFilter: ["class"] });

    syncButtonVisibility();
    syncStageForTech();
  })();

  // ── Hemat daya panggung ────────────────────────────────────────────────
  // Diukur 2026-12-21 (i5-1135G7 + Iris Xe, 1080p): idle = ~1,2 core + 21-27%
  // GPU @60fps. Minimize TIDAK menghentikan rAF (visibilityState tetap
  // "visible" di WebView2) → tetap ~1 core di balik taskbar. Kontroler ini:
  //  - jeda total render saat jendela di-minimize atau halaman tersembunyi
  //  - aktif: maks 60 fps (hemat di layar >60Hz), idle >30 dtk: 30 fps
  //  - dipanggil tiap 500ms + visibilitychange/onResized; aman sebelum view
  //    siap (setPaused/setMaxFps menyimpan keinginan di Live2DView).
  (function initStagePower() {
    const ACTIVE_FPS = 60;
    const IDLE_FPS = 30;
    const IDLE_AFTER_MS = 30000;
    let paused = false;
    let appliedFps = -1;
    let minimized = false;
    let probing = false;
    let lastBusyAt = performance.now();
    const tauriWin = (() => {
      try {
        const t = window.__TAURI__;
        return t && t.window && typeof t.window.getCurrentWindow === "function"
          ? t.window.getCurrentWindow()
          : null;
      } catch (e) {
        return null;
      }
    })();
    const view = () => window.__live2dView || null;
    function isBusy() {
      if (state.talking || state.aiLock || state.isDragging) return true;
      if (state.impulse > 0.001 || state.energyBoost > 0.001) return true;
      if (haveMotionSystem && motionRuntime && motionRuntime.isPlaying()) return true;
      return false;
    }
    function update() {
      const v = view();
      if (!v) return;
      const wantPause = minimized || document.hidden === true;
      if (wantPause !== paused) {
        paused = wantPause;
        try { v.setPaused?.(paused); } catch (e) {}
      }
      const now = performance.now();
      const busy = isBusy();
      if (busy) lastBusyAt = now;
      const fps = busy || now - lastBusyAt < IDLE_AFTER_MS ? ACTIVE_FPS : IDLE_FPS;
      if (fps !== appliedFps) {
        appliedFps = fps;
        try { v.setMaxFps?.(fps); } catch (e) {}
      }
    }
    function probeMinimized() {
      if (!tauriWin || probing || typeof tauriWin.isMinimized !== "function") return;
      probing = true;
      try {
        Promise.resolve(tauriWin.isMinimized())
          .then((m) => { minimized = !!m; })
          .catch(() => {})
          .then(() => { probing = false; update(); });
      } catch (e) {
        probing = false;
      }
    }
    document.addEventListener("visibilitychange", update);
    if (tauriWin && typeof tauriWin.onResized === "function") {
      try { tauriWin.onResized(() => probeMinimized()); } catch (e) {}
    }
    setInterval(() => { probeMinimized(); update(); }, 500);
    probeMinimized();
    update();
  })();
})();
