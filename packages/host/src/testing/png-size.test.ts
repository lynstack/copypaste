import { expect, it } from "vitest";
import { pngSize } from "./png-size";

const header = (width: number, height: number) => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47], 0);
  const view = new DataView(png.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return png;
};

it("reads a PNG's width and height from its header", () => {
  expect(pngSize(header(192, 96))).toBe("192x96");
});

it("refuses bytes that aren't a PNG", () => {
  expect(() => pngSize(new TextEncoder().encode("GIF89a and more bytes past it"))).toThrow(
    "Not a PNG",
  );
});
