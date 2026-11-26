import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type DesktopTools,
  desktopOf,
  desktopTools,
  NO_BROWSER,
  NO_CLIPBOARD,
  platformDesktop,
  runTool,
  type Tool,
} from "./desktop.ts";

/** A tool that runs `script` in Node, as an installed tool runs. */
const node = (script: string): Tool => [process.execPath, "-e", script];
/** A tool that isn't installed anywhere. */
const MISSING: Tool = ["copypaste-test-no-such-tool"];
/** A script that writes what it reads to the file its first argument names. */
const SAVES = 'process.stdin.pipe(require("fs").createWriteStream(process.argv[1]))';
/** A script that writes its second argument to the file its first names. */
const WRITES_ARG = 'require("fs").writeFileSync(process.argv[1], process.argv[2])';

describe("desktopTools", () => {
  it.each([
    ["darwin", {}, ["pbcopy"], ["pbpaste"], ["open"]],
    ["linux", {}, ["xclip", "xsel", "wl-copy"], ["xclip", "xsel", "wl-paste"], ["xdg-open"]],
    [
      "linux",
      { WAYLAND_DISPLAY: "wayland-0" },
      ["wl-copy", "xclip", "xsel"],
      ["wl-paste", "xclip", "xsel"],
      ["xdg-open"],
    ],
    ["freebsd", {}, ["xclip", "xsel", "wl-copy"], ["xclip", "xsel", "wl-paste"], ["xdg-open"]],
    ["win32", {}, ["powershell.exe"], ["powershell.exe"], ["rundll32.exe"]],
  ] as const)("tries on %s %j, in order", (platform, env, copy, paste, open) => {
    const tools = desktopTools(platform, env);
    const commands = (kind: keyof DesktopTools) => tools?.[kind].map(([command]) => command);
    expect(commands("copy")).toEqual(copy);
    expect(commands("paste")).toEqual(paste);
    expect(commands("open")).toEqual(open);
  });

  it("knows no tools on a platform it doesn't know", () => {
    expect(desktopTools("aix", {})).toBeNull();
  });

  it("opens a link on Windows without cmd, which would parse it", () => {
    expect(desktopTools("win32", {})?.open).toEqual([
      ["rundll32.exe", "url.dll,FileProtocolHandler"],
    ]);
  });
});

describe("runTool", () => {
  it("hands the tool its input and arguments, and resolves with what it wrote", async () => {
    const echo = node("process.stdin.on('data', (d) => process.stdout.write(d + process.argv[1]))");
    expect(await runTool(echo, { input: "in ", extra: ["arg"] })).toEqual({ output: "in arg" });
  });

  it("takes a tool that ends without reading its input as done", async () => {
    const input = "x".repeat(4 * 1024 * 1024);
    expect(await runTool(node("process.exit(0)"), { input })).toEqual({ output: "" });
  });

  it("says a tool isn't installed", async () => {
    expect(await runTool(MISSING)).toEqual({ missing: true });
  });

  it("fails for a tool there that can't be run", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "copypaste-desktop-"));
    const notExecutable = path.join(folder, "tool");
    writeFileSync(notExecutable, "", { mode: 0o644 });
    await expect(runTool([notExecutable])).rejects.toMatchObject({ code: "EACCES" });
  });

  it("fails with the tool", async () => {
    await expect(runTool(node("process.exit(3)"))).rejects.toThrow(/exited with 3$/);
  });
});

describe("platformDesktop", () => {
  it("reaches nothing on a platform it knows no tools of, saying so", async () => {
    const desktop = platformDesktop("aix", {});
    await expect(desktop.paste()).rejects.toMatchObject({ kind: "usage", message: NO_CLIPBOARD });
    await expect(desktop.open("https://copy.example/a")).rejects.toMatchObject({
      message: NO_BROWSER,
    });
  });
});

/** How long a child `LEAVES_A_CHILD` leaves may take to start Node, on a loaded machine. */
const CHILD_START_MS = 10_000;
/** How long a child `LEAVES_A_CHILD` leaves lives at most, should the test never end it. */
const CHILD_LIFETIME_MS = 30_000;

/**
 * A script that, as xclip copying and a browser opening do, leaves a child behind holding its
 * standard streams. The child adds its pid to the file its first argument names with `.pids`,
 * and lives until that file itself exists, or `CHILD_LIFETIME_MS`.
 */
const LEAVES_A_CHILD = `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(
  `const fs = require("fs"); const f = process.argv[1];
  fs.appendFileSync(f + ".pids", process.pid + "\\n");
  setInterval(() => fs.existsSync(f) && process.exit(), 20);
  setTimeout(() => process.exit(), ${CHILD_LIFETIME_MS});`,
)}, process.argv[1]], { stdio: "inherit", detached: true }).unref()`;

/** Whether the process `pid` is alive. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("desktopOf", () => {
  const tools = (over: Partial<DesktopTools>): DesktopTools => ({
    copy: [],
    paste: [],
    open: [],
    ...over,
  });

  it("uses the first tool installed, and only it", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "copypaste-desktop-"));
    const copied = path.join(folder, "copied");
    const notCopied = path.join(folder, "not-copied");
    const opened = path.join(folder, "opened");
    const desktop = desktopOf(
      tools({
        copy: [MISSING, [...node(SAVES), copied], [...node(SAVES), notCopied]],
        paste: [MISSING, node("process.stdout.write('pasted')")],
        // The link comes after the tool's own arguments.
        open: [MISSING, [...node(WRITES_ARG), opened]],
      }),
    );
    await desktop.copy("text");
    expect(readFileSync(copied, "utf8")).toBe("text");
    expect(existsSync(notCopied)).toBe(false);
    expect(await desktop.paste()).toBe("pasted");
    await desktop.open("https://copy.example/a");
    expect(readFileSync(opened, "utf8")).toBe("https://copy.example/a");
  });

  it("is done copying and opening once the tool ends, though a child it left lives on", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "copypaste-desktop-"));
    const ended = path.join(folder, "ended");
    // Ends the children however the test ends, a timeout included.
    onTestFinished(() => writeFileSync(ended, ""));
    const leaves = [...node(LEAVES_A_CHILD), ended] as const;
    const desktop = desktopOf(tools({ copy: [leaves], open: [leaves] }));
    await desktop.copy("text");
    await desktop.open("https://copy.example/a");
    // Each child says it started as it gets going, which may come after its parent ended.
    const pids = () => readFileSync(`${ended}.pids`, "utf8").trim().split("\n").map(Number);
    await vi.waitFor(() => expect(pids()).toHaveLength(2), { timeout: CHILD_START_MS });
    expect(pids().map(alive)).toEqual([true, true]);
  });

  it("says no tool is installed, as a usage error", async () => {
    const desktop = desktopOf(tools({ copy: [MISSING], paste: [], open: [MISSING] }));
    await expect(desktop.copy("x")).rejects.toMatchObject({ kind: "usage", message: NO_CLIPBOARD });
    await expect(desktop.paste()).rejects.toMatchObject({ kind: "usage", message: NO_CLIPBOARD });
    await expect(desktop.open("https://copy.example/a")).rejects.toMatchObject({
      kind: "usage",
      message: NO_BROWSER,
    });
  });

  it("passes a tool that fails to the next, and fails only when none works", async () => {
    const failing = node("process.exit(1)");
    const works = node("process.stdout.write('pasted')");
    expect(await desktopOf(tools({ paste: [failing, MISSING, works] })).paste()).toBe("pasted");
    const desktop = desktopOf(
      tools({ copy: [failing, MISSING], paste: [MISSING, failing], open: [failing] }),
    );
    await expect(desktop.copy("x")).rejects.toMatchObject({
      kind: "failed",
      message: "Couldn't copy to the clipboard.",
    });
    await expect(desktop.paste()).rejects.toMatchObject({
      kind: "failed",
      message: "Couldn't read the clipboard.",
    });
    await expect(desktop.open("https://copy.example/a")).rejects.toMatchObject({
      kind: "failed",
      message: "Couldn't open the browser.",
    });
  });
});
