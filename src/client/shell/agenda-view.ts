import { t, getLang } from "../i18n";
import { transport } from "../transport";
import { options, desktopAction } from "../transport/daily";
import { maySuggest } from "../agent/daily-session";
import { newRoutine, weeklyStats, newDeadlines } from "./routines";
import { fromWall, localZone, missedCount, wallTime } from "./agenda-time";
import {
  agendaTime,
  calendarDraft,
  asEntry,
  changeAgenda,
  clearLegacy,
  complete,
  commitmentDraft,
  currentAgenda,
  delivery,
  openItems,
  readLegacy,
  validateEntry,
  watchAgenda,
  type Entry,
  type Journal,
  type Repeat,
} from "./agenda";

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
export function button(text: string, click: () => void) {
  const el = element("button", text, "mini-btn");
  el.type = "button";
  el.onclick = click;
  return el;
}
function dateValue(ms: number) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function localDay(ms: number) {
  return dateValue(ms).slice(0, 10);
}

export function mountAgenda() {
  const panel = document.querySelector<HTMLDetailsElement>("#agenda")!;
  const summary = panel.querySelector("summary")!;
  const focusLine = element("div", "", "agenda-row");
  focusLine.hidden = true;
  (panel.closest("#chat-tools") ?? panel).before(focusLine);
  const visibility = () => {
    try {
      localStorage.setItem("lumimi.main.visible", String(!document.hidden));
    } catch {}
  };
  visibility();
  document.addEventListener("visibilitychange", visibility);
  const list = panel.querySelector(".agenda-list")!;
  const routines = element("details", "", "routine-tools");
  const weekly = element("p", "", "routine-report");
  const suggestion = element("div");
  const addRoutine = (hour: number, title = "") =>
    edit(newRoutine(crypto.randomUUID(), title, hour, Date.now()));
  routines.append(
    element("summary", t("routine.heading")),
    weekly,
    button(t("routine.am"), () => addRoutine(8)),
    button(t("routine.pm"), () => addRoutine(20)),
    button(t("routine.add"), () => addRoutine(12)),
    suggestion,
  );
  panel.insertBefore(routines, list);
  function updateWeek(data: Journal) {
    const stats = weeklyStats(data, Date.now(), options.goal, options.learnRoutines);
    weekly.textContent =
      t("routine.week", { done: stats.total, days: stats.days }) +
      (options.goal
        ? "\n" + t("routine.progress", { done: stats.today, goal: options.goal, met: stats.met })
        : "");
    const title = stats.suggestion;
    suggestion.replaceChildren();
    if (title)
      suggestion.append(
        element("p", t("routine.offer", { title })),
        button(t("routine.review"), () => addRoutine(8, title)),
      );
  }
  routines.ontoggle = () => {
    if (routines.open) updateWeek(currentAgenda());
  };
  window.addEventListener("daily:settings", () => {
    if (routines.open) updateWeek(currentAgenda());
  });
  const notice = element("aside");
  notice.id = "agenda-alert";
  notice.setAttribute("role", "status");
  const toast = element("div", "", "hidden");
  toast.id = "agenda-undo";
  document.body.append(notice, toast);
  let timeout = 0;
  function show(text: string, action?: HTMLButtonElement) {
    toast.replaceChildren(text);
    if (action) toast.append(action);
    toast.classList.remove("hidden");
    clearTimeout(timeout);
    timeout = window.setTimeout(() => toast.classList.add("hidden"), action ? 7000 : 5000);
  }
  function failed(err: unknown) {
    show(
      t(
        String(err).includes("focus")
          ? "daily.already"
          : String(err).includes("conflict")
            ? "daily.conflict"
            : "agenda.storage",
      ),
    );
  }
  const apply = (cmd: Parameters<typeof changeAgenda>[0]) => changeAgenda(cmd).catch(failed);
  const end = async (item: Entry) => {
    const operation = crypto.randomUUID();
    const saved = await apply({ op: "done", item: complete(item, Date.now()), operation });
    if (!saved) return;
    show(
      t("agenda.done"),
      button(t("agenda.undo"), () => {
        toast.classList.add("hidden");
        void apply({ op: "undo", operation, item: { ...item, revision: item.revision + 1 } });
      }),
    );
  };

  function edit(item: Entry, onSaved?: (title: string) => void) {
    const dialog = element("dialog", "", "daily-editor");
    const form = element("form");
    const title = element("input");
    title.value = item.title;
    title.required = true;
    title.maxLength = 2000;
    const date = element("input");
    date.type = "datetime-local";
    const zone = element("select");
    const zones = (Intl as any).supportedValuesOf?.("timeZone") as string[] | undefined;
    for (const id of new Set([item.zone || localZone(),localZone(),"UTC",...(zones ?? [])]))
      zone.add(new Option(id,id));
    if (item.due !== null) date.value = wallTime(item.due,zone.value);
    const repeat = element("select");
    for (const r of ["none", "daily", "weekdays", "weekly"]) repeat.add(new Option(t("daily." + r), r));
    repeat.value = item.recurrence;
    const week = element("div", "", "agenda-week");
    const dayOf = () => new Date(date.value.slice(0,10)+"T00:00Z").getUTCDay();
    const days = Array.from({length:7},(_,day)=>{
      const label = element("label", new Date(2023,0,1+day).toLocaleDateString(getLang(), {weekday:"short"}));
      const box = element("input");
      box.type = "checkbox";
      box.checked = item.days?.includes(day) ?? day === dayOf();
      label.prepend(box);
      week.append(label);
      return box;
    });
    const selected = () => days.flatMap((box,i)=>box.checked ? [i] : []);
    const reminder = item.kind === "reminder" && !item.revision;
    if (reminder) {
      date.required = true;
      form.append(element("h3", t("agenda.confirmTitle")), element("small", t("agenda.destination")));
    }
    const preview = element("small");
    const sync = () => {
      if (!date.value) repeat.value = "none";
      repeat.disabled = !date.value || item.kind === "focus" || item.kind === "timer";
      zone.disabled = !date.value;
      week.hidden = repeat.value !== "weekly";
      if (!date.value) { preview.textContent = t("daily.notes"); return; }
      try {
        const {due,shifted} = fromWall(date.value.slice(0,16), zone.value);
        preview.textContent = new Date(due).toLocaleString(getLang(),{timeZone:zone.value,
          weekday:"long",day:"numeric",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit",
          timeZoneName:"short"}) + (shifted ? " · "+t("agenda.shifted") : "");
      } catch { preview.textContent = t("daily.future"); }
    };
    date.oninput = () => {
      if (selected().length <= 1) days.forEach((box,i)=>box.checked = dayOf()===i);
      sync();
    };
    repeat.onchange = zone.onchange = sync;
    sync();
    for (const [key, input] of [
      ["daily.title", title],
      ["daily.when", date],
      ["daily.repeat", repeat],
      ["agenda.zone", zone],
    ] as const) {
      const label = element("label", t(key));
      label.append(input);
      form.append(label);
    }
    const submit = element("button", t(reminder ? "agenda.approve" : "daily.save"), "mini-btn");
    submit.type = "submit";
    form.append(
      week, preview,
      submit,
      button(t("daily.cancel"), () => dialog.close()),
    );
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      let due: number|null = null;
      try {
        if (date.value) due = fromWall(date.value.slice(0,16),zone.value).due;
      } catch { preview.textContent = t("daily.future"); return; }
      if ((repeat.value === "weekly" && !selected().includes(dayOf())) ||
          (repeat.value === "weekdays" && [0,6].includes(dayOf()))) {
        preview.textContent = t("agenda.dayMismatch");
        return;
      }
      if (!title.value.trim() || (due !== null && due <= Date.now())) {
        preview.textContent = t("daily.future");
        return;
      }
      submit.disabled = true;
      const savedTitle = title.value.trim();
      const result = await apply({
        op: "save",
        item: {
          ...item,
          title: savedTitle,
          due,
          scheduled: due,
          kind: due === null ? "note" : item.kind === "note" ? "reminder" : item.kind,
          recurrence: repeat.value as Repeat,
          zone: due === null ? null : zone.value,
          days: repeat.value === "weekly" ? selected() : null,
          localTime: date.value.slice(11, 16) || null,
        },
      });
      if (result) {
        dialog.close();
        if (reminder && due !== null) show(t("agenda.set",{title:savedTitle,time:agendaTime(due)}));
        onSaved?.(savedTitle);
      } else preview.textContent = t("daily.conflict");
      submit.disabled = false;
    };
    dialog.append(form);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  }
  const snooze = (item: Entry) =>
    button(t("agenda.snooze"), () => void apply({ op: "save", item: { ...item, due: Date.now() + 600000 } }));
  function row(item: Entry, banner = false) {
    const line = element("div", "", "agenda-row");
    line.dataset.entry = item.id;
    const title = element("span", banner ? t("agenda.due", { title: item.title }) : item.title);
    line.append(title);
    if (item.state === "open" && item.delivery === false) title.append(element("small",t("agenda.uncertain")));
    if (item.state === "open" && item.due !== null && item.due < Date.now()-60000 && item.kind === "reminder") {
      title.append(element("small", t("agenda.missed",{count:missedCount(item,Date.now())})));
      line.append(button(t("agenda.now"),()=>void apply({op:"save",item:{...item,due:Date.now()+1000}})),
        button(t("agenda.skip"),()=>void apply({op:"save",item:complete(item,Date.now())})));
    }
    if (!banner) {
      if (item.due !== null)
        title.append(
          element(
            "small",
            agendaTime(item.due) + (item.recurrence === "none" ? "" : " · " + t("daily." + item.recurrence))
              + (item.zone ? " · " + wallTime(item.due,item.zone).slice(11) + " " + item.zone : ""),
          ),
        );
      if (item.state === "open") {
        const editButton = button(t("worker.edit"), () => edit(item));
        line.append(editButton);
        if (item.kind === "reminder" && item.due !== null) {
          const due = item.due;
          line.append(button("Google Calendar", async () => {
            if (!confirm(t("agenda.googleConsent", {title:item.title, time:agendaTime(due)}))) return;
            const url = calendarDraft(item.title,due);
            if (!transport.isEmbedded()) window.open(url, "_blank", "noopener,noreferrer");
            else if (!await transport.openLink(url).catch(() => false)) alert(t("agenda.googleFailed"));
          }));
        }
      }
      const remove = button("×", () => {
        if (confirm(t("daily.deleteOne", { title: item.title }))) void apply({ op: "remove", item });
      });
      remove.setAttribute("aria-label", t("daily.delete"));
      line.append(remove);
    }
    if (item.state === "open") {
      if (item.due !== null && item.due <= Date.now()) {
        if (item.kind === "reminder") line.append(button(t("daily.assistant"), () => {
          panel.open = false;
          void window.__openAssistantDraft?.(item.title);
        }));
        line.append(snooze(item));
        if (!banner && item.kind === "reminder")
          line.append(
            button(t("daily.tomorrow"), () => {
              const date = new Date();
              date.setDate(date.getDate() + 1);
              date.setHours(
                new Date(item.scheduled!).getHours(),
                new Date(item.scheduled!).getMinutes(),
                0,
                0,
              );
              void apply({ op: "save", item: { ...item, due: date.getTime() } });
            }),
          );
      }
      line.append(button(t("agenda.done"), () => void end(item)));
    }
    return line;
  }
  function report(data: Journal) {
    const today = localDay(Date.now());
    const done = data.events.filter((e) => localDay(e.at) === today).length;
    const left = data.items.filter(
      (i) => i.state === "open" && i.due !== null && localDay(i.due) <= today,
    ).length;
    return t("daily.report", { done, left });
  }
  let deadlines = new Set<string>();
  let clock = 0;
  const sentToPet = new Set<string>();
  const keyOf = (item:Entry) => JSON.stringify([item.id,item.due]);
  const alertRows = (due:Entry[]) => {
    const visible = due.filter(item=>!sentToPet.has(keyOf(item)));
    notice.classList.toggle("hidden", !visible.length);
    notice.replaceChildren(...visible.map(i=>row(i,true)));
  };
  async function notifyNew(fresh:Entry[]) {
    const accepted: Entry[] = [];
    for (const item of fresh) {
      const claim = await delivery(item,"claim");
      if (claim.pet) sentToPet.add(keyOf(item));
      if (claim.accepted) accepted.push(item);
    }
    alertRows(openItems(currentAgenda().items).filter(i=>i.due!==null && i.due<=Date.now()));
    if (!accepted.length) return;
    const privateAlert = document.hidden || document.querySelector('#mode-switch [data-mode="vtuber"].active');
    const displayed = !privateAlert || await desktopAction("notify", t("desk.due", {count:accepted.length}));
    if (displayed) for (const item of accepted) await delivery(item,"confirm");
  }
  if (transport.isEmbedded()) {
    const listen = (window as any).__TAURI__?.event?.listen;
    if (listen) void listen("open-agenda",async ()=>{
      await window.__modeRuntime?.switchMode("chat");
      panel.open = true;
      summary.focus();
    });
  }
  function draw(data: Journal, due: Entry[]) {
    if (routines.open) updateWeek(data);
    const changed = newDeadlines(due, deadlines);
    const fresh = due.filter(i=>!deadlines.has(keyOf(i)));
    deadlines = changed.current;
    for (const key of sentToPet) if (!deadlines.has(key)) sentToPet.delete(key);
    if (changed.count && transport.isEmbedded()) {
      void notifyNew(fresh).catch(()=>show(t("agenda.uncertain")));
    }
    const now = Date.now(),
      today = localDay(now);
    const todo = openItems(data.items);
    const next = todo.find((i) => i.due !== null);
    summary.textContent = todo.length
      ? t("agenda.count", { count: todo.length }) +
        (next
          ? " · " +
            new Date(next.due!).toLocaleTimeString(getLang() === "id" ? "id-ID" : "en-GB", {
              hour: "2-digit",
              minute: "2-digit",
            }) +
            " " +
            next.title
          : "")
      : t("daily.empty");
    panel.classList.remove("hidden");
    const focus = todo.find((i) => i.kind === "focus" && i.due! > now);
    const parts: HTMLElement[] = [];
    const focusChanged = !focusLine.hidden !== Boolean(focus);
    focusLine.hidden = !focus;
    if (focusChanged) window.dispatchEvent(new Event("daily:focus"));
    focusLine.replaceChildren();
    if (focus) {
      const line = focusLine;
      const counter = element("span");
      counter.dataset.focusUntil = String(focus.due);
      line.append(
        counter,
        button(t("daily.end"), () => void end(focus)),
      );
    }
    const groups: [string, Entry[]][] = [
      ["daily.late", due],
      [
        "daily.today",
        todo.filter((i) => i !== focus && i.due !== null && i.due > now && localDay(i.due) === today),
      ],
      ["daily.next", todo.filter((i) => i !== focus && i.due !== null && localDay(i.due) > today)],
      ["daily.notes", todo.filter((i) => i.due === null)],
      ["agenda.done", data.items.filter((i) => i.state === "done").sort((a, b) => b.updated - a.updated)],
    ];
    for (const [label, items] of groups)
      if (items.length) {
        parts.push(element("strong", t(label)), ...items.map((i) => row(i)));
      }
    if (!data.items.length) parts.push(element("p", t("agenda.empty")));
    parts.push(button(t("daily.summarize"), () => show(report(data))));
    const scroll = list.scrollTop;
    const focused = document.activeElement;
    const focusId = focused?.closest<HTMLElement>("[data-entry]")?.dataset.entry;
    list.replaceChildren(...parts);
    list.scrollTop = scroll;
    if (focusId && focused) {
      const row = Array.from(list.querySelectorAll<HTMLElement>("[data-entry]")).find(
        (r) => r.dataset.entry === focusId,
      );
      const action = Array.from(row?.querySelectorAll("button") ?? []).find(
        (b) => b.textContent === focused.textContent,
      );
      (action ?? summary).focus({ preventScroll: true });
    }
    clearTimeout(clock);
    if (focus) tick();
    if (!transport.isEmbedded() || !changed.count) alertRows(due);
    if (options.briefing && todo.length && !due.length && localStorage.getItem("lumimi.briefing") !== today) {
      show(report(data));
      localStorage.setItem("lumimi.briefing", today);
    }
  }
  function tick() {
    const target = focusLine.querySelector<HTMLElement>("[data-focus-until]");
    if (!target) return;
    const seconds = Math.max(0, Math.ceil((Number(target.dataset.focusUntil) - Date.now()) / 1000));
    target.textContent =
      t("daily.focus") + " · " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (seconds > 0 && !document.hidden) clock = window.setTimeout(tick, 1000);
  }
  window.addEventListener("daily:pick", (e) => {
    const draft = (e as CustomEvent).detail;
    const item = asEntry({id:crypto.randomUUID(),title:draft.title,due:draft.due});
    if (["weekly","daily"].includes(draft.recurrence)) item.recurrence = draft.recurrence;
    edit(item);
  });
  window.addEventListener("daily:message", async event => {
    const { text, row } = (event as CustomEvent<{ text: string; row: HTMLElement }>).detail;
    const title = commitmentDraft(text);
    if (!title || !document.body.classList.contains("mode-chat") ||
        openItems(currentAgenda().items).some(entry => entry.title.toLowerCase() === title.toLowerCase())) return;
    const mode = await transport.modeGet().catch(() => null);
    if (!mode || !await maySuggest("chat", mode.active) || !row.isConnected ||
        !document.body.classList.contains("mode-chat")) return;
    const offer = button(t("agenda.draft"), () => {
      edit(asEntry({ id: crypto.randomUUID(), title, due: null }), savedTitle => {
        offer.remove();
        show(t("agenda.saved", { title: savedTitle }));
        document.getElementById("bubble-input")?.focus();
      });
    });
    offer.className = "agenda-offer";
    row.after(offer);
  });
  window.addEventListener("daily:migrated", (e) => show(t("daily.migrated", (e as CustomEvent).detail)));
  let verified = false;
  const clean = button(t("daily.legacy"), () => {
    if (verified && confirm(t("daily.cleanLegacy"))) clearLegacy();
  });
  clean.disabled = true;
  window.addEventListener("daily:error", () => {
    clean.disabled = true;
    verified = false;
    panel.classList.remove("hidden");
    summary.textContent = t("agenda.storage");
    list.replaceChildren(
      element("p", t("daily.recover")),
      button(t("daily.export"), () => download(readLegacy().items)),
    );
  });
  function download(items: Entry[]) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, items }, null, 2)], { type: "application/json" }),
    );
    const link = element("a");
    link.href = url;
    link.download = "Lumimi-agenda-" + localDay(Date.now()) + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const tools = document.getElementById("daily-data");
  if (tools) {
    const file = element("input");
    file.type = "file";
    file.accept = ".json";
    file.hidden = true;
    file.onchange = async () => {
      try {
        const source = file.files?.[0];
        if (!source || source.size > 8_000_000) throw Error();
        const json = JSON.parse(await source.text());
        if (json.version !== 1 || !Array.isArray(json.items)) throw Error();
        const items = json.items.map(validateEntry);
        if (!confirm(t("daily.importConfirm", { count: items.length }))) return;
        const result = await changeAgenda({ op: "import", items });
        show(t("daily.migrated", { count: result.imported ?? 0, skipped: result.skipped ?? 0, broken: 0 }));
      } catch {
        show(t("daily.invalid"));
      } finally {
        file.value = "";
      }
    };
    tools.append(
      element("p", t(transport.isEmbedded() ? "daily.desktop" : "daily.browser")),
      file,
      button(t("daily.export"), () => download(currentAgenda().items)),
      button(t("daily.import"), () => file.click()),
      clean,
      button(t("daily.erase"), () => {
        if (confirm(t("daily.eraseConfirm"))) void apply({ op: "clear" });
      }),
    );
  }
  watchAgenda((data, due) => {
    verified = localStorage.getItem("lumimi.daily.imported") === "1";
    clean.disabled = !verified;
    draw(data, due);
  });
}
