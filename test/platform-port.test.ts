import { describe, expect, test } from "bun:test";
import { isCompatibleCubismCore } from "../scripts/core-compat.mjs";

describe("validasi unduhan Core", () => {
  const padding = "x".repeat(100_000);
  test("Core 5.x atau response HTML tidak diterima walau besar", () => {
    expect(isCompatibleCubismCore(padding + "MocVersion_50 csmGetDrawableMultiplyColors")).toBe(false);
    expect(isCompatibleCubismCore("<html>" + padding + "</html>")).toBe(false);
  });
  test("moc v6 saja tidak cukup tanpa API renderer", () => {
    expect(isCompatibleCubismCore(padding + "MocVersion_53 csmGetDrawableMultiplyColors")).toBe(false);
  });
  test("permukaan API minimum terpenuhi", () => {
    expect(isCompatibleCubismCore(padding + "MocVersion_53 csmGetRenderOrders csmGetDrawableMultiplyColors")).toBe(true);
  });
});
