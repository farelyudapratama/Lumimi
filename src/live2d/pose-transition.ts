/** Campur hasil akhir frame, tanpa mengubah baseline motion atau pemilik
 * parameter. Jika dipotong lagi, titik awalnya hasil campuran terakhir. */
export class PoseTransition {
  private from?: Float32Array;
  private elapsed = 0;
  private duration = 0;

  begin(values: Float32Array, seconds: number) {
    // Klip yang masuk bersama audio tidak boleh memotong waktu transisi
    // dari/ke idle yang masih tersisa.
    const remaining = this.from ? this.duration - this.elapsed : 0;
    this.from = values.slice();
    this.elapsed = 0;
    this.duration = Math.max(remaining, seconds);
  }

  apply(values: Float32Array, dt: number, mouth: number, switches: Set<number>) {
    if (!this.from) return;
    this.elapsed += Math.min(0.05, Math.max(0, dt));
    const t = this.elapsed / this.duration;
    if (t >= 1 || this.from.length !== values.length) {
      this.from = undefined;
      return;
    }
    const weight = t * t * (3 - 2 * t);
    for (let i = 0; i < values.length; i++) {
      if (i === mouth || values[i] === this.from[i]) continue;
      // Sakelar mesh tak punya posisi antara. Tunggu lengan turun sebelum
      // melepasnya, aktifkan segera bila lengan baru mulai naik.
      if (switches.has(i)) {
        if (values[i] < this.from[i] && t < 0.85) values[i] = this.from[i];
      } else {
        values[i] = this.from[i] + weight * (values[i] - this.from[i]);
      }
    }
  }
}
