import { t } from "../../i18n";
import { googlePanel } from "./google";
import { isEmbedded } from "../../transport";
import { integrations, type Catalog, type Plugin } from "../../transport/integrations";

export function allowedNames(raw: string): string[] {
  const tools = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  return tools.length <= 64 && tools.every(v => /^[a-zA-Z0-9_-]{1,64}$/.test(v)) ? tools : [];
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}

export function integrationCenter(root: HTMLElement, draft: (text:string) => void, browser: () => void) {
  const dialog = node("dialog", "", "wb-integrations");
  dialog.setAttribute("aria-label", t("wb.integrations"));
  root.append(dialog);
  const header = node("header");
  const content = node("section");
  const notice = node("p", "", "wb-int-notice");
  notice.role = "status";
  let data: Catalog = {desktop:false, plugins:[]};
  let generation = 0;
  function button(label:string, fn:()=>void, primary=false) {
    const b = node("button", label, primary ? "wb-int-primary" : "");
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function close() { dialog.close(); }
  header.append(node("h2", t("wb.integrations")), button(t("wb.int.close"), close));
  dialog.append(header,content,notice);
  dialog.onclose = () => { if (!dialog.open) { generation++; content.replaceChildren(); } };
  function begin() {
    notice.textContent = "";
    content.replaceChildren();
    content.scrollTop = 0;
  }
  async function run<T>(op:Promise<T>, apply:(value:T)=>void, failed?:()=>void) {
    const epoch = ++generation;
    content.inert = true;
    notice.textContent = t("wb.int.wait");
    try {
      const value = await op;
      if (epoch !== generation || !dialog.open) return;
      notice.textContent = "";
      apply(value);
    } catch (error) {
      if (epoch !== generation || !dialog.open) return;
      if (failed) failed();
      else notice.textContent = t(String(error).includes("unknownFiles")?"int.unknownFiles":"wb.int.failed");
    } finally {
      if (epoch === generation) content.inert = false;
    }
  }
  function row(title:string, note:string, ...actions:HTMLElement[]) {
    const r = node("article");
    const text = node("div");
    text.append(node("strong",title),node("p",note));
    r.append(text,...actions);
    content.append(r);
  }
  function load(list: Catalog) {
    data = list;
    begin();
    row(t("wb.int.web"),t("wb.int.webHint"),button(t("wb.int.open"),()=>{close();browser();}));
    if (data.desktop) row("Windows",t("wb.int.desktop"),button(t("wb.int.try"),()=>{
      close(); draft(t("wb.int.desktopPrompt"));
    }));
    if (!isEmbedded()) { content.append(node("p",t("wb.int.native"))); return; }
    const bar = node("div","","wb-int-buttons");
    bar.append(button(t("wb.int.newSkill"),()=>edit("skill"),true), button(t("wb.int.newServer"),()=>edit("server")));
    content.append(node("h3",t("wb.int.local")),node("p",t("wb.integrationsHint")),bar);
    if (!data.plugins.length) content.append(node("p",t("wb.int.empty")));
    for (const item of data.plugins) {
      const {plugin,enabled,endpoint,skill,revision,paused} = item;
      const actions = [];
      if (skill) actions.push(button(t("wb.int.skill"),()=>{
        void run(integrations<{skill:string}>({op:"read",plugin}), r=>edit("skill",item,r.skill));
      }));
      if (endpoint) {
        actions.push(button("MCP",()=>edit("server",item)));
        actions.push(button(t(paused?"int.retest":"wb.int.test"),()=>{
          if (!confirm(t("wb.int.confirmTest",{endpoint}))) return;
          void run(integrations<{tools:string[]}>({op:"test",plugin,endpoint,revision}), r=>{
            void run(integrations({op:"list"}),list=>{
              load(list);
              notice.textContent = r.tools.length ? t("wb.int.found",{tools:r.tools.join(", ")}) : t("wb.int.noTools");
            });
          },()=>{
            // Baca ulang status tanpa mengulangi permintaan ke server yang gagal.
            void run(integrations({op:"list"}),list=>{
              load(list);
              const paused=list.plugins.some(item=>item.plugin===plugin && item.paused);
              notice.textContent=t(paused?"int.paused":"int.testFailed");
            });
          });
        }));
      }
      if (enabled) actions.push(button(t("wb.int.use"),()=>{
        close(); draft(t(skill ? "wb.int.skillPrompt" : "wb.int.serverPrompt",{plugin}));
      }));
      actions.push(button(t(enabled ? "wb.int.disable" : "wb.int.enable"),()=>{
        if (!enabled && endpoint && (!item.tested || paused)) {
          notice.textContent=t("int.testFirst");
          return;
        }
        if (!enabled && !confirm(t("int.confirm",{plugin,tools:item.tools.join(", ")||"SKILL.md"}))) return;
        void run(integrations({op:"enable",plugin,revision,enabled:!enabled}),load);
      }));
      actions.push(button(t("int.remove"),()=>{
        const files=[skill?"SKILL.md":"",endpoint?"plugin.json":""].filter(Boolean).join(", ");
        if (confirm(t("int.removeConfirm",{plugin,files}))) void run(integrations({op:"remove",plugin,revision}),load);
      }));
      row(plugin, [paused?t("int.paused"):enabled?t("wb.int.on"):t("wb.int.off"),skill?"SKILL.md":"",endpoint,item.tools.join(", ")].filter(Boolean).join(" · "),...actions);
    }
    content.append(node("h3","Google Workspace"),node("p",t("wb.int.google")));
    googlePanel(content);
  }
  function edit(op:"skill"|"server", item?:Plugin, oldSkill="") {
    begin();
    const skill = op==="skill";
    content.append(node("h3",t(skill?"wb.int.skill":"wb.int.server")));
    function field(label:string, input:HTMLTextAreaElement|HTMLInputElement, value:string, hint="") {
      const group=node("label",label);
      input.value=value;
      input.placeholder=hint;
      group.append(input);
      content.append(group);
      return input;
    }
    const id=field(t("wb.int.id"),node("input"),item?.plugin??"",skill?"weekly":"workspace");
    id.disabled=!!item;
    const value=skill
      ? field(t("wb.int.instructions"),node("textarea"),oldSkill,t("wb.int.skillExample"))
      : field(t("wb.int.endpoint"),node("input"),item?.endpoint??"","http://127.0.0.1:9100/mcp");
    const tools=skill?null:field(t("wb.int.tools"),node("textarea"),item?.tools.join(", ")??"","calendar_list, drive_search");
    content.append(node("p",t(skill?"wb.int.skillHint":"wb.int.serverHint")));
    const bar = node("div","","wb-int-buttons");
    if (skill) bar.append(button(t("wb.int.template"),()=>{
      if (!value.value.trim()) value.value=t("wb.int.skillExample");
      value.focus();
    }));
    bar.append(button(t("wb.int.back"),()=>load(data)),button(t("wb.int.save"),()=>{
      const plugin=id.value.trim();
      const names=allowedNames(tools?.value??"");
      const text=value.value.trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(plugin) || !text || new TextEncoder().encode(text).length>32768 ||
          (!skill && (!names.length || !/^http:\/\/127\.0\.0\.1:\d+\/[^\s?#]*$/.test(text)))) {
        notice.textContent=t("wb.int.invalid");
        return;
      }
      const previous=item ? (skill ? oldSkill : {endpoint:item.endpoint,tools:item.tools}) : null;
      const body=skill?{skill:text}:{server:{endpoint:text,tools:names}};
      void run(integrations({op,plugin,previous,...body}),r=>{
        load(r);
        notice.textContent=t("wb.int.saved",{plugin});
      });
    },true));
    content.append(bar);
    (item?value:id).focus();
  }
  return {
    open() {
      dialog.showModal();
      content.inert=false;
      load({desktop:false,plugins:[]});
      if (isEmbedded()) void run(integrations({op:"list"}),load);
    },
    destroy() {generation++;dialog.close();dialog.remove();},
  };
}
