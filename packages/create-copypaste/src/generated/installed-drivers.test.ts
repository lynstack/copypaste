import { describe, expect, it } from "vitest";
import { driversFile, realtimeClientsFile } from "./installed-drivers.ts";
import { ONE_EACH } from "../test/selections.ts";

/** The names a file lists under `field` of its installed drivers, in the order it lists them. */
function listed(file: string, field: string): string[] {
  const block = new RegExp(`\\n  ${field}: \\{\\n([\\s\\S]*?)\\n  \\},`).exec(file)?.[1] ?? "";
  return [...block.matchAll(/^ {4}(\w+): async/gm)].map((match) => match[1] ?? "");
}

const clientsListed = (file: string) =>
  [...file.matchAll(/^ {2}(\w+): async/gm)].map((match) => match[1] ?? "");

describe("driversFile", () => {
  it.each([
    [{ db: ["postgrest"] }, "db", ["postgrest"]],
    [{ db: ["postgres"] }, "db", ["postgres"]],
    [{ db: ["postgrest", "postgres"] }, "db", ["postgrest", "postgres"]],
    [{ realtime: ["copypaste"] }, "realtime", ["copypaste"]],
    [{ realtime: ["supabase", "copypaste"] }, "realtime", ["supabase", "copypaste"]],
    [{ storage: ["s3"] }, "storage", ["s3"]],
  ] as const)("installs %o under %s as %o, and none other", (change, field, names) => {
    expect(listed(driversFile({ ...ONE_EACH, ...change }), field)).toEqual(names);
  });

  it("loads each driver from its subpath of the package", () => {
    const file = driversFile({ ...ONE_EACH, db: ["postgres"], realtime: ["copypaste"] });
    expect(file).toContain(`import("@lynstack/copypaste/db/postgres")).postgresDb`);
    expect(driversFile(ONE_EACH)).toContain(
      `import("@lynstack/copypaste/db/postgrest")).postgrestDb`,
    );
    expect(file).toContain(`import("@lynstack/copypaste/storage/s3")).createS3Driver`);
    expect(file).toContain(
      `import("@lynstack/copypaste/realtime/copypaste/server")).copypasteRealtimeServer`,
    );
  });

  it("breaks a loader too long for one line after its arrow", () => {
    const file = driversFile({ ...ONE_EACH, realtime: ["supabase"] });
    expect(file).toContain(
      `    supabase: async () =>\n      (await import("@lynstack/copypaste/realtime/supabase/server"))`,
    );
    for (const line of file.split("\n")) expect(line.length).toBeLessThanOrEqual(100);
  });
});

describe("realtimeClientsFile", () => {
  it.each([
    ["supabase", `import("@lynstack/copypaste/realtime/supabase/client")).supabaseRealtimeClient`],
    [
      "copypaste",
      `import("@lynstack/copypaste/realtime/copypaste/client")).copypasteRealtimeClient`,
    ],
  ] as const)("loads %s's transport from its subpath of the package", (driver, load) => {
    expect(realtimeClientsFile({ ...ONE_EACH, realtime: [driver] })).toContain(load);
  });

  it.each([
    [["supabase"], ["supabase"]],
    [["copypaste"], ["copypaste"]],
    [
      ["supabase", "copypaste"],
      ["supabase", "copypaste"],
    ],
  ] as const)("gives the browser %o's transports", (realtime, names) => {
    const file = realtimeClientsFile({ ...ONE_EACH, realtime });
    expect(clientsListed(file)).toEqual(names);
    expect(file.startsWith(`"use client";\n`)).toBe(true);
  });
});
