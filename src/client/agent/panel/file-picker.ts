import { t } from "../../i18n";
import { integrations } from "../../transport/integrations";

type Results={files:{path:string;bytes:number;source:boolean}[];sourceFound:boolean;truncated:boolean;skipped:number};

export function filePicker(root:HTMLElement,draft:(s:string)=>void) {
  const dialog=document.createElement("dialog");
  dialog.className="wb-integrations";
  const heading=document.createElement("header");
  const title=document.createElement("h2");
  title.textContent=t("wb.tool.find_files");
  const close=document.createElement("button");
  close.type="button";
  close.textContent=t("wb.int.close");
  close.onclick=()=>dialog.close();
  heading.append(title,close);
  const section=document.createElement("section");
  const description=document.createElement("p");
  description.textContent=t("find.help");
  const form=document.createElement("form");
  const query=document.createElement("input");
  query.type="search";
  query.required=true;
  query.minLength=2;
  query.maxLength=100;
  query.placeholder=t("find.name");
  query.setAttribute("aria-label",query.placeholder);
  const submit=document.createElement("button");
  submit.textContent=t("wb.tool.find_files");
  submit.className="wb-int-primary";
  form.append(query,submit);
  const status=document.createElement("p");
  status.role="status";
  const list=document.createElement("div");
  section.append(description,form,status,list);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    list.replaceChildren();
    submit.disabled=true;
    status.textContent=t("wb.int.wait");
    try{
      const result=await integrations<Results>({op:"findFiles",query:query.value.trim()});
      if(!dialog.open)return;
      status.textContent=[
        t("find.count",{count:result.files.length}),
        result.truncated||result.skipped?t("find.partial"):"",
        result.sourceFound?"":t("find.noSource")
      ].filter(Boolean).join(" ");
      for (const item of result.files){
        const row=document.createElement("article");
        const file=document.createElement("div");
        file.textContent=item.path;
        const note=document.createElement("p");
        note.textContent=[item.bytes+" B",item.source?t("find.readOnly"):""].filter(Boolean).join(" · ");
        const select=document.createElement("button");
        select.textContent=t("find.choose");
        select.type="button";
        select.onclick=()=>{
          dialog.close();
          draft(t("find.draft",{path:JSON.stringify(item.path)}));
        };
        file.append(note);
        row.append(file,select);
        list.append(row);
      }
    }catch{
      status.textContent=t("find.error");
    }finally{submit.disabled=false;}
  };
  dialog.append(heading,section);
  dialog.onclose=()=>dialog.remove();
  root.append(dialog);
  dialog.showModal();
  query.focus();
}
