import { list, plural, size } from "./format";
import { minuteSpan } from "../../minute-span";

export const language = {
  /** This language, named in itself, for the switch that offers it. */
  name: "English",
  /** Its short code, on the header's language button. */
  code: "EN",
};

export const site = {
  /**
   * `name`: the site's (`siteName`). `files`: whether the site takes files. A page prerendered
   * for every site says it without them, which is true of each.
   */
  title: (name: string, files: boolean): string =>
    files
      ? `${name}: online clipboard to share text and files between devices`
      : `${name}: online clipboard to share text between devices`,
  /** Prerendered for every site, so it names no files, which only some take. */
  description:
    "A temporary online clipboard. Paste text, get a private link, open it on any device. Encrypt it in your browser, burn it after reading; it deletes itself when it expires. No account.",
  newClip: "New clip",
  /**
   * The header's language menu, and its button, which shows the code: its name starts with the
   * code too, as a voice command names what it sees.
   */
  languageMenu: "Language",
  languageButton: (code: string, name: string) => `${code} · Language: ${name}`,
  /** The phone header's button that opens the sheet of the rest. */
  menu: "Menu",
  /** Opens a clip by its name: the header's field and the home page's. */
  openClip: {
    label: "Open a clip by name",
    /** Before the home page's field. */
    question: "Have a clip name?",
    /** The tablet header's button that shows the field. */
    search: "Open a clip by name",
    open: "Open",
    hint: "Letters, numbers and dashes. If the clip doesn't exist yet, you'll create it.",
    invalid: "Use letters, numbers and dashes.",
    opens: "Opens {name}",
    opensShort:
      "Opens {name}. Short names are easy to guess: anyone who tries it can read the clip.",
  },
  /** The footer's links to the site's pages on its terms, each by its kind (`LEGAL_LINK_KINDS`). */
  legal: { label: "Legal", privacy: "Privacy", terms: "Terms" },
  /** The footer's button, and the panel it opens, where the site names an address for abuse. */
  reportAbuse: {
    button: "Report abuse",
    title: "Report abuse or ask for a takedown",
    /** The page never puts the clip's link in the mail: it can hold a secret link's key. */
    how: "Send the clip's name and what's wrong to this address. The name is enough: don't send a passphrase or a secret link.",
    copy: "Copy",
    openMail: "Open your mail app",
    /** The mail's subject, filled in for the person. */
    subject: "Abuse report",
  },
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
  dismissAll: "Dismiss all",
  /** Names the region the page's notices stand in, for screen readers. */
  notices: "Notices",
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
  filesOff: "This site doesn't take files.",
};

/** Words about a clip that the home page and the clip page both show. */
export const clipCommon = {
  keptWhileUsed: "Kept while in use",
  shareSeparately: "Share the passphrase separately from the link.",
  /** Under the field of a passphrase being set. */
  newPassphrase: {
    advice: (characters: number) => `Use ${characters} characters or more.`,
    short: (characters: number) => `Short, so easy to guess. Use ${characters} or more.`,
    generate: "Generate one",
    generateAnother: "Generate another",
    /** Of a passphrase the page generated, which the person has nowhere else. */
    copyNow: "Copy it now: it isn't shown again.",
    copy: "Copy",
  },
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
