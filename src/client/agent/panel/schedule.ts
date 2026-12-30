import { t } from "../../i18n";
import { agendaTime, openItems, watchAgenda, changeAgenda, currentAgenda } from "../../shell/agenda";

/** Hanya tampilkan judul setelah pengguna membuka agenda. Draf belum dikirim. */
export function schedule(root: HTMLElement, field: HTMLTextAreaElement, draft: (text:string)=>void) {
  function button(label:string, click:()=>void) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = click;
    return b;
  }
  const dialog = document.createElement("dialog");
  dialog.className = "wb-integrations";
  dialog.setAttribute("aria-label",t("wb.schedule"));
  const header = document.createElement("header");
  const title = document.createElement("h2");
  title.textContent = t("wb.schedule");
  header.append(title,button(t("wb.int.close"),()=>dialog.close()));
  const body = document.createElement("section");
  const hint = document.createElement("p");
  hint.textContent = t("wb.scheduleHint");
  const create = button(t("wb.scheduleNew"),()=>{
    const text = field.value.trim();
    if (text.length>2000 || /[\r\n]/.test(text)) { alert(t("wb.shortTask")); return; }
    dialog.close();
    window.dispatchEvent(new CustomEvent("daily:pick",{detail:{title:text,due:Date.now()+3600000}}));
  });
  create.className = "wb-int-primary";
  const list = document.createElement("div");
  body.append(hint,create,list);
  dialog.append(header,body);
  root.append(dialog);
  const chip = button(t("wb.schedule"),()=>{
    dialog.showModal();
    show();
  });
  chip.className = "wb-chip wb-int-open";
  function show() {
    list.replaceChildren();
    for (const item of openItems(currentAgenda().items)) {
      if (item.kind !== "reminder" || item.due === null) continue;
      const row = document.createElement("article");
      const text = document.createElement("div");
      const when = document.createElement("p");
      text.textContent = item.title;
      when.textContent = agendaTime(item.due)+" · "+t("daily."+item.recurrence);
      text.append(when);
      row.append(text,button(t("wb.scheduleDraft"),()=>{
        dialog.close();
        if (field.value.trim()!==item.title) draft(item.title);
        else field.focus();
      }),button(t("daily.delete"),()=>{
        if (confirm(t("daily.deleteOne",{title:item.title})))
          void changeAgenda({op:"remove",item}).catch(()=>alert(t("daily.conflict")));
      }));
      list.append(row);
    }
    if (!list.childElementCount) list.textContent=t("wb.noTasks");
  }
  const unsubscribe = watchAgenda((_journal,due)=>{
    const count = due.filter(i=>i.kind==="reminder").length;
    chip.textContent=t("wb.schedule")+(count?" · "+count:"");
    if (dialog.open) show();
  });
  dialog.onclose=()=>list.replaceChildren();
  return {chip,destroy(){unsubscribe();dialog.close();dialog.remove();}};
}
