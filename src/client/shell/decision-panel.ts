import { t } from "../i18n/index";
import { transport } from "../transport";
import { decisionCommand } from "../transport/daily";

type Status = {mode:string; id:string|null; cloud:boolean; vision:boolean; layaOff:boolean; connections:{id:string;name:string}[]};
export function mountDecisions() {
  const panel = document.querySelector<HTMLDetailsElement>("#decision-panel");
  if (!panel || !transport.isEmbedded()) return;
  panel.hidden = false;
  const get = <T extends HTMLElement = HTMLElement>(id:string) => panel.querySelector<T>("#decision-" + id)!;
  const mode = get<HTMLSelectElement>("mode"), conn = get<HTMLSelectElement>("id");
  const file = get<HTMLInputElement>("file"), question = get<HTMLInputElement>("question");
  const save = get<HTMLButtonElement>("save"), send = get<HTMLButtonElement>("send");
  const preview = get<HTMLImageElement>("preview"), status = get("status"), result = get("result");
  let current:Status|undefined, revision = 0, imageId = 0;
  const needsCloud = () => mode.value === "jev" || mode.value === "fallback";
  function clearImage() {
    imageId++;
    preview.removeAttribute("src");
    preview.hidden = send.disabled = true;
    file.value = question.value = result.textContent = "";
  }
  function sync() {
    clearImage();
    get("impact").textContent = t("impact.decision." + mode.value);
    const unavailable = needsCloud() && (!current?.cloud || !conn.value);
    save.disabled = unavailable || !current;
    get("cloud").hidden = !needsCloud();
    get("vision").hidden = !(current?.vision && current.id === conn.value && mode.value === "jev");
    status.textContent = unavailable ? t("decision.missing") : current?.layaOff ? t("decision.layaOff") : "";
  }
  function paint(data:Status) {
    current = data;
    for (const option of Array.from(mode.options)) {
      if (option.value === "laya" || option.value === "fallback") option.disabled = data.layaOff;
    }
    mode.value = data.mode;
    conn.replaceChildren(...data.connections.map(c => new Option(c.name || c.id,c.id)));
    if (data.id) conn.value = data.id;
    sync();
  }
  async function refresh() {
    const n = ++revision;
    save.disabled = true;
    try {
      const data = await decisionCommand<Status>("status");
      if (n === revision) paint(data);
    } catch { status.textContent = t("decision.error"); }
  }
  panel.ontoggle = () => { if (panel.open) void refresh(); else clearImage(); };
  window.addEventListener("daily:settings", () => { if (panel.open) void refresh(); });
  window.addEventListener("connections:changed", () => { if (panel.open) void refresh(); });
  window.addEventListener("decision:used", event => {
    if (panel.open) status.textContent = t("decision.used",{model:(event as CustomEvent).detail.model});
  });
  mode.onchange = conn.onchange = sync;
  save.onclick = async () => {
    const consent = needsCloud();
    if (consent && !window.confirm(t("decision.cloud"))) return;
    const n = ++revision;
    save.disabled = mode.disabled = conn.disabled = true;
    try {
      const data = await decisionCommand<Status>("save",{mode:mode.value,id:conn.value,consent});
      if (revision === n) {
        paint(data);
        status.textContent = t("decision.saved");
        if (data.mode === "laya" || data.mode === "fallback") {
          status.textContent = t("decision.loading");
          void decisionCommand<{ready:boolean}>("warm").then(reply => {
            if (revision === n && mode.value === data.mode)
              status.textContent = t(reply.ready ? "decision.ready" : "decision.unavailable");
          }).catch(() => {
            if (revision === n && mode.value === data.mode) status.textContent = t("decision.unavailable");
          });
        }
      }
    } catch { status.textContent = t("decision.error"); }
    finally { mode.disabled = conn.disabled = false; if (revision === n) save.disabled = false; }
  };
  file.onchange = async () => {
    const input = file.files?.[0];
    const n = ++imageId;
    preview.hidden = send.disabled = true;
    preview.removeAttribute("src");
    result.textContent = "";
    if (!input) return;
    try {
      if (input.size > 12*1024*1024 || !/^image\/(png|jpeg|webp)$/.test(input.type)) throw Error();
      const bitmap = await createImageBitmap(input);
      try {
        if (n !== imageId) return;
        const canvas = document.createElement("canvas");
        const scale = Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
        canvas.width = Math.max(1,Math.round(bitmap.width*scale));
        canvas.height = Math.max(1,Math.round(bitmap.height*scale));
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "white";
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        preview.src = canvas.toDataURL("image/jpeg",0.85);
        preview.hidden = send.disabled = false;
      } finally { bitmap.close(); }
    } catch { if (n === imageId) result.textContent = t("decision.error"); }
  };
  send.onclick = async () => {
    const prompt = question.value.trim();
    if (!prompt) { question.focus(); return; }
    if (!current?.vision || preview.hidden || !window.confirm(t("decision.confirm"))) return;
    const n = imageId;
    send.disabled = question.disabled = true;
    result.textContent = "…";
    try {
      const reply = await decisionCommand<{probability:number}>("image",{
        jpeg:preview.src.split(",")[1],question:prompt,id:current.id,consent:true,
      });
      if (n === imageId) result.textContent = t("decision.answer",{pct:Math.round(reply.probability*100)});
    } catch { if (n === imageId) result.textContent = t("decision.error"); }
    finally { question.disabled = false; if (n === imageId) send.disabled = false; }
  };
}
