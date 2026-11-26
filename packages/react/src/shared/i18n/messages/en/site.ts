import { SITE_NAME } from "#/shared/config";
import { list, plural, size } from "./format";
import { minuteSpan } from "../../minute-span";

export const language = {
  /** This language, named in itself, for the switch that offers it. */
  name: "English",
};

export const site = {
  title: `${SITE_NAME}: share text and files between devices`,
  description:
    "A temporary online clipboard. Paste text or files, get a private link, open it anywhere. Clips expire automatically.",
  newClip: "New clip",
  footer: "Clips are deleted automatically when they expire. Anyone with the link can open a clip.",
  /** Before the operator's address, which follows as a link. */
  reportAbuse: "Report abuse or ask for a takedown:",
  newVersion: {
    available: "A new version of the site is out. Reload the page to use it.",
    reload: "Reload",
  },
};

export const theme = {
  label: "Theme",
  button: (choice: string) => `Theme: ${choice}`,
  light: "Light",
  dark: "Dark",
  system: "System",
};

export const common = {
  /** A clip name given as an example: letters, numbers and dashes. */
  exampleClipName: "my-clip",
  copied: "Copied",
  copyFailed: "Couldn't copy",
  dismiss: "Dismiss",
  showPassphrase: "Show passphrase",
  hidePassphrase: "Hide passphrase",
  share: "Share",
  somethingWrong: "Something went wrong",
  cancel: "Cancel",
  close: "Close",
  retry: "Retry",
  tryAgain: "Try again",
  createClip: "Create a clip",
  noFreeName: "Could not find a free clip name. Please try again.",
};

export const errorPage = {
  hint: "Try again. If it keeps happening, reload the page.",
};

export const time = {
  daysHours: (d: number, h: number) => `${d}d ${h}h`,
  hoursMinutes: (h: number, m: number) => `${h}h ${m}m`,
  /** A lifetime or added time: "15 minutes", "1 hour", "7 days". */
  span: (minutes: number) => {
    const { count, unit } = minuteSpan(minutes);
    return plural(count, unit);
  },
  added: (minutes: number) => {
    const { count, unit } = minuteSpan(minutes);
    return `+${count}${unit[0]}`;
  },
};

export const files = {
  skippedEmpty: (names: string[]) => `Skipped ${list(names)}: empty files can't be attached.`,
  skippedTooBig: (names: string[], maxBytes: number) =>
    `Skipped ${list(names)}: files can be up to ${size(maxBytes)}.`,
  skippedOverLimit: (count: number, maxFiles: number) =>
    `A clip holds up to ${maxFiles} files, so ${count} ${count === 1 ? "file was" : "files were"} skipped.`,
};

/** Words about a clip that the home page and the clip page both show. */
export const clipCommon = {
  keptWhileUsed: "Kept while in use",
  shareSeparately: "Share the passphrase separately from the link.",
  moveToFile: "Move text to a file",
  sizeOf: (used: string, limit: string) => `${used} of ${limit}`,
  sizeOver: (used: string, limit: string) => `${used}, over the ${limit} limit`,
  pastedAsFile: (name: string, maxBytes: number) =>
    `The pasted text is over ${size(maxBytes)}, so it was attached as ${name}.`,
  movedToFile: (name: string) => `Your text was moved into ${name}.`,
  burn: {
    label: "Burn after read",
    hint: "Deleted the first time someone else opens it.",
  },
};
