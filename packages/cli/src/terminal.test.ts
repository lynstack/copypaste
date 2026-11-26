import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { askHidden, forTerminal, printable, saysYes, stdoutWriter } from "./terminal.ts";

/** A terminal's input a test types into, which records its raw mode and whether it reads. */
function fakeInput() {
  const input = Object.assign(new EventEmitter(), {
    raw: [] as boolean[],
    reading: false,
    setRawMode(raw: boolean) {
      input.raw.push(raw);
    },
    resume() {
      input.reading = true;
    },
    pause() {
      input.reading = false;
    },
  });
  return input;
}

describe("askHidden", () => {
  it("reads a line without echoing it, taking back characters, and restores the terminal", async () => {
    const input = fakeInput();
    let shown = "";
    const asking = askHidden(input, { write: (text) => (shown += text) }, "Passphrase: ");
    expect(input.reading).toBe(true);
    input.emit("data", "sex");
    input.emit("data", Buffer.from("\u007fcret\r"));
    expect(await asking).toBe("secret");
    expect(shown).toBe("Passphrase: \n");
    expect(input.raw).toEqual([true, false]);
    expect(input.reading).toBe(false);
    expect(input.listenerCount("data")).toBe(0);
  });

  it("rejects on Ctrl-C, restoring the terminal", async () => {
    const input = fakeInput();
    const asking = askHidden(input, { write: () => {} }, "Passphrase: ");
    input.emit("data", "ab\u0003");
    await expect(asking).rejects.toMatchObject({ kind: "cancelled", message: "Cancelled." });
    expect(input.raw).toEqual([true, false]);
  });
});

describe("saysYes", () => {
  it.each([
    ["y", true],
    ["YES", true],
    [" yes\n", true],
    ["", false],
    ["n", false],
    ["yeah", false],
  ])("takes %j as %s", (answer, yes) => {
    expect(saysYes(answer)).toBe(yes);
  });
});

describe("printable", () => {
  it("shows control characters as ?, and the rest as it is", () => {
    expect(printable("a\u001b[2Jb\u007f\u0085c\n\té😀")).toBe("a?[2Jb??c??é😀");
  });
});

describe("forTerminal", () => {
  it("shows a CRLF as a line, and a lone carriage return as ?", () => {
    expect(forTerminal("a\r\nb\rc\r")).toBe("a\nb?c?");
  });

  it("shows control characters as ?, but its lines and tabs", () => {
    const osc52 = "\u001b]52;c;aGk=\u0007";
    expect(forTerminal(`a${osc52}b\r\u007f\u0085\n\tc é😀`)).toBe("a?]52;c;aGk=?b???\n\tc é😀");
  });
});

describe("stdoutWriter", () => {
  const TEXT = "a\u001b[2Jb\n";

  it.each([
    ["a terminal", true, "a?[2Jb\n"],
    ["a pipe or a file", undefined, TEXT],
  ])("writes text onto %s as it may show it", (_, isTTY, shown) => {
    const wrote: string[] = [];
    stdoutWriter({ isTTY, write: (text: string) => wrote.push(text) })(TEXT);
    expect(wrote).toEqual([shown]);
  });
});
