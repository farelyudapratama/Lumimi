import { getLang, t } from "../i18n";
import { memoryCommand, options, updateOptions, type PersonalMemory } from "../transport/daily";
import { greetingBlock } from "../agent/daily-session";
import { button, element } from "./agenda-view";

function setting(key: string, field: HTMLInputElement) {
  const label = element("label", t(key));
  label.append(field);
  return label;
}

function memorySource(entry: PersonalMemory) {
  if (entry.source === "ai") return t("daily.fromAi");
  if (entry.source !== "user") return t("daily.unknown");
  if (entry.origin === "conversation") return t("memory.corrected");
  if (entry.origin === "manual") return t("memory.manual");
  return t("daily.fromUser");
}

export function memoryPanel(ready: Promise<unknown>) {
  const panel = element("section");
  panel.id = "memory-panel";
  const pause = element("input");
  pause.type = "checkbox";
  pause.disabled = true;
  const feedback = element("p");
  feedback.setAttribute("role", "status");
  const sync = () => {
    pause.checked = options.pauseMemory;
    feedback.textContent = t(pause.checked ? "memory.paused" : "memory.active");
  };
  void ready.then(cfg => {
    pause.disabled = !cfg;
    if (cfg) sync();
    else feedback.textContent = t("daily.failed");
  });
  window.addEventListener("daily:settings", sync);
  pause.onchange = async () => {
    pause.disabled = true;
    try {
      await updateOptions({ pauseMemory: pause.checked });
    } catch {
      pause.checked = options.pauseMemory;
      feedback.textContent = t("daily.failed");
    } finally {
      pause.disabled = false;
    }
  };
  const tools = element("div", "", "memory-tools");
  const search = element("input");
  search.type = "search";
  search.placeholder = t("daily.search");
  search.setAttribute("aria-label", search.placeholder);
  const add = button(t("memory.add"), () => edit());
  const list = element("div", "", "memory-list");
  const status = element("p");
  status.setAttribute("role", "status");
  const retry = button(t("daily.reload"), () => void reload());
  const forget = button(t("daily.forget"), () => remove());
  let entries: PersonalMemory[] = [];
  let busy = false;
  function lock(value: boolean) {
    busy = value;
    add.disabled = search.disabled = forget.disabled = retry.disabled = busy;
    list.inert = busy;
  }
  function draw() {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    forget.hidden = !entries.length || !!query;
    const matches = entries.filter(e => e.text.toLowerCase().includes(query));
    status.textContent = !entries.length ? t("memory.empty")
      : !matches.length ? t("daily.noMemory") : t("memory.count", { count: matches.length });
    for (const e of matches) {
      const row = element("article");
      const date = e.updatedAt ? new Date(e.updatedAt).toLocaleString(getLang(), {
        dateStyle: "medium", timeStyle: "short",
      }) : "";
      const revise = button(t("worker.edit"), () => edit(e));
      row.append(
        element("small", [memorySource(e), date].filter(Boolean).join(" · ")),
        element("p", e.text),
        revise,
        button(t("memory.agenda"), () => {
          window.dispatchEvent(new CustomEvent("daily:pick", { detail: { title: e.text, due: null } }));
        }),
        button(t("daily.delete"), () => remove(e)),
      );
      list.append(row);
    }
  }
  async function run(request: Record<string, unknown>) {
    lock(true);
    try {
      const data = await memoryCommand(request);
      entries = data.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (request.op === "add" || request.op === "edit") search.value = "";
      retry.hidden = true;
      draw();
      if (request.op !== "list") {
        status.textContent = t(request.op === "forget" ? "memory.removed" : "memory.saved") +
          " " + status.textContent;
        list.scrollTop = 0;
      }
    } finally {
      lock(false);
    }
  }
  async function reload() {
    if (busy) return;
    status.textContent = t("memory.loading");
    try {
      await run({ op: "list" });
    } catch {
      entries = [];
      list.replaceChildren();
      forget.hidden = true;
      retry.hidden = false;
      add.disabled = search.disabled = true;
      status.textContent = t("daily.memoryError");
    }
  }
  async function remove(e?: PersonalMemory) {
    if (!confirm(e ? t("daily.deleteOne", { title: e.text }) : t("daily.forgetConfirm"))) return;
    try {
      await run(e ? { op: "forget", id: e.id, previous: e.text } : { op: "forget", all: true });
      search.focus();
    } catch {
      status.textContent = t("daily.memoryError");
      retry.hidden = false;
      retry.focus();
    }
  }
  function edit(e?: PersonalMemory) {
    const dialog = element("dialog", "", "daily-editor memory-editor");
    const title = element("h3", t(e ? "memory.edit" : "memory.add"));
    title.id = "memory-title";
    dialog.setAttribute("aria-labelledby", title.id);
    const field = element("textarea");
    field.rows = 4;
    field.value = e?.text || "";
    field.setAttribute("aria-label", t("daily.remember"));
    const message = element("small");
    message.setAttribute("role", "status");
    const cancel = button(t("daily.cancel"), () => dialog.close());
    const submit = button(t("daily.save"), async () => {
      const text = field.value.trim();
      const size = Array.from(text).length;
      const error = size < 3 || size > 400 ? "memory.length"
        : entries.some(other => other.id !== e?.id && other.text === text) ? "memory.duplicate"
        : !e && entries.length >= 120 ? "memory.full" : "";
      if (error) {
        message.textContent = t(error);
        field.focus();
        return;
      }
      submit.disabled = cancel.disabled = field.disabled = true;
      try {
        await run(e ? { op: "edit", id: e.id, previous: e.text, text } : { op: "add", text });
        dialog.close();
        add.focus();
      } catch {
        submit.disabled = cancel.disabled = field.disabled = false;
        message.textContent = t("memory.saveFailed");
        retry.hidden = false;
        field.focus();
      }
    });
    dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    message.textContent = t("memory.length");
    dialog.append(title, field, message, submit, cancel);
    document.body.append(dialog);
    dialog.showModal();
    field.focus();
  }
  retry.hidden = forget.hidden = true;
  search.oninput = draw;
  tools.append(search, add);
  panel.append(element("h3", t("daily.remember")), setting("daily.pause", pause), feedback,
    element("p", t("history.policy")),
    tools, status, retry, list, element("p", t("daily.memoryHelp")), forget);
  window.addEventListener("daily:review", reload);
  return panel;
}

export function greetingPanel(ready: Promise<unknown>) {
  const panel = element("section", "", "daily-section");
  panel.id = "greeting-panel";
  panel.tabIndex = -1;
  const allow = element("input");
  allow.type = "checkbox";
  const start = element("input"), end = element("input");
  start.type = end.type = "time";
  const state = element("p"), feedback = element("p");
  state.setAttribute("role", "status");
  feedback.setAttribute("role", "status");
  const mute = button("", () => void save({
    silentUntil: options.silentUntil > Date.now() ? 0 : Date.now() + 3600000,
  }));
  const hours = element("div", "", "quiet-hours");
  hours.append(setting("daily.quietStart", start), setting("daily.quietEnd", end));
  const apply = button(t("greet.save"), () => {
    if (!start.validity.valid || !end.validity.valid || !!start.value !== !!end.value ||
        (start.value && start.value === end.value)) {
      feedback.textContent = t("daily.invalidHours");
      (!start.value || !start.validity.valid ? start : end).focus();
      return;
    }
    void save({ quietStart: start.value, quietEnd: end.value });
  });
  const clear = button(t("greet.clear"), () => void save({ quietStart: "", quietEnd: "" }));
  const lock = (value: boolean) => {
    allow.disabled = mute.disabled = start.disabled = end.disabled = apply.disabled = clear.disabled = value;
  };
  function refresh() {
    const paused = options.silentUntil > Date.now();
    allow.checked = options.suggestions;
    mute.hidden = !allow.checked;
    mute.textContent = t(paused ? "daily.unmute" : "daily.mute");
    clear.hidden = !options.quietStart && !options.quietEnd;
    const block = greetingBlock();
    const message = block === "paused" ? t("greet.paused", {
        time: new Date(options.silentUntil).toLocaleTimeString(getLang(), { hour: "2-digit", minute: "2-digit" }),
      })
      : block === "quiet" ? t("greet.quiet", { time: options.quietEnd })
      : block ? t("greet." + block)
      : document.body.dataset.chatAi === "missing" ? t("greet.missing") : t("greet.allowed");
    if (state.textContent !== message) state.textContent = message;
  }
  async function save(patch: Partial<typeof options>) {
    lock(true);
    try {
      await updateOptions(patch);
      if ("quietStart" in patch) {
        start.value = options.quietStart;
        end.value = options.quietEnd;
      }
      feedback.textContent = "quietStart" in patch ? t("daily.saved") : "";
    } catch {
      feedback.textContent = t("daily.failed");
    } finally {
      refresh();
      lock(false);
    }
  }
  lock(true);
  allow.onchange = () => void save({ suggestions: allow.checked });
  start.oninput = end.oninput = () => { feedback.textContent = t("greet.unsaved"); };
  panel.append(element("h3", t("greet.heading")), setting("daily.suggestions", allow),
    state, mute, element("p", t("greet.help")), hours, apply, clear, feedback);
  void ready.then(cfg => {
    if (!cfg) {
      feedback.textContent = t("daily.failed");
      return;
    }
    start.value = options.quietStart;
    end.value = options.quietEnd;
    lock(false);
    refresh();
    window.addEventListener("daily:settings", refresh);
    window.addEventListener("daily:focus", refresh);
    window.addEventListener("daily:greetings", refresh);
    window.addEventListener("chat:availability", refresh);
    window.setInterval(() => { if (panel.offsetWidth) refresh(); }, 10000);
  });
  return panel;
}
