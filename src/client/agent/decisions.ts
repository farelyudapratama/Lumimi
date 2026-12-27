import { transport } from "../transport";
import { decisionCommand } from "../transport/daily";

type Advice = { tone?: string; intent?: string; greet?: string; pick?: string; model?: string; bond?:string };
export async function advise(kind: "chat" | "greet" | "memory" | "repeat", data: Record<string, unknown>) {
  if (!transport.isEmbedded() || (window as any).__modeRuntime?.active === "assistant") return null;
  try {
    const result = await decisionCommand<Advice | null>(kind, data);
    if (result?.model) window.dispatchEvent(new CustomEvent("decision:used", { detail: { kind, model: result.model } }));
    return result;
  } catch { return {}; }
}

export function toneHint(tone?: string) {
  return tone === "warm" ? "\nTanggapi dengan empati dan dukungan yang wajar.\n"
    : tone === "light" ? "\nGunakan nada ringan dan ceria.\n"
    : tone === "plain" ? "\nJawab langsung dengan nada netral.\n" : "";
}

let lastGreeting = 0;
export async function greetingAdvice(source: "chat" | "pet", event: string) {
  const result = await advise("greet", {
    source, text: event.startsWith("mood:") ? "mood" : event,
    hour: new Date().getHours(), recent: Date.now() - lastGreeting < 300000,
  });
  if (result?.greet === "quiet") return null;
  if (result?.greet) lastGreeting = Date.now();
  return result?.greet === "warm" ? "\nSapa hangat tanpa bertanya.\n"
    : result?.greet === "ask" ? "\nAjukan satu pertanyaan ringan.\n" : "";
}
