#!/usr/bin/env node
// `create-copypaste [folder] [--runtime …] [--db …] [--realtime …] [--package-manager …] [--yes]
// [--copypaste <specifier>]`: asks what the host is made of (or takes it from flags), and writes
// it, a project of its own, into a new folder. It installs @lynstack/copypaste at <specifier>,
// the generator's version unless given (a packed tarball's `file:` path, to test that one).
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  answeredHost,
  collectAnswers,
  createHost,
  flaggedAnswers,
  nextSteps,
  packageManagerRunning,
  QUESTION_OPTIONS,
  terminalAsk,
} from "./create.ts";
import { packageManagerOf } from "./selection.ts";

function readArgs() {
  return parseArgs({
    allowPositionals: true,
    options: {
      ...QUESTION_OPTIONS,
      copypaste: { type: "string" },
      yes: { type: "boolean", short: "y" },
    },
  });
}

type Args = ReturnType<typeof readArgs>;

async function create({ values, positionals }: Args) {
  const interactive = !values.yes && Boolean(process.stdin.isTTY);
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  try {
    const named = positionals[0] ?? (rl ? (await rl.question("Folder? [copypaste] ")).trim() : "");
    const folder = path.resolve(named || "copypaste");
    const answers = await collectAnswers(
      flaggedAnswers(values),
      terminalAsk(rl),
      packageManagerRunning(process.env.npm_config_user_agent),
    );
    const host = answeredHost(answers);
    createHost(folder, host, values.copypaste);
    process.stdout.write(`\n${nextSteps(folder, process.cwd(), packageManagerOf(host))}`);
  } finally {
    rl?.close();
  }
}

try {
  await create(readArgs());
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
