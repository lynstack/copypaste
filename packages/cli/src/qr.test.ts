import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import { qrCode } from "./qr.ts";

/** Each character of the code, as the light (false) or dark (true) modules above and below. */
const HALVES: Record<string, [boolean, boolean]> = {
  "█": [false, false],
  "▀": [false, true],
  "▄": [true, false],
  " ": [true, true],
};

/** The modules `code` draws, row by row: two rows a line, a last odd row's lower half dropped. */
function modulesOf(code: string, size: number): boolean[][] {
  const rows: boolean[][] = [];
  for (const line of code.trimEnd().split("\n")) {
    const halves = Array.from(line, (char): [boolean, boolean] => HALVES[char] ?? [false, false]);
    rows.push(
      halves.map(([upper]) => upper),
      halves.map(([, lower]) => lower),
    );
  }
  return rows.slice(0, size);
}

describe("qrCode", () => {
  it.each(["https://copy.example/my-clip", "http://localhost:3000/paste/a-b-c-1234"])(
    "draws the QR code of %s, with a quiet zone of two modules",
    (url) => {
      const code = qrCode(url);
      expect(code.endsWith("\n")).toBe(true);
      expect([...code.replaceAll("\n", "")].every((char) => char in HALVES)).toBe(true);
      const { data, size } = encode(url, { border: 2 });
      expect(modulesOf(code, size)).toEqual(data);
      expect(data[0]?.every((dark) => !dark)).toBe(true);
      expect(data[1]?.every((dark) => !dark)).toBe(true);
    },
  );
});
