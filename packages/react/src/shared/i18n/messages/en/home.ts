import { plural, size } from "./format";

/** What the site does that only some sites do, which the home page speaks of. */
export type HostOffers = { files: boolean; liveSync: boolean };

export const home = {
  /** The page's one `h1`, naming what the site is in the words people search for. */
  headline: "Online clipboard: paste here, open anywhere",
  /** `files`: whether the site takes files, as each of the words below that take it. */
  intro: (files: boolean): string =>
    files
      ? "Move text, screenshots and files between devices with one link. No account, and it deletes itself when it expires."
      : "Move text between devices with one link. No account, and it deletes itself when it expires.",
  steps: {
    title: "How it works",
    items: [
      {
        title: "Paste",
        body: ({ files }: HostOffers): string =>
          files ? "Type or paste text, or drop in files and screenshots." : "Type or paste text.",
      },
      {
        title: "Share the link",
        body: (_: HostOffers): string => "Copy it, or scan its QR code with another device.",
      },
      {
        title: "Open anywhere",
        body: ({ liveSync }: HostOffers): string =>
          liveSync
            ? "Every open device stays in sync until the clip expires."
            : "Open the link on the other device to see it, until the clip expires.",
      },
    ],
  },
  features: {
    title: "Features",
    intro: "Private by default, and kept no longer than you need.",
    /** In `FEATURES`' order (the home page's): what only some sites do comes last. */
    items: [
      {
        title: "End-to-end encryption",
        body: "Encrypted in your browser with a passphrase or a secret link. The server only ever holds ciphertext.",
      },
      {
        title: "Burn after reading",
        body: "The clip is deleted the moment it's opened. Nobody reads it twice.",
      },
      {
        title: "Expires on its own",
        body: "Pick how long it lasts. Once it expires, it's deleted for good.",
      },
      {
        title: "Read-only and send-only links",
        body: "Let someone only read the clip, or only send text into it.",
      },
      {
        title: "Live sync",
        body: "Type on one device and see it on the other as you type.",
      },
      {
        title: "Files and screenshots",
        body: "Paste a screenshot or drop files in beside the text.",
      },
    ],
  },
  faq: {
    title: "Frequently asked questions",
    items: [
      {
        question: "How long is a clip kept?",
        answer:
          "As long as you choose when you make it. Once it expires, it's deleted from the server.",
      },
      {
        question: "Who can read my clip?",
        answer:
          "Anyone with its link, or who guesses its name. Turn on encryption and nobody can read it without the passphrase or the secret link, not even the server.",
      },
      {
        question: "Do I need an account?",
        answer: "No. Open the page, paste, and send the link.",
      },
      {
        question: "How does burn after reading work?",
        answer:
          "Whoever opens the link sees an Open button. Pressing it shows the clip and deletes it from the server at the same moment.",
      },
      {
        question: "Can I use it on my phone?",
        answer:
          "Yes. Open the link in any browser, or scan the clip's QR code instead of typing it.",
      },
    ],
  },
  create: {
    label: "Text to share",
    placeholder: (files: boolean): string =>
      files ? "Paste text or a screenshot to share…" : "Paste text to share…",
    tooLarge: (maxBytes: number, files: boolean) =>
      files
        ? `Your text is over ${size(maxBytes)}. Shorten it, or move it into a file.`
        : `Your text is over ${size(maxBytes)}. Shorten it.`,
    attached: "Attached files",
    remove: (name: string) => `Remove ${name}`,
    expires: "Expires",
    unused: (days: number) => `after ${plural(days, "day")} unused`,
    after: (span: string) => `in ${span}`,
    expiresAfter: (span: string) => `Expires in ${span}`,
    /** The encryption chip, its panel and its choices; the chip names the one chosen. */
    encryption: {
      label: "Encryption",
      off: "Off",
      passphrase: "Passphrase",
      secretLink: "Secret link",
    },
    /** Create pressed with a passphrase chosen and none typed. */
    passphraseMissing: "Type a passphrase, or turn encryption off.",
    secretLinkHint: "Encrypt with a key the clip's link carries: only its full link opens it.",
    create: "Create clip",
    creating: "Creating…",
    retrying: "The server hasn't created the clip yet. Trying again…",
    hint: (files: number, eachLimit: string) =>
      `Paste or drop files to attach them (up to ${files}, ${eachLimit} each). Tip: press Ctrl/⌘ + Enter.`,
    hintNoFiles: "Tip: press Ctrl/⌘ + Enter.",
  },
  /** What another app shared with the installed app, waiting to be added to a new clip. */
  shared: {
    title: "Shared from another app",
    /** Under the title at the top of the paste box, filled with a share as the page opened. */
    filledNote: "Nothing is sent until you create the clip",
    noText: "No text",
    files: (n: number) => plural(n, "file"),
    add: "Add to clip",
    discard: "Discard",
    /** Said once a share was added to the form. */
    added: "Added. Choose the clip's options, then create it.",
    /** `why`: the file problem's own words, a sentence or more. */
    notAdded: (why: string) => `Nothing was added. ${why}`,
    failed: "What you shared didn't arrive. Share it again.",
    tooLarge: (maxBytes: number) =>
      `What you shared is over ${size(maxBytes)}. Attach it on this page instead.`,
  },
};
