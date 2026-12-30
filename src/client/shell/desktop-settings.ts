import { t } from "../i18n";
import { transport } from "../transport";
import {
  desktopInfo,
  desktopAction,
  saveDesktop,
  localModels,
  testLocal,
  type DesktopInfo,
  getDailyConfig,
  options,
  updateOptions,
} from "../transport/daily";
import { element, button } from "./agenda-view";
import { workerStatus, workerState } from "../agent/worker-status";
import { capabilities } from "../agent/capabilities";
import type { RolePlan } from "./llm-connections-model";

function field(key: string, control: HTMLElement) {
  const label = element("label", t(key));
  label.append(control);
  return label;
}

export function modelGuide(available: number) {
  const gib = available / 2 ** 30;
  return gib >= 12 ? "desk.large" : gib >= 6 ? "desk.medium" : "desk.small";
}

function hardware(info: DesktopInfo) {
  if (!info.ram) return t("desk.noHardware");
  return t("desk.hardware", {
    total: (info.ram / 2 ** 30).toFixed(1),
    available: (info.available / 2 ** 30).toFixed(1),
    cores: info.cores,
  });
}

export function localWizard(onSaved: (config: any, id: string) => void) {
  const panel = element("details");
  const preset = element("select");
  preset.add(new Option("Ollama", "http://127.0.0.1:11434/v1"));
  preset.add(new Option("llama.cpp", "http://127.0.0.1:8080/v1"));
  const base = element("input");
  base.value = preset.value;
  const model = element("input");
  model.maxLength = 300;
  const list = element("datalist");
  list.id = "daily-models";
  model.setAttribute("list", list.id);
  const advice = element("p");
  const status = element("p");
  status.setAttribute("role", "status");
  function busy(flag: boolean) {
    for (const input of [preset, base, model, scan, save]) input.disabled = flag;
  }
  function reset() {
    model.value = "";
    list.replaceChildren();
    status.textContent = "";
  }
  preset.onchange = () => {
    base.value = preset.value;
    reset();
  };
  base.oninput = reset;
  model.oninput = () => {
    status.textContent = "";
  };
  panel.ontoggle = async () => {
    if (!panel.open) return;
    try {
      const info = await desktopInfo();
      advice.textContent = info.ram ? hardware(info) + " " + t(modelGuide(info.available)) : t("desk.noHardware");
    } catch {
      advice.textContent = t("desk.noHardware");
    }
  };
  const scan = button(t("desk.find"), async () => {
    busy(true);
    reset();
    status.textContent = t("desk.wait");
    try {
      const models = await localModels(base.value);
      for (const m of models)
        list.append(new Option(m.context ? t("desk.tokens", { n: m.context }) : m.id, m.id));
      model.value = models[0]?.id ?? "";
      status.textContent = models.length ? t("desk.found", { count: models.length }) : t("desk.empty");
    } catch {
      status.textContent = t("desk.offline");
    } finally {
      busy(false);
    }
  });
  const save = button(t("desk.use"), async () => {
    if (!model.value.trim()) {
      model.focus();
      return;
    }
    busy(true);
    status.textContent = t("desk.wait");
    let added = false;
    try {
      const result = await testLocal(base.value, model.value);
      added = true;
      const cfg = await getDailyConfig();
      await updateOptions({ ai: "local", localId: result.id });
      onSaved(cfg, result.id);
      status.textContent = t("desk.probe", {
        ms: result.ms,
        stream: t(result.streaming ? "desk.yes" : "desk.no"),
        tools: t(result.tools ? "desk.yes" : "desk.no"),
      });
    } catch {
      status.textContent = t(added ? "desk.partial" : "desk.offline");
    } finally {
      busy(false);
    }
  });
  panel.append(
    element("summary", t("desk.wizard")),
    advice,
    element("p", t("desk.how")),
    field("desk.service", preset),
    field("desk.url", base),
    scan,
    field("desk.model", model),
    list,
    element("p", t("desk.cost")),
    save,
    status,
  );
  return panel;
}

export function healthPanel() {
  const panel = element("details");
  const result = element("p");
  result.setAttribute("role", "status");
  const check = button(t("desk.check"), async () => {
    check.disabled = true;
    result.textContent = t("desk.wait");
    const [version, worker, routes, device] = await Promise.allSettled([
      transport.coreVersion(),
      workerStatus.refresh(),
      transport.getJson<{ roles: RolePlan[] }>("/api/llm/routing", { signal: AbortSignal.timeout(8000) }),
      transport.isEmbedded() ? desktopInfo() : Promise.resolve(null),
    ]);
    const lines = [
      t("desk.core", { version: (version.status === "fulfilled" && version.value) || t("desk.unknown") }),
      t("desk.worker", {
        state: t("desk.state." + workerState(worker.status === "fulfilled" ? worker.value : null)),
      }),
    ];
    if (routes.status === "fulfilled") {
      const candidates = routes.value.roles?.find((role) => role.role === "chat")?.candidates ?? [];
      lines.push(
        options.ai === "agenda"
          ? t("daily.agenda")
          : t("desk.connections", {
              ready: candidates.filter((c) => c.status === "ready").length,
              total: candidates.length,
            }),
      );
    } else lines.push(t("daily.failed"));
    if (device.status === "fulfilled" && device.value) lines.push(hardware(device.value));
    if (worker.status === "fulfilled") lines.push(capabilities(worker.value,true));
    result.textContent = lines.join("\n");
    check.disabled = false;
  });
  panel.append(element("summary", t("desk.health")), element("p", t("desk.passive")), check, result);
  return panel;
}

export function desktopPanel() {
  const panel = element("details");
  const status = element("p");
  status.setAttribute("role", "status");
  const summary = element("summary", t("desk.windows"));
  const explain = element("p", t("desk.explain"));
  panel.append(summary);
  let linux = false;
  let capability = {startup: true, tray: true, shortcuts: true, notifications: true};
  function toggle(key: string) {
    const input = element("input");
    input.type = "checkbox";
    input.disabled = true;
    panel.append(field(key, input));
    return input;
  }
  const startup = toggle("desk.startup"),
    tray = toggle("desk.tray"),
    notify = toggle("desk.notify"),
    keys = toggle("desk.keys");
  const trayImpact = element("p", t("impact.tray"));
  tray.parentElement!.after(trayImpact);
  const apply = (info: DesktopInfo) => {
    if (info.supported === false) {
      panel.hidden = true;
      return;
    }
    linux = info.platform === "linux";
    capability = info.capabilities ?? {startup: true, tray: true, shortcuts: true, notifications: true};
    summary.textContent = t(linux ? "desk.linux" : "desk.windows");
    explain.textContent = t(linux ? "desk.linuxExplain" : "desk.explain");
    if (linux) {
      startup.parentElement!.firstChild!.textContent = t("desk.linuxStartup");
      notify.parentElement!.firstChild!.textContent = t("desk.linuxNotify");
    }
    startup.checked = info.startup;
    tray.checked = info.prefs.tray;
    trayImpact.hidden = !capability.tray;
    notify.checked = info.prefs.notifications;
    keys.checked = info.prefs.shortcuts;
    for (const [item, available] of [[startup, capability.startup], [tray, capability.tray], [keys, capability.shortcuts], [notify, capability.notifications]] as const) {
      item.disabled = !available;
      item.parentElement!.hidden = !available;
    }
    save.disabled = false;
    notify.disabled = !capability.notifications || (!linux && !tray.checked);
  };
  tray.onchange = () => {
    if (!linux) {
      notify.disabled = !capability.notifications || !tray.checked;
      if (!tray.checked) notify.checked = false;
    }
  };
  const save = button(t("desk.save"), async () => {
    save.disabled = true;
    try {
      apply(
        await saveDesktop(
          { tray: tray.checked, shortcuts: keys.checked, notifications: notify.checked },
          startup.checked,
        ),
      );
      status.textContent = t("daily.saved");
    } catch (e) {
      status.textContent = t(
        String(e) === "shortcuts"
          ? "desk.conflict"
          : String(e) === "startup"
            ? (linux ? "desk.linuxStartupFail" : "desk.startupFail")
            : "daily.failed",
      );
    } finally {
      save.disabled = false;
    }
  });
  save.disabled = true;
  const perform = (op: "capture" | "exit") =>
    void desktopAction(op).catch(() => {
      status.textContent = t("daily.failed");
    });
  panel.append(
    explain,
    save,
    button(t("desk.note"), () => perform("capture")),
    button(t("desk.exit"), () => perform("exit")),
    status,
  );
  void desktopInfo()
    .then(apply)
    .catch(() => {
      status.textContent = t("daily.failed");
    });
  const listen = (window as any).__TAURI__?.event?.listen;
  if (listen) {
    void listen("desktop-chat", async () => {
      await (window as any).__modeRuntime?.switchMode("chat");
      document.querySelector<HTMLInputElement>("#bubble-input")?.focus();
    });
    void listen("desktop-menu", () => {
      const menu = element("dialog", "", "daily-editor");
      menu.append(
        button(t("desk.note"), () => {
          menu.close();
          perform("capture");
        }),
        button(t("desk.exit"), () => perform("exit")),
        button(t("daily.cancel"), () => menu.close()),
      );
      menu.onclose = () => menu.remove();
      document.body.append(menu);
      menu.showModal();
    });
  }
  return panel;
}
