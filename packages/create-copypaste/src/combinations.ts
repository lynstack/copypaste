// @lynstack/create-copypaste/combinations, this workspace's alone: the hosts the generator is
// known to write well, and how far each is proven, which CI and the docs read.
import { NO_FILE_STORE } from "@copypaste/config/define";
import type { PackageManager } from "@copypaste/config/variables";
import { NO_LIVE_SYNC } from "@copypaste/protocol/realtime-drivers";
import { QUESTIONS } from "./create.ts";
import type { HostSelection } from "./selection.ts";

/**
 * How far a combination is proven: `e2e`, the end-to-end suites run on it (the reference host in
 * the workspace, and the same choices standalone on the packed package); `build`, a project of its
 * own generated with it installs, typechecks, builds and migrates a Postgres in Docker, and on
 * Node its Compose files pass Docker's check (`pnpm test:combinations`).
 */
export type Proof = "e2e" | "build";

/** A combination, by its name; `packageManager` installs it when it is built as its own project. */
export type Combination = {
  name: string;
  selection: HostSelection;
  packageManager: PackageManager;
  proof: Proof;
};

/** Every driver at once, the reference host's (apps/host-next), on either local stack. */
export const EVERY_DRIVER: Combination = {
  name: "every-driver",
  selection: {
    framework: "next",
    runtimes: ["vercel", "node"],
    db: ["postgrest", "postgres"],
    storage: ["s3"],
    realtime: ["supabase", "copypaste"],
  },
  packageManager: "npm",
  proof: "e2e",
};

/** Each combination, by a name that says what it is for. */
export const COMBINATIONS: readonly Combination[] = [
  EVERY_DRIVER,
  {
    name: "supabase-on-vercel",
    selection: {
      framework: "next",
      runtimes: ["vercel"],
      db: ["postgrest"],
      storage: ["s3"],
      realtime: ["supabase"],
    },
    packageManager: "npm",
    proof: "build",
  },
  {
    name: "self-hosted-on-node",
    selection: {
      framework: "next",
      runtimes: ["node"],
      db: ["postgres"],
      storage: ["s3"],
      realtime: ["copypaste"],
    },
    packageManager: "pnpm",
    proof: "build",
  },
  {
    name: "without-live-sync",
    selection: {
      framework: "next",
      runtimes: ["node"],
      db: ["postgres"],
      storage: ["s3"],
      realtime: [],
    },
    packageManager: "npm",
    proof: "build",
  },
  {
    name: "without-files",
    selection: {
      framework: "next",
      runtimes: ["vercel"],
      db: ["postgrest"],
      storage: [],
      realtime: ["supabase"],
    },
    packageManager: "pnpm",
    proof: "build",
  },
];

type Question = keyof typeof QUESTIONS;

/** The choices `named` of an axis, or `none` alone for an axis that names none. */
function namedOr(named: readonly string[], none: string): readonly [string, ...string[]] {
  const [first, ...more] = named;
  return first === undefined ? [none] : [first, ...more];
}

/**
 * What each question is answered with for a combination: the choices it names of that axis, no
 * file store for one naming no storage driver and no live sync for one naming no realtime driver.
 */
const ANSWERS_OF: Record<Question, (combination: Combination) => readonly [string, ...string[]]> = {
  runtime: ({ selection }) => selection.runtimes,
  db: ({ selection }) => selection.db,
  storage: ({ selection }) => namedOr(selection.storage, NO_FILE_STORE),
  realtime: ({ selection }) => namedOr(selection.realtime, NO_LIVE_SYNC),
  packageManager: ({ packageManager }) => [packageManager],
};

/**
 * The answer to each question that writes `combination`, as its flags name them. Throws on a
 * combination naming several choices of an axis, which a person's host can't (every-driver).
 */
export function combinationAnswers(combination: Combination): Record<Question, string> {
  const answers = Object.entries(ANSWERS_OF).map(([question, answersOf]) => {
    const [answer, ...more] = answersOf(combination);
    if (more.length > 0) {
      throw new Error(`${combination.name} names no single ${question}: no flags write it`);
    }
    return [question, answer];
  });
  return Object.fromEntries(answers) as Record<Question, string>;
}

/** The flags `create-copypaste` writes `combination` with, as a person would run it. */
export const combinationFlags = (combination: Combination): string[] =>
  Object.entries(combinationAnswers(combination)).flatMap(([question, answer]) => [
    `--${QUESTIONS[question as Question].flag}`,
    answer,
  ]);
