import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ioDouble } from "./test/io-double.ts";
import { readInput, textFrom } from "./text-input.ts";

const bytes = (...values: number[]) => Uint8Array.from(values);
const utf8 = (text: string) => new TextEncoder().encode(text);

/** A fresh folder holding `name` with `content`; returns the file's path. */
async function fileHolding(name: string, content: Uint8Array) {
  const at = path.join(await mkdtemp(path.join(tmpdir(), "copypaste-input-")), name);
  await writeFile(at, content);
  return at;
}

describe("textFrom", () => {
  const TEXT_CASES: Record<string, { input: Uint8Array; text: string | null }> = {
    "plain text": { input: utf8("hello\n"), text: "hello\n" },
    "the empty input": { input: bytes(), text: "" },
    "text in several scripts": { input: utf8("Xin chào 😀 €"), text: "Xin chào 😀 €" },
    "control characters but NUL": { input: utf8("a\u0001\u001b[31m"), text: "a\u0001\u001b[31m" },
    "text after a byte-order mark": { input: bytes(0xef, 0xbb, 0xbf, 0x61), text: "a" },
    "bytes that aren't UTF-8": { input: bytes(0x61, 0xff, 0xfe, 0x62), text: null },
    "a truncated character": { input: bytes(0x61, 0xe2, 0x82), text: null },
    "an encoded surrogate half": { input: bytes(0xed, 0xa0, 0x80), text: null },
    "a NUL": { input: bytes(0x61, 0x00, 0x62), text: null },
  };

  it.each(Object.entries(TEXT_CASES))("reads %s from standard input", async (_case, c) => {
    const { io } = ioDouble({ stdin: c.input });
    if (c.text !== null) return expect(await textFrom(io, undefined)).toBe(c.text);
    await expect(textFrom(io, "-")).rejects.toMatchObject({
      kind: "usage",
      code: "notText",
      message:
        "Standard input isn't text a clip can hold. Save it to a file and attach that with copypaste upload.",
    });
  });

  it.each(Object.entries(TEXT_CASES))("reads %s from a file", async (_case, c) => {
    const at = await fileHolding("input.txt", c.input);
    const { io, written } = ioDouble({ stdin: "never read" });
    if (c.text !== null) expect(await textFrom(io, at)).toBe(c.text);
    else {
      await expect(textFrom(io, at)).rejects.toMatchObject({
        kind: "usage",
        code: "notText",
        message: `${at} isn't text a clip can hold. Attach it with copypaste upload instead.`,
      });
    }
    expect(written.asked).toEqual([]);
  });

  it("reads standard input for no file and for -", async () => {
    expect(await textFrom(ioDouble({ stdin: "in" }).io, undefined)).toBe("in");
    expect(await textFrom(ioDouble({ stdin: "in" }).io, "-")).toBe("in");
  });
});

describe("readInput", () => {
  it("reads a file's bytes as they are", async () => {
    const at = await fileHolding("data.bin", bytes(0, 255, 1));
    expect(await readInput(at)).toEqual(bytes(0, 255, 1));
  });

  it.each([
    ["a file that isn't there", (folder: string) => path.join(folder, "missing.txt")],
    ["a folder", (folder: string) => folder],
  ])("names %s it can't read", async (_case, pathIn) => {
    const at = pathIn(await mkdtemp(path.join(tmpdir(), "copypaste-input-")));
    await expect(readInput(at)).rejects.toMatchObject({
      kind: "usage",
      code: "usage",
      message: `Can't read ${at}.`,
    });
  });

  it("shows a control character in the path as ?", async () => {
    await expect(readInput("bad\u001bname")).rejects.toMatchObject({
      message: "Can't read bad?name.",
    });
  });
});
