import { plural, size } from "./format";

export const home = {
  headline: "Paste here. Open anywhere.",
  intro:
    "A temporary clipboard between your devices and the people you work with. Keep snippets, files and secrets out of your chat history.",
  steps: {
    title: "How it works",
    items: [
      { title: "Paste", body: "Type or paste text, or drop in files and screenshots." },
      { title: "Share the link", body: "Copy it, or scan its QR code with another device." },
      { title: "Open anywhere", body: "Every open device stays in sync until the clip expires." },
    ],
  },
  create: {
    label: "Text to share",
    placeholder: "Paste text or a screenshot to share…",
    tooLarge: (maxBytes: number) =>
      `Your text is over ${size(maxBytes)}. Shorten it, or move it into a file.`,
    attached: "Attached files",
    remove: (name: string) => `Remove ${name}`,
    options: "Options",
    expires: "Expires",
    unused: (days: number) => `after ${plural(days, "day")} unused`,
    after: (span: string) => `in ${span}`,
    expiresAfter: (span: string) => `Expires in ${span}`,
    passphraseSet: "Passphrase",
    passphrase: "Passphrase (optional)",
    secretLink: "Secret link",
    secretLinkHint: "Encrypt with a key the clip's link carries: only its full link opens it.",
    create: "Create clip",
    creating: "Creating…",
    retrying: "The server hasn't created the clip yet. Trying again…",
    hint: (files: number, eachLimit: string) =>
      `Paste or drop files to attach them (up to ${files}, ${eachLimit} each). Tip: press Ctrl/⌘ + Enter.`,
  },
  open: {
    label: "Open by name",
    open: "Open",
    hint: "Letters, numbers and dashes. If the clip doesn't exist yet, you'll create it.",
    invalid: "Use letters, numbers and dashes.",
    opens: "Opens {name}",
    opensShort:
      "Opens {name}. Short names are easy to guess: anyone who tries it can read the clip.",
  },
};
