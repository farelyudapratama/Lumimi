/**
 * animation/motion-registry.ts — Central registry for all motion sources.
 * Parity with js/motion-registry.js (createRegistry).
 */
import type { MotionAsset } from "../../shared/types";
import type { NativeClip } from "../engine/native-clips";
import { summaryForLLM } from "./motion-dsl";
import { packMotions, type PackRig } from "../motion-packs";
import { affinityLevel, bondNow, currentAffinity } from "../agent/affinity";

export interface RegistryEntry extends MotionAsset {
  fromPack?: boolean;
  reaction?: string;
  speech?: string[];
  heartParam?: string;
  source: "builtin" | "native" | "user";
  /** Data playback klip native — diisi registerNativeClips; runtime
   * meneruskannya ke bridge.playNative (grup + index exact). loop = klip
   * Meta.Loop, tidak pernah selesai sendiri di framework. */
  native?: { group: string; index: number; loop?: boolean };
  /** Path file klip native (relatif folder model3.json) — dipakai Motion
   * Studio untuk impor/preview isi klip. */
  file?: string;
}

export class MotionRegistry {
  private byId = new Map<string, RegistryEntry>();
  private cooldownUntil = new Map<string, number>();
  private reactionQueues = new Map<string, RegistryEntry[]>();
  private lastReaction = new Map<string, string>();

  clearModelMotions(): void {
    this.reactionQueues.clear();
    this.lastReaction.clear();
    for (const id of this.byId.keys()) this.remove(id);
  }

  registerPack(hash: string, t: (key: string) => string, reserved: string[] = [], rig?: PackRig) {
    this.reactionQueues.clear();
    for (const [id, entry] of this.byId) if (entry.fromPack) this.remove(id);
    const assets = packMotions(hash, t, rig);
    let count = 0;
    for (const asset of assets) {
      if (!this.has(asset.id) && !reserved.includes(asset.id)) {
        this.register({ ...asset, fromPack: true });
        count++;
      }
    }
    return { matched: assets.length > 0, count };
  }

  /** Hanya koreografi yang ditandai pembuat paket. Utamakan durasi yang
   * cocok dengan suara, lalu rotasi supaya balasan beruntun tidak identik. */
  speechMotion(text: string, emotion: string, seconds: number, now: number): RegistryEntry | undefined {
    const cue = emotion && emotion !== "normal" ? emotion
      : /[?？]["”»)]*$/u.test(text.trim()) ? "question"
      : /[!！]["”»)]*$/u.test(text.trim()) ? "exclaim" : "normal";
    const last = this.lastReaction.get("speech");
    const pool = this.list().filter(a => a.fromPack && a.speech?.includes(cue) &&
      a.aiEnabled !== false && a.id !== last && a.duration <= seconds + 0.12 && this.canPlay(a.id, now));
    const key = `speech:${cue}`;
    const remaining = this.reactionQueues.get(key)?.filter(a => pool.includes(a));
    const queue = remaining?.length ? remaining : pool.sort((a, b) => b.duration - a.duration);
    const next = queue.shift();
    this.reactionQueues.set(key, queue);
    if (next) this.lastReaction.set("speech", next.id);
    else this.lastReaction.delete("speech");
    return next;
  }

  /** Acak satu putaran penuh tanpa pengulangan di batas dua putaran. */
  nextReaction(trigger: string): RegistryEntry | undefined {
    const pool = this.list().filter(a => a.fromPack && a.reaction === trigger);
    if (pool.length < 2) return pool[0];
    const pending = this.reactionQueues.get(trigger)?.filter(a => pool.includes(a));
    const queue = pending?.length ? pending : pool;
    const choices = queue.filter(a => a.id !== this.lastReaction.get(trigger));
    const next = choices[Math.floor(Math.random() * choices.length)] ?? queue[0];
    this.reactionQueues.set(trigger, queue.filter(a => a !== next));
    this.lastReaction.set(trigger, next.id);
    return next;
  }

  register(asset: RegistryEntry, opts?: { overwrite?: boolean }): { ok: boolean; error?: string } {
    if (!asset || typeof asset !== "object" || !(asset as any).id) return { ok: false, error: "asset kosong / tanpa id" };
    const prev = this.byId.get((asset as any).id);
    if (prev && !(opts && opts.overwrite)) {
      if (prev.source !== asset.source) return { ok: false, error: `id "${(asset as any).id}" sudah dipakai entri ${prev.source} ("${(prev as any).name}")` };
    }
    this.byId.set((asset as any).id, { ...asset });
    return { ok: true };
  }

  get(id: string): RegistryEntry | null {
    const asset = this.byId.get(id);
    if (!asset) return null;
    // Baca sekali saat dipilih supaya perubahan afinitas berlaku di klip
    // berikutnya tanpa memuat ulang model atau membaca storage per frame.
    if (asset.fromPack && asset.heartParam) {
      const { value } = currentAffinity();
      const bond = bondNow(value);
      if (!value.enabled || !value.bold || affinityLevel(value.score) !== "close" ||
          (value.automatic && (bond.tension > 0 || bond.level !== "close"))) {
        return { ...asset, tracks: asset.tracks.filter(tr => tr.param !== asset.heartParam) };
      }
    }
    return { ...asset };
  }
  has(id: string): boolean { return this.byId.has(id); }
  remove(id: string, source?: string): boolean {
    const a=this.byId.get(id); if(!a) return false; if(source && a.source!==source) return false;
    this.byId.delete(id); this.cooldownUntil.delete(id); return true;
  }
  list(): RegistryEntry[] { return Array.from(this.byId.values()); }

  search(q: { tags?: string[]; source?: string; emotion?: string }): RegistryEntry[] {
    const want=(q && q.tags)||[]; let out=this.list();
    if(q && q.source) out=out.filter(a=>a.source===q.source);
    if(want.length) out=out.filter(a=> want.every(t=> (a.tags||[]).includes(String(t).toLowerCase())));
    if(q && q.emotion) out=out.filter(a=> ((a as any).emotionCompatibility||{})[q.emotion!]>=0.5);
    return out;
  }

  registerNativeGroups(groups: string[], info?: Record<string, any>): void {
    const meta=info||{};
    for(const g of groups||[]){ if(!g) continue; const m=meta[g]||{}; this.register({ version:1, id:"motion_"+g, name:g, source:"native", type:"motion3", description: m.description||("Motion bawaan model: "+g), tags:m.tags||[], duration:m.duration||2, loop:false, intensity:{min:0.3,max:1.0,default:0.8} as any, emotionCompatibility:m.emotionCompatibility||{}, cooldown:0, priority:90, aiEnabled:true, requires:[], tracks:[] } as any, {overwrite:true}); }
  }

  /** Daftarkan klip native PER-KLIP (menggantikan registerNativeGroups di
   * app.js): tiap .motion3.json jadi entri terpisah dengan data playback
   * {group,index} — klip di grup multi-klip dan grup "" kini bisa dimainkan.
   * Entri native model lama dibuang dulu supaya re-init antar model idempoten. */
  registerNativeClips(clips: NativeClip[], tagsByClip?: Record<string, string[]>): number {
    for(const [id,a] of Array.from(this.byId)) if(a.source==="native") this.byId.delete(id);
    let n=0;
    for(const c of clips||[]){
      if(!c || !c.id || typeof c.group !== "string" || !(c.index >= 0)) continue;
      const nat: { group: string; index: number; loop?: boolean } = { group:c.group, index:c.index };
      if(c.loop) nat.loop = true;
      const entry: any = { version:1, id:c.id, name:c.name||c.id, source:"native", type:"motion3", description:"Motion bawaan model: "+(c.name||c.id), tags:(tagsByClip&&tagsByClip[c.name])||[], duration:c.duration||2, loop:false, intensity:{min:0.3,max:1.0,default:0.8}, emotionCompatibility:{}, cooldown:0, priority:90, aiEnabled:true, requires:[], tracks:[], native:nat };
      if(c.file) entry.file = c.file;
      this.register(entry, {overwrite:true});
      n++;
    }
    return n;
  }

  replaceUserMotions(assets: MotionAsset[]): number {
    for(const [id,a] of Array.from(this.byId)) if(a.source==="user") this.byId.delete(id);
    let n=0; for(const a of assets||[]) if(this.register({...a, source:"user"} as any,{overwrite:true}).ok) n++; return n;
  }

  catalogForLLM(): ReturnType<typeof summaryForLLM>[] {
    return this.list().filter(a=> (a as any).aiEnabled!==false).map(a=> summaryForLLM(a as any));
  }

  canPlay(id: string, now?: number): boolean {
    const a=this.byId.get(id); if(!a) return false; const until=this.cooldownUntil.get(id)||0; return now==null || now>=until;
  }
  markPlayed(id: string, now: number): void {
    const a=this.byId.get(id); if(!a||!a.cooldown) return; this.cooldownUntil.set(id,(now||0)+a.cooldown);
  }

  // Factory facade so the proven engine (static/js/app.js) can keep calling
  // MotionRegistry.createRegistry() exactly as it did with the legacy UMD module.
  static createRegistry(): MotionRegistry {
    return new MotionRegistry();
  }
}
