import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { writeConfig } from "./config-file.ts";
import { configFolder, serverUrl } from "./settings.ts";

describe("serverUrl", () => {
  it.each([
    ["https://copy.example", "https://copy.example"],
    ["https://copy.example/", "https://copy.example"],
    ["http://localhost:27100//", "http://localhost:27100"],
    ["https://example.org/paste/", "https://example.org/paste"],
  ])("takes %s as %s", (given, server) => {
    expect(serverUrl(given, {})).toBe(server);
  });

  it("takes the option over COPYPASTE_URL, and COPYPASTE_URL without one", () => {
    const env = { COPYPASTE_URL: "https://env.example" };
    expect(serverUrl("https://option.example", env)).toBe("https://option.example");
    expect(serverUrl(undefined, env)).toBe("https://env.example");
  });

  it("takes the config's site after the option and COPYPASTE_URL", () => {
    const xdg = mkdtempSync(path.join(tmpdir(), "copypaste-config-"));
    writeConfig(path.join(xdg, "copypaste"), { server: "https://config.example/" });
    const env = { XDG_CONFIG_HOME: xdg };
    expect(serverUrl(undefined, env)).toBe("https://config.example");
    expect(serverUrl(undefined, { ...env, COPYPASTE_URL: "https://env.example" })).toBe(
      "https://env.example",
    );
    expect(serverUrl("https://option.example", env)).toBe("https://option.example");
  });

  it.each([
    [
      undefined,
      "Name the site: --server <url>, COPYPASTE_URL, or copypaste config set server <url>.",
    ],
    ["copy.example", "Not a URL: copy.example"],
    [
      "ftp://copy.example",
      "The site's URL must start with https:// or http://: ftp://copy.example",
    ],
  ])("refuses %j as a usage error", (given, message) => {
    expect(() => serverUrl(given, {})).toThrow(expect.objectContaining({ kind: "usage", message }));
  });
});

describe("configFolder", () => {
  it("is under XDG_CONFIG_HOME, else ~/.config", () => {
    expect(configFolder({ XDG_CONFIG_HOME: "/xdg", HOME: "/home/a" })).toBe("/xdg/copypaste");
    expect(configFolder({ XDG_CONFIG_HOME: "", HOME: "/home/a" })).toBe(
      "/home/a/.config/copypaste",
    );
  });
});
