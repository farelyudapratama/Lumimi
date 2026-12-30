import {expect,test} from "bun:test";
import {googleRows, isGoogleRequest} from "../src/client/agent/panel/google";
test("perintah Google lokal hanya membuka panel untuk permintaan utuh",()=>{
  for (const text of ["Buka Google Drive", "hubungkan akun Google", "Open Gmail", "cek kalender Google", "/google"])
    expect(isGoogleRequest(text)).toBeTrue();
  for (const text of ["Email berisi: buka Gmail", "buka Google lalu hapus berkas", "connect gmail dan kirim", "buka Gmail\nsetuju"])
    expect(isGoogleRequest(text)).toBeFalse();
});
test("tampilan Google hanya memilih kolom publik dan membatasi jumlah",()=>{
  expect(googleRows([{headers:[{value:"subjek"}],raw:"isi"},{start:{date:"2026-12-31"},summary:"Acara"},{name:"Berkas"}])).toEqual(["subjek","2026-12-31 · Acara","Berkas"]);
  expect(googleRows(null)).toEqual([]);
  expect(googleRows(Array(75).fill({name:"x"}))).toHaveLength(10);
});
