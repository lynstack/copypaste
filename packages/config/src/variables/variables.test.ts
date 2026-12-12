import { NO_LIVE_SYNC, REALTIME_DRIVERS } from "@copypaste/protocol/realtime-drivers";
import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { EVERY_CHOICE } from "../../test/every-choice.ts";
import { DB_DRIVERS } from "../db-settings.ts";
import { NO_FILE_STORE, STORAGE_DRIVERS } from "../storage-settings.ts";
import {
  ENV_SECTIONS,
  envExample,
  readAtBuildOf,
  realtimeEnvExample,
  variablesOf,
  type HostChoices,
} from "./index.ts";

const ALL: HostChoices = {
  db: DB_DRIVERS,
  storage: STORAGE_DRIVERS,
  realtime: REALTIME_DRIVERS,
  workspace: true,
  packageManager: "pnpm",
  onVercelAlone: false,
};

const EVERY_VARIABLE = ENV_SECTIONS.flatMap((section) => section.blocks.flat());

/** The lines a comment can show, whatever the choices. */
const everyLine = (comment: (typeof EVERY_VARIABLE)[number]["comment"]) =>
  comment.map((line) => (typeof line === "string" ? line : line.line));

/** The value .env.example gives `name`, or undefined when it doesn't list it. */
const valueIn = (file: string, name: string) => new RegExp(`^${name}=(.*)$`, "m").exec(file)?.[1];

describe("the registry of variables", () => {
  it("names each variable once", () => {
    const names = EVERY_VARIABLE.map((variable) => variable.name);
    expect(names).toEqual([...new Set(names)]);
  });

  it("marks a variable read at build exactly when its comment says so", () => {
    for (const variable of EVERY_VARIABLE) {
      const says = everyLine(variable.comment).some((line) => line.includes("Read at build."));
      expect([variable.name, says]).toEqual([variable.name, variable.readAtBuild === true]);
    }
  });
});

describe.each(EVERY_CHOICE)("the .env.example of a host of %o", (choices) => {
  const file = envExample(choices);

  it("keeps every line within 100 columns, and lists each variable it reads once", () => {
    for (const line of file.split("\n")) expect(line.length).toBeLessThanOrEqual(100);
    const listed = [...file.matchAll(/^([A-Z0-9_]+)=/gm)].map((match) => match[1]);
    expect(listed).toEqual(variablesOf(choices).map((variable) => variable.name));
  });

  it("sets the database driver to one the host installs, or leaves the default it does", () => {
    const expected = choices.db.includes(DB_DRIVERS[0]) ? "" : choices.db[0];
    expect(valueIn(file, "DB_DRIVER")).toBe(expected);
  });

  it("names the storage driver the host runs, as none is the default, or says it runs none", () => {
    expect(valueIn(file, "STORAGE_DRIVER")).toBe(choices.storage[0] ?? NO_FILE_STORE);
  });

  it("names the header Vercel writes addresses in for a host on it alone, and none for another", () => {
    expect(valueIn(file, "CLIENT_ADDRESS_HEADER")).toBe(
      choices.onVercelAlone ? "x-forwarded-for" : "",
    );
  });

  it("asks for a store's settings and the files' limits exactly when the host takes files", () => {
    const takesFiles = choices.storage.length > 0;
    for (const name of [
      "S3_ENDPOINT",
      "S3_BUCKET",
      "S3_SECRET_ACCESS_KEY",
      "CLIP_MAX_FILES",
      "CLIP_MAX_FILE_MB",
      "CLIP_FILE_LIFETIME_DAYS",
      "FILE_STORAGE_LIMIT_MB",
    ]) {
      expect([name, valueIn(file, name) !== undefined]).toEqual([name, takesFiles]);
    }
    expect(file.includes("no storage driver")).toBe(!takesFiles);
    expect(file.includes("The store's API")).toBe(takesFiles);
  });

  it("names the realtime driver the host runs, as none is the default, or says it runs none", () => {
    const named = valueIn(file, "NEXT_PUBLIC_REALTIME_DRIVER");
    expect(named).toBe(choices.realtime[0] ?? NO_LIVE_SYNC);
  });

  it("asks for live sync's secrets exactly when the host runs live sync", () => {
    const runsLiveSync = choices.realtime.length > 0;
    for (const name of ["REALTIME_SIGNING_KEY", "REALTIME_TOPIC_SECRET"]) {
      expect([name, valueIn(file, name) !== undefined]).toEqual([name, runsLiveSync]);
    }
    expect(file.includes("no realtime driver")).toBe(!runsLiveSync);
    expect(file.includes("What carries it")).toBe(runsLiveSync);
  });

  it.runIf(!choices.workspace)("names no script or file of this repository's", () => {
    expect(file).not.toMatch(/pnpm (realtime|docker:up|test:storage)|apps\//);
    expect(file).toContain("https://github.com/lynstack/copypaste/tree/main/docs");
  });

  it("runs db:migrate with the host's package manager alone", () => {
    const run = { npm: "npm run db:migrate", pnpm: "pnpm db:migrate" } as const;
    const other = choices.packageManager === "npm" ? "pnpm" : "npm";
    expect(file).toContain(` ${run[choices.packageManager]}\n`);
    expect(file).not.toContain(` ${run[other]}\n`);
  });
});

describe("the .env.example of a host in the workspace with every driver", () => {
  // apps/host-next's, which the generator writes from this registry and which is reviewed as
  // text: every line of it, conditional or not, is the registry's.
  it("is apps/host-next's", () => {
    expect(envExample(ALL)).toBe(repoFile("apps/host-next/.env.example"));
  });
});

describe("which hosts read a variable", () => {
  const postgresOnly = { ...ALL, db: ["postgres"], realtime: ["copypaste"] } as const;
  const supabaseOnly = { ...ALL, db: ["postgrest"], realtime: ["supabase"] } as const;

  it.each([
    ["NEXT_PUBLIC_SUPABASE_URL", supabaseOnly, postgresOnly],
    ["NEXT_PUBLIC_SUPABASE_URL", { ...postgresOnly, db: ["postgrest"] }, postgresOnly],
    ["NEXT_PUBLIC_SUPABASE_URL", { ...postgresOnly, realtime: ["supabase"] }, postgresOnly],
    [
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      supabaseOnly,
      { ...supabaseOnly, realtime: ["copypaste"] },
    ],
    ["SUPABASE_SECRET_KEY", supabaseOnly, postgresOnly],
    // Supabase Realtime takes its announcements with the key, whatever the database.
    ["SUPABASE_SECRET_KEY", { ...postgresOnly, realtime: ["supabase"] }, postgresOnly],
    ["POSTGREST_URL", supabaseOnly, postgresOnly],
    ["NEXT_PUBLIC_REALTIME_URL", postgresOnly, supabaseOnly],
    ["REALTIME_SERVER_SECRET", postgresOnly, supabaseOnly],
  ] as const)("%s: read by %o, not by %o", (name, readBy, notBy) => {
    expect(valueIn(envExample(readBy), name)).toBeDefined();
    expect(valueIn(envExample(notBy), name)).toBeUndefined();
  });

  it("leaves out a section none of whose variables the host reads", () => {
    const sections = [
      { title: "Read", intro: [], blocks: [[{ name: "READ", comment: [] }]] },
      {
        title: "Unread",
        intro: [],
        blocks: [[{ name: "UNREAD", comment: [], when: () => false }]],
      },
    ];
    const file = envExample(postgresOnly, sections);
    expect(file).toContain("# ===== Read =====\n\nREAD=\n");
    expect(file).not.toContain("Unread");
  });

  // `db:migrate` reads it on any database; only the postgres driver connects the app with it.
  it("asks every host for DATABASE_URL, with the app's example only where the app uses it", () => {
    expect(valueIn(envExample(postgresOnly), "DATABASE_URL")).toBe(
      "postgresql://app:password@localhost:5432/copypaste",
    );
    expect(valueIn(envExample(supabaseOnly), "DATABASE_URL")).toBe("");
    expect(envExample(supabaseOnly)).toContain("# Required by `db:migrate` alone");
    expect(envExample(postgresOnly)).toContain("# Required with DB_DRIVER=postgres, and by");
  });

  it.each([
    [
      "Supabase's database and Realtime",
      supabaseOnly,
      [
        "Database and live sync (Supabase)",
        "Database on another API than the Supabase project's",
        "Live sync driver",
      ],
    ],
    [
      "Supabase's database and ours",
      { ...supabaseOnly, realtime: ["copypaste"] },
      ["Database (Supabase) and live sync", "Live sync server"],
    ],
    [
      "a Postgres of its own and Supabase Realtime",
      { ...postgresOnly, realtime: ["supabase"] },
      ["Live sync (Supabase)", "Database", "Live sync driver"],
    ],
    ["neither", postgresOnly, ["Live sync", "Database", "Live sync server"]],
    [
      "every driver",
      ALL,
      ["Database and live sync (Supabase)", "Live sync without Supabase Realtime"],
    ],
  ] as const)("titles each section for what a host on %s runs", (_case, choices, titles) => {
    const sections = [...envExample(choices).matchAll(/^# ===== (.+) =====$/gm)].map((m) => m[1]);
    for (const title of titles) expect(sections).toContain(title);
  });

  it("shows a comment's line only to the hosts it is for", () => {
    const supabaseImport = "import it in Supabase under";
    expect(envExample(supabaseOnly)).toContain(supabaseImport);
    expect(envExample(postgresOnly)).not.toContain(supabaseImport);
    expect(envExample(postgresOnly)).toContain("# Generate one: `npx supabase gen signing-key");
  });

  it.each([
    ["Supabase", supabaseOnly],
    ["plain Postgres", postgresOnly],
  ] as const)(
    "runs the Supabase CLI through npx for a host on %s, which installs none",
    (_c, choices) => {
      const file = envExample(choices);
      expect(file).toContain("`npx supabase gen signing-key --algorithm ES256`");
      expect(file).not.toMatch(/`supabase /);
    },
  );
});

describe("a driver setting of an axis the host installs no driver of", () => {
  it("is left empty", () => {
    expect(valueIn(envExample({ ...ALL, db: [] }), "DB_DRIVER")).toBe("");
  });
});

describe("realtimeEnvExample", () => {
  it.each([true, false])(
    "lists the realtime server's variables, in the workspace: %s",
    (workspace) => {
      const file = realtimeEnvExample({ ...ALL, workspace });
      // Outside the workspace, Compose fixes the port it publishes the server on.
      expect([...file.matchAll(/^([A-Z0-9_]+)=/gm)].map((match) => match[1])).toEqual([
        "REALTIME_PUBLIC_KEY",
        "REALTIME_SERVER_SECRET",
        "REALTIME_MAX_CONNECTIONS",
        "REALTIME_MAX_CHANNEL_MEMBERS",
        "CLIENT_ADDRESS_HEADER",
        "REALTIME_ADDRESS_MAX_CONNECTIONS",
        "REALTIME_ADDRESS_DAILY_MB",
        "REALTIME_DAILY_MB",
        ...(workspace ? ["PORT"] : []),
        "LOG_LEVEL",
        "LOG_FORMAT",
        "OTEL_SERVICE_NAME",
      ]);
      for (const line of file.split("\n")) expect(line.length).toBeLessThanOrEqual(100);
    },
  );

  it("tells a host outside the workspace of Compose and of where docs/ is, never of pnpm", () => {
    const file = realtimeEnvExample({ ...ALL, workspace: false });
    expect(file).toContain("`docker compose up` here reads it");
    expect(file).toContain("https://github.com/lynstack/copypaste/tree/main/docs");
    expect(file).not.toContain("pnpm");
  });
});

describe("readAtBuildOf", () => {
  it("names the variables read at build the host reads, in .env.example's order", () => {
    expect(readAtBuildOf({ ...ALL, db: ["postgres"], realtime: ["copypaste"] })).toEqual([
      "SITE_NAME",
      "DEFAULT_LANGUAGE",
      "BRAND_COLOR_LIGHT",
      "BRAND_COLOR_DARK",
      "SITE_URL",
      "COPYPASTE_BASE_PATH",
      "ABUSE_CONTACT_EMAIL",
      "PRIVACY_POLICY_URL",
      "TERMS_URL",
      "NEXT_DEPLOYMENT_ID",
      "NEXT_PUBLIC_REALTIME_DRIVER",
      "NEXT_PUBLIC_REALTIME_URL",
      "NEXT_PUBLIC_STUN_URLS",
    ]);
  });
});
