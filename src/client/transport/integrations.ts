import { isEmbedded } from "./index";

export type Plugin = {
  plugin: string;
  enabled: boolean;
  paused?:boolean;
  tested?:boolean;
  revision?:string;
  skill: boolean;
  endpoint: string | null;
  tools: string[];
};
export type Catalog = { desktop: boolean; plugins: Plugin[] };

/** Pengelolaan plugin hanya dari jendela desktop utama, tanpa jalur HTTP. */
export async function integrations<T = Catalog>(cmd: Record<string, unknown>): Promise<T> {
  if (!isEmbedded()) throw new Error("desktop");
  const host=(window as any).__TAURI__;
  const result = await (host.core?.invoke ?? host.invoke)("assistant_integrations", {cmd});
  if (!result) throw new Error("integration");
  return result;
}

export async function googleWorkspace(cmd:Record<string,unknown>){
  if (!isEmbedded()) throw new Error("desktop");
  const host=(window as any).__TAURI__;
  return (host.core?.invoke ?? host.invoke)("google_workspace",{cmd});
}
