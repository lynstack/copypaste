import { describe, expect, it } from "vitest";
import { newPassphrase, passphrase, PASSPHRASE_ENV } from "./passphrase.ts";
import { ioDouble } from "./test/io-double.ts";

describe("passphrase", () => {
  it("takes the environment's, asking nothing", async () => {
    const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: "env" }, interactive: true });
    expect(await passphrase(io)).toBe("env");
    expect(written.asked).toEqual([]);
  });

  it("asks at a terminal", async () => {
    const { io, written } = ioDouble({ interactive: true, answers: ["typed"] });
    expect(await passphrase(io)).toBe("typed");
    expect(written.asked).toEqual(["Passphrase: "]);
  });

  it.each([
    [
      "with no terminal, saying where to give it",
      ioDouble().io,
      "This clip is encrypted. Set COPYPASTE_PASSPHRASE to its passphrase.",
    ],
    [
      "when none is typed",
      ioDouble({ interactive: true, answers: [""] }).io,
      "No passphrase given.",
    ],
  ])("refuses %s", async (_, io, message) => {
    await expect(passphrase(io)).rejects.toMatchObject({ kind: "passphrase", message });
  });
});

describe("newPassphrase", () => {
  it("asks twice at a terminal, and refuses two that differ", async () => {
    const same = ioDouble({ interactive: true, answers: ["a", "a"] });
    expect(await newPassphrase(same.io)).toBe("a");
    expect(same.written.asked).toEqual(["New passphrase: ", "Repeat it: "]);
    const differ = ioDouble({ interactive: true, answers: ["a", "b"] });
    await expect(newPassphrase(differ.io)).rejects.toMatchObject({
      kind: "passphrase",
      message: "The passphrases don't match.",
    });
  });

  it("takes the environment's once", async () => {
    const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: "env" }, interactive: true });
    expect(await newPassphrase(io)).toBe("env");
    expect(written.asked).toEqual([]);
  });
});
