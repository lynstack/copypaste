import { EventEmitter } from "node:events";
import { devNull } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { MIGRATIONS_DIR } from "./migration-files.ts";

/** The dbmate process the module spawns, which each test ends as it wishes. */
const spawned = vi.hoisted(() => ({
  calls: [] as {
    binary: string;
    args: string[];
    stdio: unknown;
    env: Record<string, string | undefined>;
  }[],
  process: null as null | EventEmitter,
}));

vi.mock("node:child_process", () => ({
  spawn: (
    binary: string,
    args: string[],
    options: { stdio: unknown; env: Record<string, string> },
  ) => {
    spawned.calls.push({ binary, args, stdio: options.stdio, env: options.env });
    spawned.process = new EventEmitter();
    return spawned.process;
  },
}));
vi.mock("dbmate", () => ({ resolveBinary: () => "/bin/dbmate" }));

const { checkArgs, dbmateEnv, dbmateUrl, migrateArgs, migrateDatabase, MIGRATIONS_TABLE } =
  await import("./migrate.ts");

const URL = "postgres://postgres:secret@db:5432/copypaste";

/** Ends the dbmate spawned last with `code`, once the module has spawned it. */
const exit = (code: number | null) => spawned.process?.emit("exit", code);

/** Lets the module go on to what it does after the run it awaits ends. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const OPTIONS = [
  "--env-file",
  devNull,
  "--migrations-dir",
  MIGRATIONS_DIR,
  "--migrations-table",
  MIGRATIONS_TABLE,
  "--no-dump-schema",
  "--migration-lock",
  "--wait",
];

describe("dbmate's arguments", () => {
  it("check the database holds no migration these files lack", () => {
    expect(checkArgs()).toEqual([...OPTIONS, "status", "--strict"]);
  });

  // `up` would make a database the URL misnames, and migrate it in place of the real one.
  it("apply the migrations in order, one run at a time, to a database that exists", () => {
    expect(migrateArgs()).toEqual([...OPTIONS, "migrate", "--strict"]);
    expect(MIGRATIONS_TABLE).toBe("copypaste_migrations.schema_migrations");
  });
});

describe("migrateDatabase", () => {
  it("checks, then migrates, with the URL in dbmate's environment, never its arguments", async () => {
    spawned.calls.length = 0;
    const done = migrateDatabase(URL);
    exit(0);
    await settle();
    exit(0);
    await done;
    expect(spawned.calls.map((call) => call.args)).toEqual([checkArgs(), migrateArgs()]);
    // What it applies, and what either refuses, go to the terminal or log of whoever ran it;
    // the check's list of every migration doesn't.
    expect(spawned.calls.map((call) => call.stdio)).toEqual([
      ["inherit", "ignore", "inherit"],
      "inherit",
    ]);
    for (const call of spawned.calls) {
      expect(call.binary).toBe("/bin/dbmate");
      expect(call.env.DATABASE_URL).toBe(dbmateUrl(URL));
      expect(call.args.join(" ")).not.toContain("secret");
    }
  });

  it("migrates nothing when the check fails", async () => {
    spawned.calls.length = 0;
    const done = migrateDatabase(URL);
    exit(2);
    await expect(done).rejects.toThrow("dbmate stopped (2): it names what failed above");
    expect(spawned.calls.map((call) => call.args)).toEqual([checkArgs()]);
  });

  it.each([
    [1, "dbmate stopped (1): it names what failed above"],
    [null, "dbmate stopped (a signal): it names what failed above"],
  ])("rejects when the migrating dbmate exits with %s", async (code, message) => {
    const done = migrateDatabase(URL);
    exit(0);
    await settle();
    exit(code);
    await expect(done).rejects.toThrow(message);
  });

  it("rejects when dbmate can't start", async () => {
    const done = migrateDatabase(URL);
    spawned.process?.emit("error", new Error("spawn /bin/dbmate ENOENT"));
    await expect(done).rejects.toThrow("spawn /bin/dbmate ENOENT");
  });
});

describe("dbmateEnv", () => {
  it("keeps this process's environment, with the database's URL", () => {
    expect(dbmateEnv(URL).PATH).toBe(process.env.PATH);
    expect(dbmateEnv(URL).DATABASE_URL).toBe(dbmateUrl(URL));
  });

  it("leaves out each DBMATE_ setting, which would change the fixed options", () => {
    vi.stubEnv("DBMATE_MIGRATION_LOCK_TIMEOUT", "bogus");
    vi.stubEnv("DBMATE_DRIVER", "mysql");
    vi.stubEnv("NOT_DBMATE_KEPT", "kept");
    const env = dbmateEnv(URL);
    expect(Object.keys(env).filter((name) => name.startsWith("DBMATE_"))).toEqual([]);
    expect(env.NOT_DBMATE_KEPT).toBe("kept");
  });
});

describe("dbmateUrl", () => {
  it.each([
    ["names no sslmode: none, as the app's driver", URL, `${URL}?sslmode=disable`],
    ["asks for TLS", `${URL}?sslmode=require`, `${URL}?sslmode=require`],
    ["names it among others", `${URL}?a=1&sslmode=verify-full`, `${URL}?a=1&sslmode=verify-full`],
    [
      "names others alone",
      `${URL}?application_name=x`,
      `${URL}?application_name=x&sslmode=disable`,
    ],
  ])("connects as the URL says when it %s", (_case, url, expected) => {
    expect(dbmateUrl(url)).toBe(expected);
  });
});
