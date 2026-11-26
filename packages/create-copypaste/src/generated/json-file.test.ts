import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";
import { jsonFile } from "./json-file.ts";

/** The text Prettier writes for `text`, as the repository's settings format a JSON file. */
async function prettierJson(text: string): Promise<string> {
  const settings = await resolveConfig(import.meta.filename);
  return format(text, { ...settings, parser: "json" });
}

const long = Array.from({ length: 12 }, (_, at) => `value-number-${at}`);

describe("jsonFile", () => {
  it.each([
    ["an object", { a: 1, b: "two", c: null, d: true }],
    ["a short array of strings on one line", { list: ["vercel", "node"] }],
    ["an array too long for one line", { list: long }],
    ["an array of objects", { crons: [{ path: "/api/cron", schedule: "0 3 * * *" }] }],
    ["nested objects and empty ones", { a: { b: { c: [] }, d: {} } }],
    ["an array that fits only without its key", { "a-much-longer-key-name": long.slice(0, 5) }],
  ])("writes %s as Prettier does", async (_case, value) => {
    const text = jsonFile(value);
    expect(text).toBe(await prettierJson(text));
    expect(JSON.parse(text)).toEqual(value);
  });

  it("refuses an array of arrays, which Prettier fits by rules of its own", () => {
    expect(() => jsonFile({ a: [[1, 2], [3]] })).toThrow("jsonFile prints no arrays of arrays");
  });

  it("leaves out what JSON can't hold", () => {
    expect(jsonFile({ kept: 1, dropped: undefined })).toBe('{\n  "kept": 1\n}\n');
  });
});
