/**
 * client/i18n-entry — entrypoint bundle TERPISAH → static/js/i18n.js.
 *
 * Dipakai static/pet.html yang tidak memuat bundle.js penuh (pet tidak butuh
 * MotionRuntime/brain). self-executing: init() langsung menyweep DOM pet.
 * index.html TIDAK memuat file ini — i18n sudah ikut di dalam bundle.js.
 *
 * Ekspos window.__i18n = { t, getLang, setLang, ... } — kontrak yang sama
 * dengan bundle.js (bundle-entry.ts): driver pet memanggil window.__i18n.t()
 * saat runtime. Dulu entry ini hanya init() tanpa ekspos runtime — SEMUA
 * t() di pet.html selalu mengembalikan kunci mentah (i18n pet mati senyap).
 */
import * as i18n from "./i18n/index";
import { agendaCommand } from "./transport/daily";

if (typeof window !== "undefined") {
  i18n.init();
  window.__i18n = i18n;
  const capture = document.querySelector<HTMLFormElement>("#capture");
  if (capture) {
    const note = capture.querySelector("input")!;
    const save = capture.querySelector("button")!;
    const close = () => (window as any).__TAURI__.window.getCurrentWindow().destroy();
    note.focus();
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !save.disabled) void close();
    });
    capture.onsubmit = async (event) => {
      event.preventDefault();
      const title = note.value.trim();
      if (!title || save.disabled) return;
      save.disabled = true;
      try {
        await agendaCommand({
          op: "save",
          item: {
            id: crypto.randomUUID(),
            title,
            kind: "note",
            due: null,
            recurrence: "none",
            state: "open",
            revision: 0,
          },
        });
        note.value = "";
        await close();
      } catch {
        capture.querySelector("output")!.textContent = i18n.t("agenda.storage");
        save.disabled = false;
        note.focus();
      }
    };
  }
}
