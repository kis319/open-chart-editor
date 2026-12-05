import { describe, expect, it } from "vitest";
import { parseNoteSkin } from "./noteSkins";

describe("parseNoteSkin", () => {
  it("既知のスキンはそのまま", () => {
    expect(parseNoteSkin("simple")).toBe("simple");
    expect(parseNoteSkin("outline")).toBe("outline");
  });
  it("未知の値や未保存はネオン", () => {
    expect(parseNoteSkin("unknown")).toBe("neon");
    expect(parseNoteSkin(null)).toBe("neon");
  });
});

describe("recolorPixels", () => {
  it("changes the hue of colored pixels and keeps white highlights and transparency", async () => {
    const { recolorPixels } = await import("./noteSkins");
    const data = new Uint8ClampedArray([
      239, 111, 156, 255, // ピンク
      255, 255, 255, 200, // 白いハイライト
      0, 0, 0, 0, // 透明
    ]);
    recolorPixels(data, "#4c8dff");
    expect(data[2]).toBeGreaterThan(data[0]); // 青っぽくなる
    expect([data[4], data[5], data[6], data[7]]).toEqual([255, 255, 255, 200]);
    expect(data[11]).toBe(0);
  });
});
