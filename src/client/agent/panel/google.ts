import { t } from "../../i18n";
import { googleWorkspace } from "../../transport/integrations";
import { isEmbedded } from "../../transport";

/** Hanya perintah navigasi utuh. Jangan meneruskan isi pesan ke API Google. */
export function isGoogleRequest(text:string) {
  return /^(?:(?:buka|kelola|hubungkan|sambungkan|lihat|cek|open|manage|connect|check)(?: (?:akun|integrasi|my|to))? (?:google(?: workspace| calendar| drive)?|kalender google|gmail)|\/google)\s*[.!?]?$/i.test(text.trim());
}

export function googleRequest(text:string) {
  if (!isGoogleRequest(text)) return null;
  if (!isEmbedded()) return t("google.desktop");
  const dialog=document.createElement("dialog");
  dialog.className="wb-integrations";
  dialog.setAttribute("aria-label",t("google.manage"));
  const header=document.createElement("header");
  const title=document.createElement("h2");
  title.textContent="Google Workspace";
  const close=document.createElement("button");
  close.textContent=t("wb.int.close");
  close.type="button";
  close.onclick=()=>dialog.close();
  header.append(title,close);
  const body=document.createElement("section");
  const note=document.createElement("p");
  note.textContent=t("wb.int.google");
  body.append(note);
  googlePanel(body);
  dialog.append(header,body);
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return t("google.private");
}

const services = ["calendar","inbox","send","drive"] as const;
export function googleRows(items: unknown) {
  if (!Array.isArray(items)) return [];
  return items.slice(0,10).map(row=>{
    if (Array.isArray(row?.headers))
      return row.headers.map((h:any)=>String(h?.value??"")).join(" · ");
    return [row?.start?.dateTime || row?.start?.date || row?.modifiedTime,row?.summary || row?.name || row?.id].filter(Boolean).join(" · ");
  });
}

/** Data Google ditampilkan sebagai teks lokal. Tidak dikirim ke prompt atau Stream. */
export function googlePanel(host: HTMLElement) {
  const root=document.createElement("article");
  host.append(root);
  const view=document.createElement("div");
  const feedback=document.createElement("p");
  feedback.role="status";
  const controls=document.createElement("div");
  const entries=document.createElement("ol");
  view.append(controls,feedback,entries);
  root.append(view);
  function button(key:string,click:()=>void){
    const b=document.createElement("button");
    b.type="button";
    b.textContent=t(key);
    b.onclick=click;
    controls.append(b);
    return b;
  }
  function field(key:string,type:string){
    const label=document.createElement("label");
    label.append(t(key));
    const input=document.createElement("input");
    input.type=type;
    input.autocomplete="off";
    label.append(input);
    controls.append(label);
    return input;
  }
  async function call(cmd:Record<string,unknown>,apply:(data:any)=>void){
    if (controls.inert) return;
    feedback.textContent=t(cmd.op==="connect"?"google.wait":"wb.int.wait");
    controls.inert=true;
    entries.replaceChildren();
    try {
      const data=await googleWorkspace(cmd);
      if(!root.isConnected)return;
      feedback.textContent="";
      apply(data);
    }catch(e){
      const code=String(e);
      feedback.textContent=t("google."+(
        ["busy","expired","vault","scope","message","client","denied","callback","uncertain","network","browser"].includes(code)
          ? code : "failed"));
    }finally{controls.inert=false;}
  }
  function render(account:{email?:string;grants?:string[]}) {
    controls.replaceChildren();
    if (!account.email) {
      const client=field("google.id","text");
      const secret=field("google.secret","password");
      const check=services.map(s=>[s,field("google."+s,"checkbox")] as const);
      button("google.connect",()=>{
        const grants=check.filter(([,v])=>v.checked).map(([k])=>k);
        if(!grants.length){feedback.textContent=t("google.scope");return;}
        const cmd={op:"connect",client:client.value.trim(),secret:secret.value,grants};
        secret.value="";
        void call(cmd,r=>{
          render(r);
          if (r.grants.length!==grants.length) feedback.textContent=t("google.partial");
        });
      });
      return;
    }
    const email=account.email;
    const name=document.createElement("strong");
    name.textContent=email;
    controls.append(name,document.createElement("br"));
    for(const op of services) {
      if(!account.grants?.includes(op))continue;
      if(op==="send"){
        button("google.send",()=>{
          controls.replaceChildren(name);
          entries.replaceChildren();
          const to=field("google.to","email");
          const subject=field("google.subject","text");
          const body=document.createElement("textarea");
          body.setAttribute("aria-label",t("google.body"));
          body.placeholder=t("google.body");
          controls.append(body);
          button("wb.int.back",()=>render(account));
          const send=button("google.review",()=>{
            void call({op,email,to:to.value,subject:subject.value,body:body.value},r=>{
              render(account);
              feedback.textContent=t("google.sent",{id:r.sent});
            });
          });
          send.classList.add("wb-int-primary");
        });
      }else button("google."+op,()=>{
        void call({op,email},r=>{
          const rows=googleRows(r.items);
          if(!rows.length)feedback.textContent=t("google.empty");
          for(const text of rows){
            const li=document.createElement("li");
            li.textContent=text;
            entries.append(li);
          }
        });
      });
    }
    button("google.revoke",()=>{
      if(confirm(t("google.confirm",{email})))void call({op:"revoke",email},r=>{
        render({});
        feedback.textContent=t(r.revoked?"google.revoked":"google.remote");
      });
    });
  }
  button("google.manage",()=>{void call({op:"status"},render);});
}
