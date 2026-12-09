// What `create-copypaste <folder>` asks and makes: a host of one choice per axis, a project of
// its own, in a folder that holds nothing yet.
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DB_DRIVERS, NO_FILE_STORE, STORAGE_CHOICES } from "@copypaste/config/define";
import { PACKAGE_MANAGERS, type PackageManager } from "@copypaste/config/variables";
import { NO_LIVE_SYNC, REALTIME_CHOICES } from "@copypaste/protocol/realtime-drivers";
import { planOfHost } from "./host-folder.ts";
import { HOST_PACKAGE_VERSIONS } from "./host-packages.ts";
import { PACKAGE_MANAGER_USE } from "./package-managers.ts";
import { FRAMEWORKS, RUNTIMES, type StandaloneSpec } from "./selection.ts";
import { writeHost } from "./write-host.ts";

/** An axis the person picks one choice of, each with the words that say what it is. */
export type Question<C extends string = string> = {
  flag: string;
  prompt: string;
  choices: Readonly<Record<C, string>>;
};

/** What a person picks, by the flag that can name it instead. */
export const QUESTIONS = {
  runtime: {
    flag: "runtime",
    prompt: "Where will it run?",
    choices: { vercel: "Vercel", node: "A Node server of your own, in Docker" },
  },
  db: {
    flag: "db",
    prompt: "How does it reach its database?",
    choices: {
      postgrest: "Through a Supabase project's REST API",
      postgres: "Straight to a Postgres of your own",
    },
  },
  storage: {
    flag: "storage",
    prompt: "Where do attached files live?",
    choices: {
      s3: "An S3-compatible bucket (Cloudflare R2, AWS S3, Supabase Storage, …)",
      [NO_FILE_STORE]: "Nowhere: the site takes no files, and clips hold text alone",
    },
  },
  realtime: {
    flag: "realtime",
    prompt: "What carries live sync?",
    choices: {
      supabase: "Supabase Realtime",
      copypaste: "CopyPaste's realtime server, run from its image",
      [NO_LIVE_SYNC]: "Nothing: pages still save and load, and catch up when looked at",
    },
  },
  packageManager: {
    flag: "package-manager",
    prompt: "Which package manager installs it?",
    choices: { npm: "npm", pnpm: "pnpm" },
  },
} satisfies Record<string, Question>;

/** Each question's flag as `parseArgs` takes it: one string each. */
export const QUESTION_OPTIONS = Object.fromEntries(
  Object.values(QUESTIONS).map(({ flag }) => [flag, { type: "string" as const }]),
);

/**
 * The answers flags give, by question, out of what `parseArgs` read with `QUESTION_OPTIONS`; a
 * flag left out is left out.
 */
export function flaggedAnswers(
  values: Readonly<Record<string, string | boolean | undefined>>,
): Partial<Record<keyof typeof QUESTIONS, string>> {
  const named = Object.entries(QUESTIONS).map(([key, { flag }]) => [key, values[flag]] as const);
  return Object.fromEntries(named.filter(([, value]) => typeof value === "string"));
}

/** The choices of each question, in the order offered: the axes' own, so none is missed. */
const OFFERED = {
  runtime: RUNTIMES,
  db: DB_DRIVERS,
  storage: STORAGE_CHOICES,
  realtime: REALTIME_CHOICES,
  packageManager: PACKAGE_MANAGERS,
} as const;

/** The order each question offers its choices in, given the package manager that ran this. */
const OFFERED_FOR: Record<keyof typeof OFFERED, (running: PackageManager) => readonly string[]> = {
  runtime: () => OFFERED.runtime,
  db: () => OFFERED.db,
  storage: () => OFFERED.storage,
  realtime: () => OFFERED.realtime,
  // The one that ran this first, as the default.
  packageManager: (running) => [running, ...PACKAGE_MANAGERS.filter((name) => name !== running)],
};

type Answers = { [Q in keyof typeof OFFERED]: (typeof OFFERED)[Q][number] };

/** Asks `question`, offering `choices`, the first the default; resolves to the one picked. */
export type Ask = (question: Question, choices: readonly string[]) => Promise<string>;

/** What reads a line the person types after a prompt: the terminal's readline. */
export type LineReader = { question: (prompt: string) => Promise<string> };

/**
 * Asks on `reader` with the choices numbered in the question's words (a choice it doesn't word,
 * by its name), the first the default, until a number or nothing is typed; with no reader
 * (--yes, or no terminal), takes the default. Offered none, it resolves to "".
 */
export function terminalAsk(reader: LineReader | null): Ask {
  return async (question, choices) => {
    const [byDefault = ""] = choices;
    if (reader === null) return byDefault;
    const words = question.choices as Readonly<Record<string, string>>;
    const lines = choices.map((choice, at) => `  ${at + 1}. ${words[choice] ?? choice}`);
    for (;;) {
      const answer = (
        await reader.question(`${question.prompt}\n${lines.join("\n")}\n[1] `)
      ).trim();
      if (answer === "") return byDefault;
      const picked = choices[Number(answer) - 1];
      if (picked !== undefined) return picked;
    }
  };
}

/** Whether `value` is one of `choices`. */
const isOneOf = <C extends string>(choices: readonly C[], value: string): value is C =>
  (choices as readonly string[]).includes(value);

/**
 * Each answer: the one its flag names, else the one `ask` gets, of those offered for
 * `packageManager` (the one that ran this). Throws on a flag naming no choice offered.
 */
export async function collectAnswers(
  flags: Partial<Record<keyof typeof OFFERED, string>>,
  ask: Ask,
  packageManager: PackageManager,
): Promise<Answers> {
  const answers: Partial<Record<keyof typeof OFFERED, string>> = {};
  for (const key of Object.keys(OFFERED) as (keyof typeof OFFERED)[]) {
    const offered = OFFERED_FOR[key](packageManager);
    const named = flags[key];
    if (named !== undefined && !offered.includes(named)) {
      throw new Error(`--${QUESTIONS[key].flag} must be one of ${offered.join(", ")}`);
    }
    answers[key] = named ?? (await ask(QUESTIONS[key], offered));
  }
  return answers as Answers;
}

/**
 * The host `answers` make: one choice per axis, a project of its own, installed as they say. One
 * answering no file store installs no storage driver, and one answering no live sync no realtime
 * driver.
 */
export function answeredHost(answers: Answers): StandaloneSpec {
  return {
    placement: "standalone",
    selection: {
      framework: FRAMEWORKS[0],
      runtimes: [answers.runtime],
      db: [answers.db],
      storage: answers.storage === NO_FILE_STORE ? [] : [answers.storage],
      realtime: answers.realtime === NO_LIVE_SYNC ? [] : [answers.realtime],
    },
    packageManager: answers.packageManager,
  };
}

/** A folder name a package may take: lowercase letters and digits, then `-`, `.`, `_` too. */
const PACKAGE_NAME = /^[a-z0-9][a-z0-9._-]*$/;

/** The unscoped packages a host installs, whose names its own package can't take. */
const TAKEN_NAMES: ReadonlySet<string> = new Set(Object.keys(HOST_PACKAGE_VERSIONS));

/**
 * Throws unless `folder`'s name can name the host's package: lowercase, and none of the
 * packages it installs, which npm would refuse to install into it.
 */
export function assertPackageName(folder: string): void {
  const name = path.basename(folder);
  if (!PACKAGE_NAME.test(name)) {
    throw new Error(`${name} can't name a package: use lowercase letters, digits, - . and _`);
  }
  if (TAKEN_NAMES.has(name)) {
    throw new Error(`${name} names a package the host installs: pick another folder name`);
  }
}

/**
 * Writes `host` into `folder`, a new folder or an empty one, with the package at `copypaste`.
 * Every file is planned before any is written; a failure while writing leaves the folder as it
 * was (removed, if this made it). Throws, writing nothing, when the folder's name can't name the
 * package or the folder holds a file: a host never writes over a project's own files.
 */
export function createHost(folder: string, host: StandaloneSpec, copypaste?: string): void {
  assertPackageName(folder);
  const existed = existsSync(folder);
  if (existed && readdirSync(folder).length > 0) {
    throw new Error(`${folder} isn't empty: name a new folder`);
  }
  const plan = planOfHost(folder, host, copypaste);
  // The first folder it makes, the folder or one above it, which a failure removes.
  let made: string | undefined;
  try {
    made = mkdirSync(folder, { recursive: true });
    writeHost(folder, plan);
  } catch (error) {
    if (existed)
      for (const entry of readdirSync(folder))
        rmSync(path.join(folder, entry), { recursive: true });
    else if (made !== undefined) rmSync(made, { recursive: true, force: true });
    throw error;
  }
}

/** The package manager that runs this, by the user agent it sets; npm if it is none of ours. */
export function packageManagerRunning(userAgent: string | undefined): PackageManager {
  const name = /^([\w-]+)\//.exec(userAgent ?? "")?.[1] ?? "";
  return isOneOf(PACKAGE_MANAGERS, name) ? name : "npm";
}

/** What to do next in `folder`, from the folder `from`, as `packageManager` runs it. */
export function nextSteps(folder: string, from: string, packageManager: PackageManager): string {
  const { install, run } = PACKAGE_MANAGER_USE[packageManager];
  return `Wrote ${folder}. Next:

  cd ${path.relative(from, folder) || "."}
  ${install}
  cp .env.example .env.local   # then fill it in
  ${run("db:migrate")}
  ${run("dev")}

Its README.md has every step, and how to deploy it.
`;
}
