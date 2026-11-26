// @copypaste/config/variables: every environment variable a host may read, with what its
// .env.example says of each and which hosts read it, so a host's file lists only its own.
import { APP_SECTIONS } from "./app-sections.ts";
import { outsideWorkspace, type HostChoices } from "./choices.ts";
import { DRIVER_SECTIONS } from "./driver-sections.ts";
import type { CommentLine, EnvSection, EnvVariable } from "./env-variable.ts";
import { LIMIT_SECTIONS } from "./limit-sections.ts";
import { REALTIME_ENV_HEADER, REALTIME_VARIABLES } from "./realtime-variables.ts";

export { PACKAGE_MANAGERS, type HostChoices, type PackageManager } from "./choices.ts";
export type { EnvSection, EnvVariable } from "./env-variable.ts";

/** .env.example's sections, in its order. */
export const ENV_SECTIONS: readonly EnvSection[] = [
  ...APP_SECTIONS,
  ...LIMIT_SECTIONS,
  ...DRIVER_SECTIONS,
];

/** Where docs/ is, for a host outside this repository, whose own folder has none. */
const DOCS_LINE: CommentLine = {
  when: outsideWorkspace,
  line: "Paths under docs/ are CopyPaste's: https://github.com/lynstack/copypaste/tree/main/docs",
};

/** The lines heading .env.example. */
const ENV_HEADER: readonly CommentLine[] = [
  "CopyPaste settings. Copy this file to .env (or .env.local) and fill it in; docs/configuration.md",
  "walks through it. The server reads each variable when it first needs it, so a missing one",
  'fails only what uses it. Those marked "Read at build" are fixed into the build: changing one',
  "means building again. An optional variable left empty keeps its default. Every value given",
  "is an example to replace: a secret left as it is here is known to anyone who reads this file.",
  DOCS_LINE,
];

/** `lines` as comment lines, each shown to a host of `choices`. */
const commented = (lines: readonly CommentLine[], choices: HostChoices) =>
  lines
    .flatMap((line) => (typeof line === "string" ? [line] : line.when(choices) ? [line.line] : []))
    .map((line) => `# ${line}`);

const readBy = (choices: HostChoices) => (variable: EnvVariable) =>
  variable.when?.(choices) ?? true;

/** Every variable a host of `choices` reads, in .env.example's order. */
export function variablesOf(choices: HostChoices): EnvVariable[] {
  return ENV_SECTIONS.flatMap((section) => section.blocks.flat()).filter(readBy(choices));
}

/** The names of the variables a host of `choices` reads that `next build` fixes into it. */
export function readAtBuildOf(choices: HostChoices): string[] {
  return variablesOf(choices)
    .filter((variable) => variable.readAtBuild)
    .map((variable) => variable.name);
}

function variableLines(variable: EnvVariable, choices: HostChoices): string[] {
  const value = typeof variable.value === "function" ? variable.value(choices) : variable.value;
  return [...commented(variable.comment, choices), `${variable.name}=${value ?? ""}`];
}

/**
 * The .env.example of a host of `choices`: each section of a variable it reads, with only those
 * variables, and each driver setting set to the driver it must name.
 */
export function envExample(
  choices: HostChoices,
  sections: readonly EnvSection[] = ENV_SECTIONS,
): string {
  const parts = [commented(ENV_HEADER, choices).join("\n")];
  for (const section of sections) {
    const blocks = section.blocks
      .map((block) => block.filter(readBy(choices)))
      .filter((block) => block.length > 0);
    if (blocks.length === 0) continue;
    const title = typeof section.title === "string" ? section.title : section.title(choices);
    const head = [`# ===== ${title} =====`, ...commented(section.intro, choices)].join("\n");
    const body = blocks.map((block) => block.flatMap((v) => variableLines(v, choices)).join("\n"));
    parts.push(head, ...body);
  }
  return `${parts.join("\n\n")}\n`;
}

/**
 * The .env.example of the realtime server a host of `choices` runs beside it: apps/realtime-node's
 * in the workspace, or the one a host outside it runs from its image.
 */
export function realtimeEnvExample(choices: HostChoices): string {
  const header = commented([...REALTIME_ENV_HEADER, DOCS_LINE], choices).join("\n");
  const variables = REALTIME_VARIABLES.filter(readBy(choices)).flatMap((variable) =>
    variableLines(variable, choices),
  );
  return `${header}\n\n${variables.join("\n")}\n`;
}
