import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DB_DRIVERS, STORAGE_CHOICES } from "@copypaste/config/define";
import { PACKAGE_MANAGERS } from "@copypaste/config/variables";
import { REALTIME_CHOICES } from "@copypaste/protocol/realtime-drivers";
import { afterEach, describe, expect, it } from "vitest";
import {
  answeredHost,
  assertPackageName,
  collectAnswers,
  createHost,
  flaggedAnswers,
  nextSteps,
  packageManagerRunning,
  QUESTION_OPTIONS,
  QUESTIONS,
  terminalAsk,
  type Ask,
} from "./create.ts";
import { planOfHost } from "./host-folder.ts";
import { RUNTIMES } from "./selection.ts";

/** An `ask` that answers each question with the choice `picks` names, else the first offered. */
function scripted(picks: Record<string, string> = {}) {
  const asked: { prompt: string; offered: readonly string[] }[] = [];
  const ask: Ask = async (question, offered) => {
    asked.push({ prompt: question.prompt, offered });
    return picks[question.flag] ?? offered[0] ?? "";
  };
  return { ask, asked };
}

describe("the questions' flags", () => {
  it("are each a string option, named as the question names its flag", () => {
    expect(QUESTION_OPTIONS).toEqual({
      runtime: { type: "string" },
      db: { type: "string" },
      storage: { type: "string" },
      realtime: { type: "string" },
      "package-manager": { type: "string" },
    });
  });

  it("give each question the answer its flag names, leaving out those not given", () => {
    const values = { runtime: "node", db: "postgres", "package-manager": "pnpm", yes: true };
    expect(flaggedAnswers(values)).toStrictEqual({
      runtime: "node",
      db: "postgres",
      packageManager: "pnpm",
    });
    expect(flaggedAnswers({ realtime: "copypaste" })).toStrictEqual({ realtime: "copypaste" });
  });
});

describe("collectAnswers", () => {
  it("asks each axis in turn, the package manager that ran it offered first", async () => {
    const { ask, asked } = scripted();
    const answers = await collectAnswers({}, ask, "pnpm");
    expect(asked.map(({ prompt }) => prompt)).toEqual([
      QUESTIONS.runtime.prompt,
      QUESTIONS.db.prompt,
      QUESTIONS.storage.prompt,
      QUESTIONS.realtime.prompt,
      QUESTIONS.packageManager.prompt,
    ]);
    expect(asked.map(({ offered }) => offered)).toEqual([
      ["vercel", "node"],
      ["postgrest", "postgres"],
      ["s3", "none"],
      ["supabase", "copypaste", "none"],
      ["pnpm", "npm"],
    ]);
    expect(answers).toEqual({
      runtime: "vercel",
      db: "postgrest",
      storage: "s3",
      realtime: "supabase",
      packageManager: "pnpm",
    });
  });

  it("takes what a flag names without asking it", async () => {
    const { ask, asked } = scripted({ db: "postgres" });
    const answers = await collectAnswers({ runtime: "node", realtime: "copypaste" }, ask, "npm");
    expect(asked.map(({ prompt }) => prompt)).toEqual([
      QUESTIONS.db.prompt,
      QUESTIONS.storage.prompt,
      QUESTIONS.packageManager.prompt,
    ]);
    expect(answers).toEqual({
      runtime: "node",
      db: "postgres",
      storage: "s3",
      realtime: "copypaste",
      packageManager: "npm",
    });
  });

  it.each([
    [{ runtime: "fly" }, "--runtime must be one of vercel, node"],
    [{ packageManager: "yarn" }, "--package-manager must be one of npm, pnpm"],
    [{ db: "mysql" }, "--db must be one of postgrest, postgres"],
    [{ storage: "dropbox" }, "--storage must be one of s3, none"],
    [{ realtime: "ably" }, "--realtime must be one of supabase, copypaste"],
  ])("refuses a flag naming no choice: %o", async (flags, message) => {
    await expect(collectAnswers(flags, scripted().ask, "npm")).rejects.toThrow(message);
  });

  it("words each question and each of its choices", () => {
    for (const question of Object.values(QUESTIONS)) {
      expect(question.prompt.endsWith("?")).toBe(true);
      for (const words of Object.values(question.choices)) expect(words).not.toBe("");
    }
  });

  it("words each choice of each axis, and no other", () => {
    expect(Object.keys(QUESTIONS.runtime.choices)).toEqual([...RUNTIMES]);
    expect(Object.keys(QUESTIONS.db.choices)).toEqual([...DB_DRIVERS]);
    expect(Object.keys(QUESTIONS.storage.choices)).toEqual([...STORAGE_CHOICES]);
    expect(Object.keys(QUESTIONS.realtime.choices)).toEqual([...REALTIME_CHOICES]);
    expect(Object.keys(QUESTIONS.packageManager.choices)).toEqual([...PACKAGE_MANAGERS]);
  });
});

describe("answeredHost", () => {
  it("is a standalone host of one choice per axis, installed as answered", () => {
    const host = answeredHost({
      runtime: "node",
      db: "postgres",
      storage: "s3",
      realtime: "copypaste",
      packageManager: "pnpm",
    });
    expect(host).toEqual({
      placement: "standalone",
      selection: {
        framework: "next",
        runtimes: ["node"],
        db: ["postgres"],
        storage: ["s3"],
        realtime: ["copypaste"],
      },
      packageManager: "pnpm",
    });
  });

  it("installs no realtime driver for a host answered to run without live sync", () => {
    const answers = {
      runtime: "node",
      db: "postgres",
      storage: "s3",
      packageManager: "npm",
    } as const;
    expect(answeredHost({ ...answers, realtime: "none" }).selection.realtime).toEqual([]);
  });

  it("installs no storage driver for a host answered to take no files", () => {
    const answers = {
      runtime: "node",
      db: "postgres",
      realtime: "supabase",
      packageManager: "npm",
    } as const;
    expect(answeredHost({ ...answers, storage: "none" }).selection.storage).toEqual([]);
    expect(answeredHost({ ...answers, storage: "s3" }).selection.storage).toEqual(["s3"]);
  });
});

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

const host = answeredHost({
  runtime: "vercel",
  db: "postgrest",
  storage: "s3",
  realtime: "supabase",
  packageManager: "npm",
});

describe("createHost", () => {
  it("makes a new folder and writes the host's planned files in it, and no other", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-host-"));
    const folder = path.join(root, "my-paste");
    createHost(folder, host);
    expect(readFileSync(path.join(folder, "proxy.ts"), "utf8")).toContain("createProxy");
    expect(readdirSync(folder).sort()).toEqual(
      [...new Set([...planOfHost(folder, host).keys()].map((at) => at.split("/")[0]))].sort(),
    );
  });

  it("takes a folder that exists and holds nothing", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-host-"));
    const folder = path.join(root, "empty");
    mkdirSync(folder);
    createHost(folder, host);
    expect(readFileSync(path.join(folder, "vercel.json"), "utf8")).toContain('"crons"');
  });

  it("refuses a folder whose name can't name the package, making none", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-host-"));
    const folder = path.join(root, "next");
    expect(() => createHost(folder, host)).toThrow("next names a package the host installs");
    expect(existsSync(folder)).toBe(false);
  });

  it("refuses a folder holding a file, and writes nothing in it", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-host-"));
    const folder = path.join(root, "taken");
    mkdirSync(folder);
    writeFileSync(path.join(folder, "notes.txt"), "mine\n");
    expect(() => createHost(folder, host)).toThrow(`${folder} isn't empty: name a new folder`);
    expect(readdirSync(folder)).toEqual(["notes.txt"]);
  });
});

describe("assertPackageName", () => {
  it.each(["My Paste", "-paste", "Paste", "paste!"])(
    "refuses %s, which can't name a package",
    (name) => {
      expect(() => assertPackageName(path.join("/work", name))).toThrow(
        `${name} can't name a package: use lowercase letters, digits, - . and _`,
      );
    },
  );

  it.each(["next", "postgres", "react"])("refuses %s, a package the host installs", (name) => {
    expect(() => assertPackageName(path.join("/work", name))).toThrow(
      `${name} names a package the host installs: pick another folder name`,
    );
  });

  it("takes a lowercase name of its own", () => {
    expect(() => assertPackageName("/work/my-paste.v2_1")).not.toThrow();
  });
});

describe("packageManagerRunning", () => {
  it.each([
    ["pnpm/12.23.0 npm/? node/v26.7.0 darwin arm64", "pnpm"],
    ["npm/11.6.0 node/v26.7.0 darwin arm64 workspaces/false", "npm"],
    ["yarn/4.9.0 npm/? node/v26.7.0", "npm"],
    ["", "npm"],
    // The agent's first name alone: one that runs another, naming pnpm after it, isn't pnpm.
    ["bun pnpm/12.23.0", "npm"],
    [undefined, "npm"],
  ] as const)("is %s's %s", (userAgent, expected) => {
    expect(packageManagerRunning(userAgent)).toBe(expected);
  });
});

describe("nextSteps", () => {
  it.each([
    ["npm", ["npm install", "npm run db:migrate", "npm run dev"]],
    ["pnpm", ["pnpm install", "pnpm db:migrate", "pnpm dev"]],
  ] as const)("says what to run next with %s, from where it was run", (manager, commands) => {
    const text = nextSteps("/work/my-paste", "/work", manager);
    expect(text).toContain("Wrote /work/my-paste. Next:\n\n  cd my-paste\n");
    for (const command of commands) expect(text).toContain(`\n  ${command}`);
  });

  it("stays in a folder it was run from", () => {
    expect(nextSteps("/work", "/work", "npm")).toContain("  cd .\n");
  });
});

describe("terminalAsk", () => {
  /** A reader that types `typed` in turn, and keeps each prompt it was shown. */
  function typing(...typed: string[]) {
    const prompts: string[] = [];
    const reader = {
      question: async (prompt: string) => {
        prompts.push(prompt);
        const next = typed.shift();
        if (next === undefined) throw new Error("asked once more than typed");
        return next;
      },
    };
    return { reader, prompts };
  }

  const offered = ["postgrest", "postgres"] as const;

  it("shows the choices numbered in the words of the question", async () => {
    const { reader, prompts } = typing("2");
    expect(await terminalAsk(reader)(QUESTIONS.db, offered)).toBe("postgres");
    expect(prompts).toEqual([
      `${QUESTIONS.db.prompt}\n  1. ${QUESTIONS.db.choices.postgrest}\n` +
        `  2. ${QUESTIONS.db.choices.postgres}\n[1] `,
    ]);
  });

  it("takes the first choice when nothing is typed", async () => {
    expect(await terminalAsk(typing("  ").reader)(QUESTIONS.db, offered)).toBe("postgrest");
  });

  it("asks again until a choice's number is typed", async () => {
    const { reader, prompts } = typing("3", "postgres", "0", "2");
    expect(await terminalAsk(reader)(QUESTIONS.db, offered)).toBe("postgres");
    expect(prompts.length).toBe(4);
  });

  it("shows a choice the question doesn't word by its name", async () => {
    const { reader, prompts } = typing("");
    await terminalAsk(reader)({ flag: "x", prompt: "Which?", choices: {} }, ["plain"]);
    expect(prompts).toEqual(["Which?\n  1. plain\n[1] "]);
  });

  it("resolves to nothing when offered nothing", async () => {
    expect(await terminalAsk(null)(QUESTIONS.db, [])).toBe("");
  });

  it("takes the first choice without asking when there is no terminal", async () => {
    expect(await terminalAsk(null)(QUESTIONS.db, offered)).toBe("postgrest");
  });
});
