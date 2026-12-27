import { expect, test } from "bun:test";
import { RecentTopics, refine, screenplay } from "../src/client/agent/conversation";
import { liveCapture } from "../src/client/speech/microphone";

test("frasa berulang, variasi, dan batas riwayat", () => {
  const topics = new RecentTopics();
  topics.remember("Sudah minum air?");
  topics.remember("Hari ini cerah.");
  expect(topics.hint()).toBe("");
  expect(topics.duplicate("SUDAH minum air!")).toBe(true);
  topics.remember("Sudah minum kopi?");
  expect(topics.hint()).toContain("sudah minum");
  for (let i = 0; i < 6; ++i) topics.remember("cerita " + i);
  expect(topics.hint()).toBe("");
  topics.clear();
  expect(topics.hint(true)).toBe("");
});

test("sapaan idle duplikat ditahan walau tanda bacanya berbeda", () => {
  const topics = new RecentTopics();
  const spoken = [];
  for (const line of ["Hai!", "Hai.", "Mau istirahat?", "Mau istirahat!", "Ada cerita baru?"]) {
    if (topics.duplicate(line)) continue;
    topics.remember(line);
    spoken.push(line);
  }
  expect(spoken).toEqual(["Hai!", "Mau istirahat?", "Ada cerita baru?"]);
});

test("tag emosi menjadi segmen semantik dan netral saat kapabilitas tidak ada", () => {
  const segments = screenplay("[happy] Hai! [sad] Yah. [unknown] Halo", ["senang"]);
  expect(segments?.map(s => s.actions.emotion)).toEqual(["senang","normal","normal"]);
  expect(segments?.map(s => s.text)).toEqual(["Hai!","Yah.","Halo"]);
  expect(screenplay("[link](url)", [])).toBeNull();
});

test("rewrite satu kali, lewati jawaban spesifik, mati dan gagal", async () => {
  const signal = new AbortController().signal;
  let calls = 0;
  const request = async () => {
    calls++;
    return new Response('data: {"type":"done","ok":true,"reply":"Aku pilih yang biru!"}\n\n');
  };
  const first = "Pertanyaan bagus! Aku pilih yang biru.";
  expect(await refine(first,request,signal,false)).toBe(first);
  expect(await refine("Biru saja.",request,signal,true)).toBe("Biru saja.");
  expect(await refine(first,request,signal,true)).toBe("Aku pilih yang biru!");
  expect(calls).toBe(1);
  expect(await refine(first,async () => { throw Error(); },signal,true)).toBe(first);
  expect(await refine(first,(_,init) => new Promise((_,reject) => {
    init?.signal?.addEventListener("abort", () => reject(Error()));
  }),signal,true,5)).toBe(first);
});

test("interupsi satu kali setelah suara bertahan, transkrip parsial hanya lokal dan serial", async () => {
  for (const route of ["local", "browser", "openai:cloud"]) {
    let stops = 0, calls = 0;
    const tick = liveCapture(route, () => stops++);
    const run = async () => { calls++; };
    tick(0,true,run);
    tick(100,false,run);
    expect(stops).toBe(0);
    for (const now of [200,300,1300,4000]) tick(now,true,run);
    expect(stops).toBe(1);
    expect(calls).toBe(route.startsWith("openai") ? 0 : 1);
  }
});
