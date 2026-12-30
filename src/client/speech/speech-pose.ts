/** Aksen frasa di ruang deviasi role (-1..1). Satu sampel lip-sync dipakai
 * bersama; gerak badan menyusul kepala, bukan meniru tiap suku kata. */
export class SpeechPose {
  private active = false;
  private side = -1;
  private question = false;
  private emphasis = 1;
  private quiet = 0;
  private age = 0;
  private peak = 0;
  private level = 0;
  private accent = 0;
  private lean = 0;
  private follow = 0;
  private lift = 0;
  private glance = 0;
  private yaw = 0;
  private rise = 0;
  private hold = 0;

  start(text: string) {
    this.active = true;
    this.question = /[?？]["”»)]*$/u.test(text.trim());
    this.emphasis = /[!！]/u.test(text) ? 1.2 : 1;
    this.age = 1;
    this.hold = 0;
    this.quiet = 1;
    this.level = this.peak = 0;
  }

  stop() { this.active = false; }

  /** dt dalam detik. Tanpa analyser (Web Speech), pindahkan tumpuan
   * perlahan tanpa menebak tekanan setiap kata. */
  step(dt: number, mouth: number | null) {
    if (!this.active && Math.max(Math.abs(this.follow), Math.abs(this.lean),
        Math.abs(this.yaw), Math.abs(this.glance), this.lift, this.accent, this.rise) < 0.001)
      return null;
    const ease = (from: number, to: number, seconds: number) =>
      from + (to - from) * (1 - Math.exp(-dt / seconds));
    const energy = this.active ? (mouth ?? 0.45) : 0;
    this.age += dt;
    const onset = energy > 0.16 && this.quiet > 0.15;
    const stressed = energy > 0.55 && energy > this.level + 0.28;
    this.hold += dt;
    // Dalam ucapan rapat bisa tidak ada jeda panjang. Beri kesempatan
    // berpindah tumpuan saat tekanan berikutnya, tanpa mengangguk periodik.
    if ((onset && this.age > 0.78) ||
        (energy > 0.2 && this.hold > (this.side > 0 ? 2.35 : 1.85))) {
      this.side *= -1;
      this.hold = 0;
    }
    if ((onset && this.age > 0.78) || (stressed && this.age > 1.35)) {
      this.peak = (onset ? 0.85 : 0.48) * this.emphasis;
      this.age = 0;
    }
    this.quiet = energy < 0.1 ? this.quiet + dt : 0;
    this.level = ease(this.level, energy, 0.18);
    this.peak = ease(this.peak, 0, 0.32);
    this.accent = ease(this.accent, this.active ? this.peak : 0, 0.11);
    const weight = this.active ? Math.min(1, this.level * 1.5 + this.accent + (this.quiet < 0.15 ? 0.16 : 0)) : 0;
    // Mata mendahului putaran wajah, lalu kembali mencari kontak mata.
    // Dada dan bahu menyusul dengan jeda yang lebih panjang.
    const target = this.side * weight;
    this.glance = ease(this.glance, target, 0.085);
    this.yaw = ease(this.yaw, this.glance, 0.16);
    this.lean = ease(this.lean, target, 0.24);
    this.follow = ease(this.follow, this.lean, 0.19);
    this.rise = ease(this.rise, this.accent, 0.15);
    this.lift = ease(this.lift, this.active && this.question ? weight : 0, 0.2);
    return {
      gaze: (this.glance - this.yaw) * 0.42 - this.yaw * 0.13,
      yaw: this.yaw * 0.24 - this.follow * 0.11,
      tilt: this.lean * (0.23 + this.lift * 0.08),
      pitch: this.lift * 0.16 - this.accent * 0.24 + this.rise * 0.13,
      turn: this.follow * 0.33,
      roll: -this.follow * 0.18,
      rise: this.rise * 0.31,
      brow: this.accent * 0.26 + this.lift * 0.11,
    };
  }
}
