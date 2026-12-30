import { describe, expect, test } from "bun:test";
import { agendaItems, calendarDraft, parseAgenda } from "../src/client/shell/agenda";

test("draf Calendar mengirim satu waktu UTC dan judul sebagai teks", () => {
  const title = "Rapat &add=lain #minggu";
  const url = new URL(calendarDraft(title, Date.UTC(2026,11,31,23,45)));
  expect(url.origin).toBe("https://calendar.google.com");
  expect(url.searchParams.get("text")).toBe(title);
  expect(url.searchParams.has("add")).toBe(false);
  expect(url.searchParams.get("dates")).toBe("20261231T234500Z/20270101T001500Z");
});

const now = new Date(2026, 11, 31, 14, 5).getTime();
const parse = (text: string) => parseAgenda(text, now);

describe("Agenda lokal", () => {
  test("perintah ringkas dan kedua bahasa", () => {
    expect(parse("Catat beli kopi")).toEqual({ kind: "add", title: "beli kopi", due: null });
    expect(parse("Note: buy milk")).toEqual({ kind: "add", title: "buy milk", due: null });
    expect(parse("cek agenda?")).toEqual({ kind: "list" });
    expect(parse("focus 25 min")).toMatchObject({ kind: "add", due: now + 1_500_000 });
    expect(parse("fokus")).toEqual(parse("Fokus 25 menit"));
    expect(parse("timer 30 detik")).toMatchObject({ kind: "add", due: now + 30_000 });
  });

  test("waktu relatif bisa di depan maupun belakang judul", () => {
    for (const line of ["ingetin gue minum 10 menit lagi", "tolong ingatkan dalam 10 menit untuk minum",
      "remind me to minum in 10 minutes"]) {
      expect(parse(line)).toEqual({ kind: "add", title: "minum", due: now + 600_000 });
    }
  });

  test("jam lokal, pergantian hari dan tahun", () => {
    expect(parse("ingetin gw rapat jam 7 malam")).toMatchObject({ title: "rapat", due: new Date(2026, 11, 31, 19).getTime() });
    expect(parse("ingatkan besok jam 15.30 rapat")).toMatchObject({ title: "rapat", due: new Date(2027, 0, 1, 15, 30).getTime() });
    expect(parse("ingatkan rapat jam 15.30 besok")).toEqual(parse("ingatkan besok jam 15.30 rapat"));
    expect(parse("Remind me at 8 am to call")).toMatchObject({ title: "call", due: new Date(2027, 0, 1, 8).getTime() });
  });

  test("hari tertentu memakai waktu lokal dan minggu berikutnya bila jam sudah lewat", () => {
    expect(parse("ingatkan rapat setiap Senin jam 9.30")).toMatchObject({
      title: "rapat", weekly: true, due: new Date(2027, 0, 4, 9, 30).getTime(),
    });
    expect(parse("remind me on Thursday at 1 am to call")).toMatchObject({
      title: "call", weekly: false, due: new Date(2027, 0, 7, 1).getTime(),
    });
    expect(parse("ingatkan Minggu jam 9 olahraga")).toMatchObject({weekday: 0, weekly: false});
    for (const line of ["ingatkan rapat Senin dan Rabu jam 9", "ingatkan rapat minggu depan jam 8",
      "ingatkan rapat besok jam 8 Jumat"]) expect(parse(line)).toEqual({kind:"help"});
  });

  test("tanggal lengkap memakai kalender lokal, tanpa melimpahkan tanggal rusak", () => {
    for (const line of ["ingatkan rapat tanggal 2028-02-29 jam 9", "remind me on 2028-02-29 at 9 am to rapat"])
      expect(parse(line)).toMatchObject({title:"rapat", due:new Date(2028, 1, 29, 9).getTime()});
    for (const day of ["2027-02-29", "2026-12-31", "03/04", "2027-02-03 besok", "Senin 2027-01-04"])
      expect(parse(`ingatkan rapat ${day} jam 9`)).toEqual({kind:"help"});
  });

  test("waktu ambigu tidak membuat pengingat palsu", () => {
    for (const line of ["ingatkan minum", "ingatkan jam 24 makan", "ingatkan makan jam 7:5",
      "ingatkan jam 12:65 lari", "ingetin gue 0 menit lagi minum", "ingatkan 1 jam 5 menit tidur",
      "ingatkan setiap jam 8 makan", "ingatkan jam 7", "ingatkan lusa jam 8 beli susu"]) {
      expect(parse(line)).toEqual({ kind: "help" });
    }
  });

  test("kalimat biasa tetap masuk chat", () => {
    for (const line of ["gimana caranya fokus 25 menit?", "catatan kemarin ada di mana?", "aku mau tidur 1 jam", "notebook baru"])
      expect(parse(line)).toBeNull();
  });

  test("urus tenggat terdekat dulu, abaikan entri rusak dan data milik aplikasi lain", () => {
    const data: Record<string, string> = {
      "lumimi.agenda.v1.a": JSON.stringify({ id: "a", title: "catatan", due: null }),
      "lumimi.agenda.v1.b": JSON.stringify({ id: "b", title: "nanti", due: now + 10 }),
      "lumimi.agenda.v1.c": JSON.stringify({ id: "c", title: "dulu", due: now }),
      "lumimi.agenda.v1.d": "rusak",
      "lumimi.agenda.v1.e": JSON.stringify({ id: "c", title: "duplikat", due: now }),
      "l2d.lang": "en",
    };
    const store = { length: Object.keys(data).length, key: (i: number) => Object.keys(data)[i],
      getItem: (key: string) => data[key] } as Storage;
    expect(agendaItems(store).map(item => item.id)).toEqual(["c", "b", "a"]);
  });
});
