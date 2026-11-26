import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG_FILE, readConfig, writeConfig } from "./config-file.ts";

const folder = () => path.join(mkdtempSync(path.join(tmpdir(), "copypaste-config-")), "copypaste");

describe("readConfig and writeConfig", () => {
  it("reads nothing set from a folder with no config", () => {
    expect(readConfig(folder())).toEqual({});
  });

  it("reads back what it wrote, readable by its user alone", () => {
    const at = folder();
    writeConfig(at, { server: "https://copy.example" });
    expect(readConfig(at)).toEqual({ server: "https://copy.example" });
    writeConfig(at, {});
    expect(readConfig(at)).toEqual({});
    expect(statSync(path.join(at, CONFIG_FILE)).mode & 0o777).toBe(0o600);
    expect(statSync(at).mode & 0o777).toBe(0o700);
    expect(readFileSync(path.join(at, CONFIG_FILE), "utf8")).toBe("{}\n");
  });

  it.each([
    ["not JSON", "{server"],
    ["JSON of another shape", '{"server": 3}'],
    ["JSON that isn't an object", '"https://copy.example"'],
  ])("refuses a config that is %s, naming it", (_case, content) => {
    const at = folder();
    mkdirSync(at, { recursive: true });
    writeFileSync(path.join(at, CONFIG_FILE), content);
    expect(() => readConfig(at)).toThrow(
      expect.objectContaining({
        kind: "usage",
        message: `${path.join(at, CONFIG_FILE)} isn't a config this CLI can read. Fix it, or delete it.`,
      }),
    );
  });

  it("says a config it can't read or write, naming it", () => {
    const at = folder();
    // A folder where the file goes: it can be neither read nor replaced.
    mkdirSync(path.join(at, CONFIG_FILE), { recursive: true });
    const file = path.join(at, CONFIG_FILE);
    expect(() => readConfig(at)).toThrow(
      expect.objectContaining({ kind: "failed", message: `Can't read ${file}.` }),
    );
    expect(() => writeConfig(at, {})).toThrow(
      expect.objectContaining({ kind: "failed", message: `Can't write ${file}.` }),
    );
  });
});
