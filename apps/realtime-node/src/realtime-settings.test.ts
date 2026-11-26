import { readFileSync } from "node:fs";
import { DEFAULT_REALTIME_LOG_SETTINGS } from "@copypaste/config/define";
import { realtimeEnvExample, type HostChoices } from "@copypaste/config/variables";
import { DEFAULT_REALTIME_PORT } from "@copypaste/protocol/wire";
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
  });
});
