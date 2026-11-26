#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { CliError, STOP_SIGNALS } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { connectCli, liveSyncOf } from "./connect.ts";
import { platformDesktop } from "./desktop.ts";
import { runCli } from "./program.ts";
import { askHidden, saysYes, stdoutWriter } from "./terminal.ts";

/** All of `input`'s bytes. */
async function readAll(input: AsyncIterable<Buffer | string>): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) chunks.push(Buffer.from(chunk));
  return new Uint8Array(Buffer.concat(chunks));
}

/** The process's own io: its environment, streams and terminal. */
function processIo(): CliIo {
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
  return {
    env: process.env,
    stdout: stdoutWriter(process.stdout),
    stderr: (text) => void process.stderr.write(text),
    readStdin: () => {
      if (process.stdin.isTTY) process.stderr.write("Type the text, then press Ctrl-D.\n");
      return readAll(process.stdin);
    },
    interactive,
    askSecret: (question) => askHidden(process.stdin, process.stderr, question),
    desktop: platformDesktop(process.platform, process.env),
    async confirm(question) {
      const asking = createInterface({ input: process.stdin, output: process.stderr });
      try {
        return saysYes(await asking.question(question));
      } catch {
        // Readline rejects only for Ctrl-C at the question.
        throw new CliError("cancelled", "Cancelled.");
      } finally {
        asking.close();
      }
    },
  };
}

/** Ends a command at a stop signal, as a shell says, unless it stops itself (`watch`). */
const stopped = new AbortController();
let stopsItself = false;
for (const [signal, exitCode] of Object.entries(STOP_SIGNALS)) {
  process.on(signal, () => (stopsItself ? stopped.abort() : process.exit(exitCode)));
}

const code = await runCli(process.argv, processIo(), {
  connect: connectCli,
  liveSync: liveSyncOf,
  stopSignal: () => {
    stopsItself = true;
    return stopped.signal;
  },
});

/** Resolves once what was written to `stream` has gone: a pipe on macOS takes it later. */
const drained = (stream: NodeJS.WriteStream) =>
  new Promise<void>((resolve) => stream.write("", () => resolve()));
await Promise.all([drained(process.stdout), drained(process.stderr)]);
// A watch's connection, or a terminal left reading, would otherwise keep the process alive.
process.exit(code);
