import { affinityLevel, currentAffinity, saveAffinity } from "../agent/affinity";
import { t } from "../i18n";

export function mountAffinity() {
  const panel = document.getElementById("affinity-panel");
  if (!panel) return;
  const input = (id: string) => panel.querySelector<HTMLInputElement>(`#affinity-${id}`)!;
  const enabled = input("enabled"), automatic = input("auto"), bold = input("bold");
  const score = input("score");
  const controls = panel.querySelector<HTMLElement>("#affinity-controls")!;
  const status = panel.querySelector<HTMLElement>("#affinity-status")!;
  let key = "";
  function preview() {
    const value = score.valueAsNumber;
    panel!.querySelector("output")!.value = String(value);
    const label = t(`affinity.${affinityLevel(value)}`);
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
    score.value = String(snapshot.value.score);
    controls.hidden = !enabled.checked;
    status.textContent = t("affinity.hint");
    preview();
  }
  function save() {
    if (!saveAffinity(key, {
      enabled: enabled.checked, automatic: automatic.checked,
      bold: bold.checked, score: score.valueAsNumber,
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
  panel.addEventListener("change", save);
  panel.querySelector("#affinity-reset")!.addEventListener("click", () => {
    score.value = "50";
    save();
  });
  window.addEventListener("character:ready", refresh);
  window.addEventListener("affinity:changed", refresh);
  refresh();
}
