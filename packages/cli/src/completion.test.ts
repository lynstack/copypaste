import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { completionScript, PROGRAM_NAMES } from "./completion.ts";
import { COMMAND_NAMES, runCli } from "./program.ts";
import { ioDouble } from "./test/io-double.ts";

/** The CLI's program as `completion` reads it: the script it writes for `shell`. */
async function scriptFor(shell: string) {
  const io = ioDouble();
  const code = await runCli(["node", "copypaste", "completion", shell], io.io, {
    connect: () => {
      throw new Error("no site");
    },
    liveSync: async () => null,
    stopSignal: () => AbortSignal.abort(),
  });
  expect(code).toBe(0);
  return io.written.stdout;
}

/** What bash offers for `line`, the caret at its end, with the bash script loaded. */
function bashOffers(script: string, line: string): string[] {
  const typed = ["copypaste", ...line.split(" ")];
  const program = `${script}
COMP_WORDS=(${typed.map((word) => `'${word}'`).join(" ")})
COMP_CWORD=${typed.length - 1}
_copypaste
printf '%s\\n' "\${COMPREPLY[@]}"`;
  const out = execFileSync("bash", ["--norc", "--noprofile", "-c", program], { encoding: "utf8" });
  return out.split("\n").filter(Boolean).sort();
}

describe("completion in bash", async () => {
  const script = await scriptFor("bash");
  const GLOBALS = ["--help", "--json", "--no-input", "--server", "--version", "-V", "-h", "-s"];

  it.each([
    ["", [...COMMAND_NAMES, ...GLOBALS]],
    ["g", ["get"]],
    ["co", ["completion", "config"]],
    ["--server https://copy.example ge", ["get"]],
    ["get --r", ["--reveal"]],
    ["get --j", ["--json"]],
    [
      "put --",
      [
        "--burn",
        "--copy",
        "--encrypt",
        "--expires",
        "--help",
        "--json",
        "--no-input",
        "--paste",
        "--qr",
        "--secret-link",
        "--server",
        "--version",
      ],
    ],
    ["config ", ["get", "list", "set", "unset"]],
    ["config set ", ["server"]],
    ["config set server ", []],
    ["put --expires ", []],
    ["completion ", []],
  ])("offers for %j: %j", (line, offered) => {
    expect(bashOffers(script, line)).toEqual([...offered].sort());
  });

  it("offers folders for --output", () => {
    const offered = bashOffers(script, "download my-clip -o sr");
    expect(offered).toEqual(["src"]);
  });

  it("is registered for every name the CLI runs by, as its package names them", () => {
    expect(script).toContain(`complete -o default -F _copypaste ${PROGRAM_NAMES.join(" ")}\n`);
    const { bin } = JSON.parse(
      readFileSync(path.join(import.meta.dirname, "../package.json"), "utf8"),
    ) as {
      bin: Record<string, string>;
    };
    expect(Object.keys(bin)).toEqual([...PROGRAM_NAMES]);
  });
});

describe("completion in zsh", () => {
  it("runs the bash script through bashcompinit, which zsh parses", async () => {
    const script = await scriptFor("zsh");
    expect(
      script.startsWith("(( $+functions[compdef] )) || { autoload -U +X compinit && compinit }\n"),
    ).toBe(true);
    expect(script).toContain(await scriptFor("bash"));
    expect(() => execFileSync("zsh", ["-n", "-c", script])).not.toThrow();
  });
});

describe("completion in fish", () => {
  it("offers each command, its options, and the settings' keys", async () => {
    const script = await scriptFor("fish");
    for (const name of COMMAND_NAMES) {
      expect(script).toContain(
        `complete -c copypaste -n '__fish_use_subcommand' -f -a ${name} -d `,
      );
    }
    expect(script).toContain(
      "complete -c copypaste -n '__fish_seen_subcommand_from get' -l reveal -d 'show a burn-after-read clip without asking, which deletes it'",
    );
    expect(script).toContain("complete -c copypaste -s s -l server -r -d ");
    expect(script).toContain(
      "complete -c copypaste -n '__fish_seen_subcommand_from config; and __fish_seen_subcommand_from set' -f -a 'server'",
    );
  });

  it("quotes a description holding a quote or a backslash", () => {
    const program = new Command("copypaste");
    program.command("say").description("it's said").option("--loud", "say it 'loud'");
    program.option("--path", "a \\ path").option("-q", "quiet");
    const script = completionScript("fish", program);
    expect(script).toContain("-l path -d 'a \\\\ path'");
    expect(script).toContain("complete -c copypaste -s q -d 'quiet'\n");
    expect(script).toContain("-a say -d 'it\\'s said'");
    expect(script).toContain("-l loud -d 'say it \\'loud\\''");
  });
});
