import type { EnvSection } from "./env-variable.ts";

/** The site's own settings: how it names, words, colors and reaches itself, and who may see it. */
export const SITE_SECTION: EnvSection = {
  title: "Site",
  intro: [],
  blocks: [
    [
      {
        name: "SITE_NAME",
        comment: [
          "Optional. Read at build. The site's name, e.g. Acme Paste, at most 40 characters: shown in",
          "the header and footer, the tab's title, link previews and the installed app. Empty, CopyPaste.",
        ],
        readAtBuild: true,
      },
      {
        name: "DEFAULT_LANGUAGE",
        comment: [
          "Optional. Read at build. The site's language, en or vi: what a reader gets who hasn't picked",
          "one and whose browser's the site doesn't speak, and whose home page is at the root (the other",
          "is at /?lang=…). Empty, en.",
        ],
        readAtBuild: true,
      },
      {
        name: "BRAND_COLOR_LIGHT",
        comment: [
          "Optional. Read at build. The site's color in the light theme, in hex or OKLCH, e.g. #006b55: its",
          "buttons, links and focus ring. Text in it must read 4.5:1 on the theme's surfaces and on its own",
          "tints, or the build fails saying where and by how much. Empty, the app's.",
        ],
        readAtBuild: true,
      },
      {
        name: "BRAND_COLOR_DARK",
        comment: [
          "Optional. Read at build. The same in the dark theme, e.g. #5fceb3, lighter to read on its dark",
          "surfaces. Empty, the app's.",
        ],
        readAtBuild: true,
      },
      {
        name: "SITE_URL",
        comment: [
          "Optional. Read at build. The address the site is reached at, e.g. https://paste.example.com,",
          "for absolute URLs in page metadata (the home page's hreflang links and link previews) and",
          "in sitemap.xml and robots.txt. Empty, Vercel's production domain",
          "(VERCEL_PROJECT_PRODUCTION_URL), else http://localhost:27100: set it where neither fits.",
        ],
        readAtBuild: true,
      },
      {
        name: "COPYPASTE_BASE_PATH",
        comment: [
          "Optional. Read at build. The path the app is mounted under, e.g. /paste: its pages, API",
          "and files are served below it, and its cookies scoped to it. Empty, at the root.",
        ],
        readAtBuild: true,
      },
      {
        name: "ABUSE_CONTACT_EMAIL",
        comment: [
          "Optional. Read at build. Where to report abuse or ask for a takedown, e.g. abuse@example.com,",
          "which every page's footer offers under Report abuse. Empty, none is offered.",
        ],
        readAtBuild: true,
      },
      {
        name: "PRIVACY_POLICY_URL",
        comment: [
          "Optional. Read at build. The site's privacy policy, which every page's footer links to: an",
          "https:// address, or a path on this site such as /privacy. Empty, no link.",
        ],
        readAtBuild: true,
      },
      {
        name: "TERMS_URL",
        comment: [
          "Optional. Read at build. The site's terms of use, linked the same way. Empty, no link.",
        ],
        readAtBuild: true,
      },
      {
        name: "SITE_PASSWORD",
        comment: [
          "Optional. Locks the whole site: every visitor gets only a password page until they enter it.",
          "Empty, the site is open. Use a long password: wrong attempts are slowed, not limited. Changing",
          "it locks out every browser that entered the old one.",
        ],
      },
    ],
  ],
};
