import { readFileSync } from "node:fs";
import { DEFAULT_REALTIME_LOG_SETTINGS } from "@copypaste/config/define";
import { realtimeEnvExample, type HostChoices } from "@copypaste/config/variables";
import {
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  DEFAULT_REALTIME_MAX_CONNECTIONS,
  DEFAULT_REALTIME_PORT,
  FRAME_BUDGET,
  MAX_PRESENCE_BYTES,
} from "@copypaste/protocol/wire";
import { docOneLine } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";

// Which variable each of this server's settings comes from, as its .env.example and the docs
// tell an operator; the rules of each are @copypaste/config's.

/** The variables a file names: `.env.example`'s, or those `env("…")` reads. */
const variables = (path: string, pattern: RegExp) =>
  [...readFileSync(path, "utf8").matchAll(pattern)].map((match) => match[1]).sort();

const example = () => readFileSync(".env.example", "utf8").replace(/\s*#\s*/g, " ");

describe("this server's settings", () => {
  // The registry writes the one a host outside the workspace runs the image on, from the same.
  it("are listed in .env.example as the registry of variables writes it", () => {
    const choices: HostChoices = {
      db: [],
      storage: [],
      realtime: ["copypaste"],
      workspace: true,
      packageManager: "pnpm",
      onVercelAlone: false,
    };
    expect(readFileSync(".env.example", "utf8")).toBe(realtimeEnvExample(choices));
  });

  it("are the variables .env.example lists, no more and no fewer", () => {
    expect(variables("realtime.config.ts", /env\("([A-Z0-9_]+)"/g)).toEqual(
      variables(".env.example", /^([A-Z0-9_]+)=/gm),
    );
  });

  it("state the defaults the code has", () => {
    expect(example()).toContain(`The port it listens on (default ${DEFAULT_REALTIME_PORT})`);
    expect(example()).toContain(
      `OTEL_SERVICE_NAME (default ${DEFAULT_REALTIME_LOG_SETTINGS.serviceName})`,
    );
    expect(docOneLine("docs/configuration.md")).toContain(
      `\`PORT\` (default ${DEFAULT_REALTIME_PORT})`,
    );
    const limits = [
      ["REALTIME_MAX_CONNECTIONS", DEFAULT_REALTIME_MAX_CONNECTIONS, "The connections it holds"],
      [
        "REALTIME_MAX_CHANNEL_MEMBERS",
        DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
        "The connections it lets on one channel",
      ],
    ] as const;
    for (const [name, byDefault, what] of limits) {
      expect(example()).toMatch(new RegExp(`${what}[^.(]* \\(default ${byDefault}\\)`));
      expect(docOneLine("docs/configuration.md")).toContain(`\`${name}\` (default ${byDefault})`);
      expect(readFileSync("README.md", "utf8")).toMatch(
        new RegExp(`\`${name}\` .*Default ${byDefault}\\.`),
      );
    }
  });

  it("holds what the live sync page says it does", () => {
    const page = docOneLine("docs/architecture/live-sync.md");
    const { frames, bytes } = FRAME_BUDGET;
    const kb = (count: number) => count / 1024;
    expect(page).toContain(
      `may send ${frames.burst} frames at once and ${frames.perSecond} a second after that, and ` +
        `${kb(bytes.burst) / 1024} MB of them at once and ${kb(bytes.perSecond)} KB a second`,
    );
    expect(page).toContain(`at most ${kb(MAX_PRESENCE_BYTES)} KB (\`MAX_PRESENCE_BYTES\`)`);
    expect(page).toContain(
      `\`REALTIME_MAX_CHANNEL_MEMBERS\` connections (${DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS} by`,
    );
    expect(page).toContain(
      `\`REALTIME_MAX_CONNECTIONS\` at once (${DEFAULT_REALTIME_MAX_CONNECTIONS.toLocaleString("en-US")} by`,
    );
  });
});
