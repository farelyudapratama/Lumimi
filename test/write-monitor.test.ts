import { expect, test } from "bun:test";
import { WriteMonitor } from "../src/client/shell/write-monitor";

function sample(key: string, bytes: number) {
  return { rows: [{key,name:"Lumimi",bytes}], missing:0, logical:true };
}
test("jeda hanya sesudah dua jendela idle berturut-turut dan dapat dilanjutkan", () => {
  const m = new WriteMonitor();
  for (let i=0; i<=60; i++) {
    m.record(i*30000,sample("1",i*20000),true);
    if (i===30) {
      expect(m.paused).toBeFalse();
      expect(m.rate).toBe(57600000);
    }
  }
  expect(m.paused).toBeTrue();
  expect(m.total).toBe(1200000);
  m.resume();
  expect(m.paused).toBeFalse();
  expect(m.rate).toBeNull();
});
test("PID baru, tidur panjang dan pekerjaan aktif tidak dihitung ganda atau memicu jeda", () => {
  const m = new WriteMonitor();
  m.record(0,sample("1-a",50),true);
  m.record(30000,sample("1-b",2000000),true);
  expect(m.total).toBe(0);
  expect(m.missed).toBe(1);
  for (let i=2; i<=70; i++) m.record(i*30000,sample("1-b",i*2000000),false);
  m.record(9000000,sample("1-b",500000000),true);
  expect(m.paused).toBeFalse();
  expect(m.rate).toBeNull();
  expect(m.total).toBe(138000000);
});
