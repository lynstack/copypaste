import type { ChoicesMatch, HostChoices } from "./choices.ts";

/** A line of a comment: shown to every host, or only to those `when` matches. */
export type CommentLine = string | { when: ChoicesMatch; line: string };

/** A variable of a host's .env.example: its comment's lines, its example value, when it is read. */
export type EnvVariable = {
  name: string;
  /** The lines of the comment above it, without their "# ". */
  comment: readonly CommentLine[];
  /** What .env.example sets it to; empty when absent. A function picks it from the choices. */
  value?: string | ((choices: HostChoices) => string);
  /** Fixed into the build by `next build`: its comment says "Read at build.". */
  readAtBuild?: true;
  /** Whether a host of `choices` reads it; absent, every host does. */
  when?: ChoicesMatch;
};

/** A titled part of .env.example: lines under its title, then blocks a blank line apart. */
export type EnvSection = {
  /** Its title, or what it is titled for a host of some choices. */
  title: string | ((choices: HostChoices) => string);
  intro: readonly CommentLine[];
  blocks: readonly (readonly EnvVariable[])[];
};
