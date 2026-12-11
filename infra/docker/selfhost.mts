// `pnpm selfhost:init <host>`: makes the self-hosted app's settings and secrets (selfhost.yml),
// the site at <host>, our realtime server at realtime.<host> and the files at files.<host>.
// `pnpm selfhost:up` builds the images and starts it, the build named by the commit;
// `pnpm selfhost:down` stops it (`--volumes` also deletes its data).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readEnvFile } from "./local-stack.mts";
import { newSecrets, writeSecretsFile } from "./secrets.mts";
import { derivedSettings } from "./selfhost-derived.mts";
import { selfhostHosts, selfhostSettings } from "./selfhost-hosts.mts";

const SELFHOST_ENV = new URL("./.local/selfhost.env", import.meta.url);
const COMPOSE_FILE = new URL("./selfhost.yml", import.meta.url);

/** A host name as a certificate names it: lowercase letters, digits, dots and hyphens. */
const HOST_NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

function compose(args: string[], env: NodeJS.ProcessEnv = process.env): void {
  if (!existsSync(SELFHOST_ENV))
    throw new Error("No settings yet: run `pnpm selfhost:init <host>`");
  execFileSync(
    "docker",
    ["compose", "-f", COMPOSE_FILE.pathname, "--env-file", SELFHOST_ENV.pathname, ...args],
    { stdio: "inherit", env: { ...env, ...derivedSettings(readEnvFile(SELFHOST_ENV)) } },
  );
}

const [command, argument = "", ...flags] = process.argv.slice(2);
try {
  if (command === "init") {
    if (!HOST_NAME.test(argument)) throw new Error("Usage: pnpm selfhost:init <host name>");
    writeSecretsFile(SELFHOST_ENV, {
      ...selfhostSettings(argument),
      ...newSecrets("standalone"),
    });
    process.stdout.write(
      `Wrote ${SELFHOST_ENV.pathname}. Point ${Object.values(selfhostHosts(argument)).join(", ")} ` +
        "at this host, then run `pnpm selfhost:up`.\n",
    );
  } else if (command === "up") {
    const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" });
    compose(["up", "--build", "--detach", "--wait"], {
      ...process.env,
      NEXT_DEPLOYMENT_ID: commit.trim(),
    });
  } else if (command === "down") {
    compose(["down", ...([argument, ...flags].includes("--volumes") ? ["--volumes"] : [])]);
  } else {
    throw new Error("Usage: pnpm selfhost:init <host> | selfhost:up | selfhost:down [--volumes]");
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
