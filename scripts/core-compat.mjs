// Permukaan API minimum Framework 5-r.5; jangan menerima Core legacy 5.x.
export function isCompatibleCubismCore(source) {
  return source.length >= 100_000 &&
    source.includes("MocVersion_53") &&
    source.includes("csmGetRenderOrders") &&
    source.includes("GetDrawableMultiplyColors");
}
