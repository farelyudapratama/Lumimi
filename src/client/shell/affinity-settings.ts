import { affinityLevel, currentAffinity, saveAffinity, bondNow } from "../agent/affinity";
import { t } from "../i18n";
import { transport } from "../transport";
import { viewerVisits } from "../transport/daily";

function mountViewers() {
  const panel=document.getElementById("vt-visits");
  if (!panel || !transport.isEmbedded()) return;
  panel.hidden=false;
  const box=panel.querySelector<HTMLInputElement>("#vt-remember")!;
  const clear=panel.querySelector<HTMLButtonElement>("#vt-forget")!;
  const status=panel.querySelector<HTMLElement>("#vt-visit-status")!;
  let pending=Promise.resolve();
  function change(forget=false) {
    const character=box.checked && !forget ? currentAffinity().key : "";
    box.disabled=clear.disabled=true;
    pending=pending.then(async()=>{
      try {
        box.checked=await viewerVisits(character,forget);
        status.textContent=forget ? t("vt.forgot") : box.checked ? t("vt.recording") : "";
      } catch {box.checked=false;status.textContent=t("vt.visitError");}
      box.disabled=!currentAffinity().key;
      clear.disabled=false;
    });
  }
  box.onchange=()=>change();
  clear.onclick=()=>{if(window.confirm(t("vt.confirmForget")))change(true);};
  function reset(){box.checked=false;change();}
  window.addEventListener("character:ready",reset);
  reset();
}

export function mountAffinity() {
  mountViewers();
  const panel = document.getElementById("affinity-panel");
  if (!panel) return;
  const input = (id: string) => panel.querySelector<HTMLInputElement>(`#affinity-${id}`)!;
  const enabled = input("enabled"), automatic = input("auto"), bold = input("bold");
  const score = input("score");
  const milestones=input("milestones");
  const controls = panel.querySelector<HTMLElement>("#affinity-controls")!;
  const status = panel.querySelector<HTMLElement>("#affinity-status")!;
  let key = "";
  function preview(level?:ReturnType<typeof affinityLevel>) {
    const value = score.valueAsNumber;
    panel!.querySelector("output")!.value = String(value);
    const label = t(`affinity.${level??affinityLevel(value)}`);
    panel!.querySelector("#affinity-level")!.textContent = label;
    score.setAttribute("aria-valuetext", `${value} · ${label}`);
  }
  function refresh() {
    const snapshot = currentAffinity();
    key = snapshot.key;
    enabled.disabled = !key;
    enabled.checked = snapshot.value.enabled;
    automatic.checked = snapshot.value.automatic;
    bold.checked = snapshot.value.bold;
    milestones.checked=snapshot.value.milestones===true;
    panel!.querySelector<HTMLElement>("#affinity-history")!.hidden=!automatic.checked;
    const h=bondNow(snapshot.value);
    const trend=h.trend>0?"↗":h.trend<0?"↘":"→";
    panel!.querySelector("#affinity-summary")!.textContent=t("affinity.summary",{warmth:h.warmth,days:h.days,trend})+
      (h.tension ? " · "+t("affinity.repair") : "");
    panel!.querySelector("#affinity-achievement")!.textContent=milestones.checked && h.milestone ?
      t("affinity.achievement",{days:h.milestone}) : "";
    score.value = String(snapshot.value.score);
    controls.hidden = !enabled.checked;
    status.textContent = t("affinity.hint");
    preview(automatic.checked?h.level:undefined);
  }
  function save(reset=false) {
    const previous=currentAffinity().value;
    const history=previous.history;
    if (!saveAffinity(key, {
      enabled: enabled.checked, automatic: automatic.checked,
      bold: bold.checked, score: score.valueAsNumber,
      milestones:milestones.checked,
      history:reset || !history ? undefined : score.valueAsNumber!==previous.score ?
        {...history,level:affinityLevel(score.valueAsNumber),tension:0,warmth:50,trend:0} : history,
    })) {
      refresh();
      status.textContent = t("affinity.failed");
    }
  }
  // Simpan langsung, terpisah dari draf konfigurasi model di panel induk.
  panel.addEventListener("input", event => {
    event.stopPropagation();
    if (event.target === score) preview();
  });
  panel.addEventListener("change", ()=>save());
  panel.querySelector("#affinity-reset")!.addEventListener("click", () => {
    score.value = "50";
    save(true);
  });
  window.addEventListener("character:ready", refresh);
  window.addEventListener("affinity:changed", refresh);
  window.addEventListener("affinity:milestone",event=>{
    (window as any).showToast?.(t("affinity.achievement",{days:(event as CustomEvent).detail}),"info");
  });
  panel.addEventListener("toggle",refresh);
  refresh();
}
