import profile from "../client/motion-packs/deepseekchan.json";

// Rig ini hanya punya gambar punggung tangan. Cerminkan jari beserta
// pangkalnya pada sumbu lokal dari pergelangan ke buku jari, tanpa manset.
export function palmPreview(hash: string, ids: string[], vertices: Float32Array[]) {
  if (hash !== profile.mocSha256) return null;
  const spec = profile.palm;
  const indices = [spec.base, ...spec.fingers].map(id => ids.indexOf(id));
  if (indices.some(i => i < 0)) return null;
  const saved = indices.map(i => new Float32Array(vertices[i].length));
  const motions = new Set(spec.clips.map(clip => `${profile.prefix}_${clip}`));
  const mid = (p: Float32Array, pair: number[], axis: number) =>
    (p[pair[0] * 2 + axis] + p[pair[1] * 2 + axis]) / 2;
  return {
    param: spec.switch,
    matches: (id?: string) => !!id && motions.has(id),
    draw(drawModel: () => void) {
      const p = vertices[indices[0]];
      const x = mid(p, spec.wrist, 0), y = mid(p, spec.wrist, 1);
      const dx = mid(p, spec.knuckles, 0) - x, dy = mid(p, spec.knuckles, 1) - y;
      const len2 = dx * dx + dy * dy;
      if (!(len2 > 1e-12)) return drawModel();
      const a = (dx * dx - dy * dy) / len2, b = 2 * dx * dy / len2;
      for (let j = 0; j < indices.length; j++) {
        const v = vertices[indices[j]];
        saved[j].set(v);
        for (let i = 0; i < v.length; i += 2) {
          const u = v[i] - x, w = v[i + 1] - y;
          v[i] = x + a * u + b * w;
          v[i + 1] = y + b * u - a * w;
        }
      }
      try { drawModel(); }
      finally {
        for (let j = 0; j < indices.length; j++) vertices[indices[j]].set(saved[j]);
      }
    },
  };
}
