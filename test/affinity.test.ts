import { expect, test } from "bun:test";
import { advanceAffinity, affinityDelta, affinityLevel, affinityStyle, bondNow, bondEmotion, normalizeAffinity } from "../src/client/agent/affinity";

const day=86_400_000, start=day*20000, minute=60000;
const auto=(score=50)=>normalizeAffinity({score,enabled:true,automatic:true});

test("kedekatan bertahan, kehangatan kembali netral dan hari unik membentuk pencapaian",()=>{
  let a=advanceAffinity(auto(70),"makasih",start);
  expect(a.score).toBe(73);
  const later=bondNow(a,start+20*day);
  expect(later.warmth).toBe(50);
  expect(later.trend).toBe(0);
  expect(a.score).toBe(73);
  for (const i of [1,1,9]) a=advanceAffinity(a,"apa kabar",start+i*day);
  expect(a.history?.days).toBe(3);
  expect(a.history?.milestone).toBe(3);
  expect(JSON.stringify(a)).not.toContain("apa kabar");
  expect(advanceAffinity(a,"thanks",start)).toBe(a);
});

test("jeda per jenis, batas satu sesi dan tahap stabil",()=>{
  let a=advanceAffinity(auto(58),"halo",start);
  a=advanceAffinity(a,"makasih",start+1);
  expect(a.score).toBe(61);
  expect(a.history?.level).toBe("neutral");
  a=advanceAffinity(a,"I love you",start+minute);
  expect(a.score).toBe(61);
  a=advanceAffinity(a,"I love you",start+11*minute);
  a=advanceAffinity(a,"I love you",start+22*minute);
  expect(a.score).toBe(67);
  expect(a.history?.level).toBe("warm");
  a=advanceAffinity(a,"I love you",start+33*minute);
  expect(a.score).toBe(73);
});

test("konflik langsung mereda, curhat dan penolakan tidak mengurangi skor",()=>{
  const now=Date.now();
  for(const text of ["aku bodoh banget hari ini","jangan goda aku","dia bilang aku benci kamu","no"]){
    expect(advanceAffinity(auto(),text,now,"attack").score).toBe(50);
  }
  expect(advanceAffinity(auto(),"lo goblok",now,"joke").score).toBe(50);
  expect(advanceAffinity(auto(),"makasih sudah bantu aku",now,"care").score).toBe(52);
  let a=advanceAffinity(auto(95),"I hate you",now);
  expect(bondEmotion(a,"normal")).toBe("sedih");
  expect(bondEmotion(a,"kaget")).toBe("kaget");
  expect(affinityStyle(a,now)).toContain("Jaga batas");
  a=advanceAffinity(a,"I hate you",now+11*minute);
  expect(a.score).toBe(83);
  expect(a.history?.tension).toBe(2);
  a=advanceAffinity(a,"maaf",now+12*minute);
  expect(a.history?.tension).toBe(1);
  a=advanceAffinity(a,"maaf tadi kasar",now+23*minute,"repair");
  expect(a.history?.tension).toBe(0);
  const manual={...a,automatic:false};
  expect(advanceAffinity(manual,"makasih",now+day)).toBe(manual);
});

test("afinitas nonaktif secara default, skor dibatasi dan gaya berani hanya di ujung", () => {
  expect(affinityStyle(normalizeAffinity())).toBe("");
  expect(normalizeAffinity({ score: Infinity }).score).toBe(50);
  expect(normalizeAffinity({ score: -1 }).score).toBe(0);
  expect(normalizeAffinity({ score: 130 }).score).toBe(100);
  expect([20, 21, 39, 40, 60, 61, 79, 80].map(affinityLevel)).toEqual([
    "cold", "distant", "distant", "neutral", "neutral", "warm", "warm", "close",
  ]);
  const style = (score: number, bold: boolean) =>
    affinityStyle(normalizeAffinity({ enabled: true, score, bold }));
  expect(style(20, true)).toContain("menolak ajakan");
  expect(style(20, false)).not.toContain("menolak ajakan");
  expect(style(80, true)).toContain("menggoda");
  expect(style(80, false)).not.toContain("menggoda");
  expect(style(50, true)).toEqual(style(50, false));
});

test("afinitas: penolakan, curhat, pertanyaan dan kutipan tetap netral", () => {
  for (const text of ["berhenti", "nggak mau", "jangan goda aku", "no", "aku benci diriku", "aku gak benci kamu", "dia bilang aku benci kamu", "I love you?", "“aku sayang kamu”"]) {
    expect(affinityDelta(text)).toBe(0);
  }
  expect(affinityDelta("GW sayang lu ❤️")).toBe(6);
  expect(affinityDelta("makasih ya!")).toBe(3);
  expect(affinityDelta("I hate you.")).toBe(-8);
  expect(affinityDelta("lo goblok banget")).toBe(-6);
});
