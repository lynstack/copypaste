import { spawn } from "node:child_process";
import { CliError } from "./cli-error.ts";

/** A program the CLI runs, with its arguments: never through a shell, so nothing is parsed. */
export type Tool = readonly [command: string, ...args: string[]];

/** What the CLI reaches of the desktop it runs on: the clipboard, and the browser. */
export type Desktop = {
  /** Puts `text` on the clipboard. */
  copy: (text: string) => Promise<void>;
  /** The clipboard's text. */
  paste: () => Promise<string>;
  /** Opens `url` in the browser. */
  open: (url: string) => Promise<void>;
};

/** The tools that reach the desktop on one platform, each tried in turn until one is there. */
export type DesktopTools = { copy: Tool[]; paste: Tool[]; open: Tool[] };
type ClipboardTools = Pick<DesktopTools, "copy" | "paste">;

/** PowerShell, told to speak UTF-8 on its standard streams, running `script`. */
const powershell = (script: string): Tool => [
  "powershell.exe",
  "-NoProfile",
  "-NonInteractive",
  "-Command",
  `[Console]::InputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`,
];

/**
 * The tools of `platform`; on Linux, Wayland's when `env` says the session is one, then X11's.
 * Null for a platform the CLI knows no tools of.
 */
export function desktopTools(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
): DesktopTools | null {
  switch (platform) {
    case "darwin":
      return { copy: [["pbcopy"]], paste: [["pbpaste"]], open: [["open"]] };
    case "win32":
      return {
        copy: [powershell("Set-Clipboard -Value ([Console]::In.ReadToEnd())")],
        // Written, not returned: PowerShell would end what it returns with a line break.
        paste: [powershell("[Console]::Out.Write((Get-Clipboard -Raw))")],
        // Not `start`, which cmd would parse the link for.
        open: [["rundll32.exe", "url.dll,FileProtocolHandler"]],
      };
    case "linux":
    case "freebsd":
    case "openbsd": {
      const wayland: ClipboardTools = {
        copy: [["wl-copy"]],
        paste: [["wl-paste", "--no-newline"]],
      };
      const x11: ClipboardTools = {
        copy: [
          ["xclip", "-selection", "clipboard"],
          ["xsel", "--clipboard", "--input"],
        ],
        paste: [
          ["xclip", "-selection", "clipboard", "-out"],
          ["xsel", "--clipboard", "--output"],
        ],
      };
      const [first, then] = env.WAYLAND_DISPLAY ? [wayland, x11] : [x11, wayland];
      return {
        copy: [...first.copy, ...then.copy],
        paste: [...first.paste, ...then.paste],
        open: [["xdg-open"]],
      };
    }
    default:
      return null;
  }
}

/** What `runTool` resolves with: the tool's output, or that it isn't installed. */
type Ran = { output: string } | { missing: true };

/** How `runTool` runs a tool: its input, arguments after its own, and whether to read it. */
type ToolRun = { input?: string; extra?: string[]; readsOutput?: boolean };

/**
 * Runs `tool` with `input` on its standard input (and `extra` after its arguments); resolves
 * with what it wrote when `readsOutput` (else ""), or that it isn't installed. Rejects when it
 * fails.
 */
export function runTool(
  tool: Tool,
  { input = "", extra = [], readsOutput = true }: ToolRun = {},
): Promise<Ran> {
  const [command, ...args] = tool;
  return new Promise((resolve, reject) => {
    // Unread, its output goes nowhere: a child it leaves (xclip serving, a browser) can't hold
    // the pipe open, which would keep the CLI waiting for as long as the child lives.
    const output = readsOutput ? "pipe" : "ignore";
    const child = spawn(command, [...args, ...extra], { stdio: ["pipe", output, "ignore"] });
    const chunks: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", (err) => {
      const missing = "code" in err && err.code === "ENOENT";
      if (missing) resolve({ missing: true });
      else reject(err);
    });
    child.on("close", (code) => {
      if (code === 0) resolve({ output: Buffer.concat(chunks).toString("utf8") });
      else reject(new Error(`${command} exited with ${code}`));
    });
    // Always a pipe, though typed as maybe once the output's stream is chosen at run time. A
    // tool that reads no input closes it: what it never took is no failure.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/**
 * Runs `tools` in turn until one works: one not installed, or failing (xclip with no X display,
 * say), passes to the next. Throws `failed` when one ran and none worked, else `none`.
 */
async function firstTool(
  tools: readonly Tool[],
  run: ToolRun,
  { none, failed }: { none: string; failed: string },
): Promise<string> {
  let ranOne = false;
  for (const tool of tools) {
    const ran = await runTool(tool, run).catch(() => null);
    if (ran !== null && "output" in ran) return ran.output;
    ranOne ||= ran === null;
  }
  throw ranOne ? new CliError("failed", failed) : new CliError("usage", none);
}

/** What the CLI says when no clipboard tool is there. */
export const NO_CLIPBOARD =
  "No clipboard tool found. On Linux, install wl-clipboard (Wayland), xclip or xsel.";

/** What the CLI says when nothing here opens a browser. */
export const NO_BROWSER = "No way to open a browser found here. Open the link yourself.";

/** The desktop `tools` reach, each kind tried in its order until one is installed. */
export function desktopOf(tools: DesktopTools): Desktop {
  return {
    async copy(text) {
      const failed = "Couldn't copy to the clipboard.";
      await firstTool(
        tools.copy,
        { input: text, readsOutput: false },
        { none: NO_CLIPBOARD, failed },
      );
    },
    paste: () =>
      firstTool(tools.paste, {}, { none: NO_CLIPBOARD, failed: "Couldn't read the clipboard." }),
    async open(url) {
      await firstTool(
        tools.open,
        { extra: [url], readsOutput: false },
        { none: NO_BROWSER, failed: "Couldn't open the browser." },
      );
    },
  };
}

/** The desktop `platform` gives, through its own tools (`desktopTools`); none on another. */
export const platformDesktop = (
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
): Desktop => desktopOf(desktopTools(platform, env) ?? { copy: [], paste: [], open: [] });
