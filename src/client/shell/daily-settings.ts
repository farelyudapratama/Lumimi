import { t, getLang } from "../i18n";
import { transport } from "../transport";
import {
  listenOptions,
  options,
  memoryCommand,
  saveOptions,
  type DailyOptions,
  type PersonalMemory,
} from "../transport/daily";
import { element, button } from "./agenda-view";
import { desktopPanel, healthPanel, localWizard } from "./desktop-settings";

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

function memoryPanel() {
  const panel = element("details");
  const search = element("input");
  search.type = "search";
  search.placeholder = t("daily.search");
  search.setAttribute("aria-label", search.placeholder);
  const list = element("div", "", "memory-list");
  let entries: PersonalMemory[] = [];
  let version = 0;
  const run = async (request: Record<string, unknown>) => {
    const current = ++version;
    try {
      const data = await memoryCommand(request);
      if (version === current) {
        entries = data;
        draw();
      }
    } catch {
      if (version === current)
        list.replaceChildren(element("p", t("daily.memoryError")), button(t("daily.reload"), reload));
    }
  };
  const reload = () => void run({ op: "list" });
  function draw() {
    list.replaceChildren();
    for (const e of entries) {
      if (!e.text.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
      const row = element("article");
      const body = element("p", e.text);
      const source = t(
        e.source === "ai" ? "daily.fromAi" : e.source === "user" ? "daily.fromUser" : "daily.unknown",
      );
      const info = element(
        "small",
        source + (e.updatedAt ? " · " + new Date(e.updatedAt).toLocaleString(getLang()) : ""),
      );
      const edit = button(t("worker.edit"), () => {
        const field = element("textarea");
        field.value = e.text;
        field.maxLength = 400;
        field.setAttribute("aria-label", t("daily.remember"));
        row.replaceChildren(
          field,
          button(t("daily.save"), () => {
            if (field.value.trim())
              void run({ op: "edit", id: e.id, text: field.value.trim(), previous: e.text });
          }),
          button(t("daily.cancel"), draw),
        );
        field.focus();
      });
      row.append(
        body,
        info,
        edit,
        button(t("daily.delete"), () => {
          if (confirm(t("daily.deleteOne", { title: e.text }))) void run({ op: "forget", id: e.id });
        }),
      );
      list.append(row);
    }
    if (!list.childElementCount) list.append(element("p", t("daily.noMemory")));
  }
  search.oninput = draw;
  panel.ontoggle = () => {
    if (panel.open) reload();
  };
  panel.append(
    element("summary", t("daily.remember")),
    element("p", t("daily.memoryHelp")),
    search,
    list,
    button(t("daily.forget"), () => {
      if (confirm(t("daily.forgetConfirm"))) void run({ op: "forget", all: true });
    }),
  );
  return panel;
}

export function mountDailySettings() {
  const box = element("section");
  box.id = "daily-settings";
  const ai = element("select"),
    local = element("select");
  for (const value of ["configured", "agenda", "local"]) ai.add(new Option(t("daily." + value), value));
  const picker = label("daily.connection", local);
  const hint = element("p", t("daily.localHint"));
  const status = element("p");
  status.setAttribute("role", "status");
  const recent = element("p");
  const test = element("p");
  const controls = element("details");
  controls.append(element("summary", t("daily.preferences")));
  function checkbox(key: string) {
    const field = element("input");
    field.type = "checkbox";
    controls.append(label(key, field));
    return field;
  }
  const pause = checkbox("daily.pause"),
    briefing = checkbox("daily.briefing"),
    suggestions = checkbox("daily.suggestions");
  const activity = checkbox("daily.activity");
  activity.disabled = !transport.isEmbedded();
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
  const start = element("input"),
    end = element("input");
  start.type = end.type = "time";
  controls.append(
    element("p", t("daily.privacy")),
    label("daily.quietStart", start),
    label("daily.quietEnd", end),
  );
  const data = element("details");
  data.id = "daily-data";
  data.append(element("summary", t("daily.data")));
  let connections: Connection[] = [];
  let responding = "";
  const name = (c: Connection) => [c.name || c.provider, c.model].filter(Boolean).join(" · ");
  function display() {
    const isLocal = ai.value === "local";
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
  const mute = button("", async () => {
    try {
      await saveOptions({
        ...options,
        silentUntil: options.silentUntil > Date.now() ? 0 : Date.now() + 3600000,
      });
      muteLabel();
    } catch {
      status.textContent = t("daily.failed");
    }
  });
  const muteLabel = () => {
    mute.textContent = t(options.silentUntil > Date.now() ? "daily.unmute" : "daily.mute");
  };
  const save = button(t("daily.save"), async () => {
    if (!goal.reportValidity()) return;
    if (!!start.value !== !!end.value || (start.value && start.value === end.value)) {
      status.textContent = t("daily.invalidHours");
      return;
    }
    save.disabled = true;
    try {
      await saveOptions({
        ...options,
        ai: ai.value as DailyOptions["ai"],
        localId: local.value,
        pauseMemory: pause.checked,
        briefing: briefing.checked,
        suggestions: suggestions.checked,
        activity: activity.checked,
        learnRoutines: learn.checked,
        goal: Number(goal.value),
        tone: tone.value as DailyOptions["tone"],
        quietStart: start.value,
        quietEnd: end.value,
      });
      status.textContent = t("daily.saved");
      window.dispatchEvent(new Event("daily:routes"));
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
  box.append(
    element("h3", t("daily.heading")),
    label("daily.mode", ai),
    ...(transport.isEmbedded()
      ? [
          localWizard((cfg, id) => {
            ai.value = "local";
            updateConnections(cfg.connections ?? []);
            local.value = id;
            display();
          }),
        ]
      : []),
    picker,
    hint,
    test,
    recent,
    element("p", t("daily.scope")),
    controls,
    save,
    mute,
    status,
    healthPanel(),
    ...(transport.isEmbedded() ? [desktopPanel()] : []),
    memoryPanel(),
    data,
  );
  document.querySelector("#conn-list")?.before(box);
  save.disabled = mute.disabled = true;
  return listenOptions().then((cfg) => {
    if (!cfg) {
      status.textContent = t("daily.failed");
      save.disabled = mute.disabled = true;
      return;
    }
    mute.disabled = false;
    ai.value = options.ai;
    pause.checked = options.pauseMemory;
    briefing.checked = options.briefing;
    suggestions.checked = options.suggestions;
    activity.checked = options.activity;
    learn.checked = options.learnRoutines;
    goal.value = String(options.goal);
    tone.value = options.tone;
    start.value = options.quietStart;
    end.value = options.quietEnd;
    muteLabel();
    updateConnections(cfg.connections ?? []);
  });
}
