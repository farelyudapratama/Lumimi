import { test, expect } from "bun:test";
import { advance, fromWall, missedCount, wallTime } from "../src/client/shell/agenda-time";
import { asEntry, complete, parseAgenda, type Entry } from "../src/client/shell/agenda";

test("kalimat pengingat tanpa judul dan pengulangan harian membuka jalur tinjau",()=>{
  const now = new Date(2026,11,29,9).getTime();
  expect(parseAgenda("Ingetin gw tiap Senin jam 9",now)).toMatchObject({
    kind:"add",weekly:true,title:"",due:new Date(2027,0,4,9).getTime()});
  expect(parseAgenda("Ingetin gw minum setiap hari jam 9",now)).toMatchObject({
    kind:"add",daily:true,title:"minum"});
  expect(parseAgenda("ingatkan jam 9",now)).toEqual({kind:"help"});
});
test("waktu DST hilang maju ke menit valid dan waktu kembar hanya sekali",()=>{
  const zone = "America/New_York";
  const spring = fromWall("2027-03-14T02:30",zone);
  expect(spring.shifted).toBeTrue();
  expect(wallTime(spring.due,zone)).toBe("2027-03-14T03:00");
  expect(fromWall("2027-11-07T01:30",zone).due).toBe(Date.parse("2027-11-07T05:30:00Z"));
  expect(()=>fromWall("2027-02-29T10:00",zone)).toThrow();
});
test("perangkat pindah zona, beberapa hari, terlewat, tunda tidak menggeser jam berikutnya",()=>{
  const zone = "Asia/Jakarta";
  const due = fromWall("2027-01-04T09:00",zone).due;
  const item:Entry = {...asEntry({id:"1",title:"rapat",due}),zone,recurrence:"weekly",days:[1,3],localTime:"09:00"};
  const now = Date.parse("2027-01-18T02:00:01Z");
  expect(missedCount(item,now)).toBe(5);
  const done=complete({...item,recurrence:"none"},now);
  expect(missedCount(done,now)).toBe(0);
  expect(advance(item,now)).toBe(Date.parse("2027-01-20T02:00:00Z"));
  expect(complete({...item,due:due+600000},due+800000).due).toBe(Date.parse("2027-01-06T02:00:00Z"));
});
