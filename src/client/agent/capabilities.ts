import { t } from "../i18n";
import { workerStatus } from "./worker-status";
import type { AssistantStatus } from "./panel/api";

export function capabilities(st: AssistantStatus | null, detail = false) {
  const host = st?.environment;
  if (!st || !host) return t("cap.unknown");
  const groups = new Map<string,string[]>();
  for (const tool of st.tools || []) {
    const state = tool.availability || "unknown";
    const names = groups.get(state) || [];
    names.push(tool.name);
    groups.set(state,names);
  }
  const lines = [
    `Lumimi ${host.version} · ${host.os} ${host.arch} · ${host.mode}`,
    t("cap.grants", {count:st.allowlist?.length ?? 0}),
  ];
  for (const [state,names] of groups) {
    lines.push(t("cap."+state) + " · " + (detail ? names.join(", ") : names.length));
  }
  return lines.join("\n");
}

export function isCapabilityRequest(text:string) {
  return /^(?:(?:lumimi[, ]+)?(?:kamu|lu|lo|kau) bisa apa(?: (?:aja|saja))?(?: sekarang)?|apa kemampuanmu|what can you do(?: now)?|\/capabilities)\s*[?.!]?$/i.test(text.trim());
}

export async function capabilityRequest(text:string) {
  if (!isCapabilityRequest(text)) return null;
  return capabilities(await workerStatus.refresh(), true);
}
