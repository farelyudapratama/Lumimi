import { t, getLang } from "../i18n";
import { transport } from "../transport";
import {
  listenOptions,
  options,
  updateOptions,
  type DailyOptions,
} from "../transport/daily";
import { element, button } from "./agenda-view";
import { memoryPanel, greetingPanel } from "./companion-settings";
import { desktopPanel, healthPanel, localWizard } from "./desktop-settings";
import { writePanel } from "./write-monitor";

type Connection = {
  name?: string;
  provider: string;
  id: string;
  enabled?: boolean;
  baseUrl?: string;
  model?: string;
  testedAt?: number;
  lastTestOk?: boolean;
};

export function localConnection(c: Connection) {
  if (c.enabled !== true || c.provider !== "openai-compatible") return false;
  try {
    const url = new URL(c.baseUrl ?? "");
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.href.includes("?") &&
      !url.href.includes("#") &&
      ((url.hostname.startsWith("127.") && /^127\.\d+\.\d+\.\d+$/.test(url.hostname)) ||
        url.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

function label(key: string, field: HTMLElement) {
  const el = element("label", t(key));
  el.append(field);
  return el;
}

export function mountDailySettings() {
  const box = element("section");
  box.id = "daily-settings";
  box.className = "daily-section";
  const ai = element("select"),
    local = element("select");
  for (const value of ["configured", "agenda", "local"]) ai.add(new Option(t("daily." + value), value));
  const picker = label("daily.connection", local);
  const impact = element("p", "", "setting-impact");
  impact.id = "daily-impact";
  impact.setAttribute("aria-live", "polite");
  ai.setAttribute("aria-describedby", impact.id);
  const hint = element("p", t("daily.localHint"));
  const status = element("p");
  status.setAttribute("role", "status");
  const recent = element("p");
  const test = element("p");
  const controls = element("details");
  const privacy = element("div");
  const privacyStatus = element("p");
  privacyStatus.setAttribute("role", "status");
  controls.append(element("summary", t("daily.preferences")));
  function checkbox(key: string, group: HTMLElement = controls) {
    const field = element("input");
    field.type = "checkbox";
    group.append(label(key, field));
    return field;
  }
  const briefing = checkbox("daily.briefing");
  const activity = checkbox("daily.activity", privacy);
  activity.disabled = !transport.isEmbedded();
  const savePrivacy = button(t("daily.save"), async () => {
    savePrivacy.disabled = true;
    try {
      await updateOptions({ activity: activity.checked });
      privacyStatus.textContent = t("daily.saved");
    } catch {
      privacyStatus.textContent = t("daily.failed");
    } finally {
      savePrivacy.disabled = false;
    }
  });
  privacy.append(element("p", t("daily.privacy")), ...(transport.isEmbedded() ? [savePrivacy] : []), privacyStatus);
  const learn = checkbox("routine.learn");
  const goal = element("input");
  goal.type = "number";
  goal.min = "0";
  goal.max = "99";
  const tone = element("select");
  for (const key of ["default", "brief", "warm"]) tone.add(new Option(t("routine." + key), key));
  controls.append(
    label("routine.tone", tone),
    label("routine.goal", goal),
    element("p", t("routine.privacy")),
  );
  const data = element("details", "", "daily-section");
  data.id = "daily-data";
  data.append(element("summary", t("daily.data")));
  let connections: Connection[] = [];
  let responding = "";
  const name = (c: Connection) => [c.name || c.provider, c.model].filter(Boolean).join(" · ");
  function display() {
    const isLocal = ai.value === "local";
    impact.textContent = t("impact.ai." + ai.value);
    picker.hidden = hint.hidden = !isLocal;
    const c = connections.find((c) => c.id === local.value);
    test.textContent = !isLocal
      ? ""
      : !c?.testedAt
        ? t("daily.untested")
        : t(c.lastTestOk ? "daily.testOk" : "daily.testFailed") +
          " · " +
          new Date(c.testedAt).toLocaleString(getLang());
    const used = connections.find((c) => c.id === responding);
    recent.textContent = used ? t("daily.used", { name: name(used) }) : "";
    save.disabled = isLocal && !local.value;
  }
  function updateConnections(items: Connection[]) {
    connections = items;
    const selected = local.value || options.localId;
    local.replaceChildren(new Option(t("daily.choose"), ""));
    for (const c of connections.filter(localConnection)) local.add(new Option(name(c), c.id));
    local.value = selected;
    display();
  }
  const save = button(t("daily.save"), async () => {
    if (!goal.reportValidity()) return;
    save.disabled = true;
    try {
      await updateOptions({
        ai: ai.value as DailyOptions["ai"],
        localId: local.value,
        briefing: briefing.checked,
        learnRoutines: learn.checked,
        goal: Number(goal.value),
        tone: tone.value as DailyOptions["tone"],
      });
      status.textContent = t("daily.saved");
    } catch {
      status.textContent = t("daily.failed");
    } finally {
      display();
    }
  });
  ai.onchange = local.onchange = display;
  window.addEventListener("daily:provider", (event) => {
    responding = (event as CustomEvent).detail;
    display();
  });
  window.addEventListener("daily:connections", (event) => updateConnections((event as CustomEvent).detail));
  if (transport.isEmbedded()) {
    const wizard = localWizard((cfg, id) => {
      ai.value = "local";
      updateConnections(cfg.connections ?? []);
      local.value = id;
      display();
    });
    wizard.id = "local-wizard";
    box.append(wizard);
  }
  box.append(
    element("h3", t("daily.heading")),
    label("daily.mode", ai),
    impact,
    picker,
    hint,
    test,
    recent,
    element("p", t("daily.scope")),
    controls,
    save,
    status,
  );
  const ready = listenOptions();
  document.querySelector("#chat-preferences")?.append(box, greetingPanel(ready));
  document.querySelector("#privacy-settings")?.append(memoryPanel(ready), privacy);
  document.querySelector("#app-settings")?.append(...(transport.isEmbedded() ? [desktopPanel(), writePanel()] : []), healthPanel());
  document.getElementById("agenda")?.append(data);
  savePrivacy.disabled = save.disabled = true;
  return ready.then((cfg) => {
    if (!cfg) {
      status.textContent = t("daily.failed");
      privacyStatus.textContent = t("daily.failed");
      save.disabled = true;
      return;
    }
    savePrivacy.disabled = false;
    ai.value = options.ai;
    briefing.checked = options.briefing;
    activity.checked = options.activity;
    learn.checked = options.learnRoutines;
    goal.value = String(options.goal);
    tone.value = options.tone;
    updateConnections(cfg.connections ?? []);
  });
}
