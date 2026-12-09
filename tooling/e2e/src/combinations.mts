// `pnpm test:combinations`: each combination the generator lists as proven by its build, written
// by the packed generator's CLI from the flags a person would pass, as a project of its own on
// @lynstack/copypaste packed as published, installed by its package manager (npm or pnpm), then
// typechecked and built, its migrations applied to a database of its own on a Postgres in
// Docker; a host on Node has its Compose files checked by Docker too.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { COMBINATIONS, combinationFlags } from "@lynstack/create-copypaste/combinations";
import { run } from "./pack-package.mts";
import { installGenerator, packCopypaste } from "./standalone-host.mts";

const root = path.join(tmpdir(), "copypaste-combinations");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const tarball = packCopypaste(root);
const generator = installGenerator(root);

/** How each package manager installs a project of its own, and runs one of its scripts. */
const PACKAGE_MANAGERS_RUN = {
  npm: { install: ["install", "--no-audit", "--no-fund", "--loglevel=error"], script: ["run"] },
  // Outside any workspace: the folder is a project of its own, as a person's would be.
  pnpm: { install: ["install", "--ignore-workspace"], script: ["run"] },
} as const;

/** A Postgres as the standalone setup runs it, for the hosts' migrations, gone once stopped. */
const POSTGRES = { container: "copypaste-combinations-db", port: 27195, password: "combinations" };

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" });

docker(
  "run",
  "--detach",
  "--rm",
  "--name",
  POSTGRES.container,
  "--env",
  `POSTGRES_PASSWORD=${POSTGRES.password}`,
  "--publish",
  `127.0.0.1:${POSTGRES.port}:5432`,
  "--health-cmd",
  "pg_isready -U postgres",
  "--health-interval",
  "1s",
  "postgres:17.12-alpine",
);

/** A database of its own named `name` on that Postgres, as its superuser. */
function freshDatabase(name: string): string {
  const database = name.replaceAll("-", "_");
  docker("exec", POSTGRES.container, "createdb", "-U", "postgres", database);
  return `postgresql://postgres:${POSTGRES.password}@127.0.0.1:${POSTGRES.port}/${database}`;
}

/** Waits for the Postgres to take connections (dbmate waits for its port alone). */
function waitForPostgres() {
  for (;;) {
    const health = docker("inspect", "--format", "{{.State.Health.Status}}", POSTGRES.container);
    if (health.trim() === "healthy") return;
    execFileSync("sleep", ["1"]);
  }
}

try {
  waitForPostgres();
  buildEach();
} finally {
  docker("stop", POSTGRES.container);
}

function buildEach() {
  for (const combination of COMBINATIONS.filter(({ proof }) => proof === "build")) {
    const { name, selection, packageManager } = combination;
    process.stdout.write(`\n== ${name}\n`);
    const host = path.join(root, name);
    const flags = [...combinationFlags(combination), "--yes", "--copypaste", `file:${tarball}`];
    run(generator, [host, ...flags], root);
    const { install, script } = PACKAGE_MANAGERS_RUN[packageManager];
    run(packageManager, install, host);
    run(packageManager, [...script, "typecheck"], host);
    run(packageManager, [...script, "build"], host);
    // As a person sets it up: the database in .env, which `db:migrate` reads.
    writeFileSync(path.join(host, ".env"), `DATABASE_URL=${freshDatabase(name)}\n`);
    run(packageManager, [...script, "db:migrate"], host);
    if (selection.runtimes.includes("node")) {
      // Compose reads .env for the build's arguments: the example's values stand in.
      for (const folder of [host, path.join(host, "realtime")]) {
        const example = path.join(folder, ".env.example");
        if (existsSync(example)) copyFileSync(example, path.join(folder, ".env"));
      }
      run("docker", ["compose", "--profile", "migrate", "config", "--quiet"], host);
    }
  }
}
