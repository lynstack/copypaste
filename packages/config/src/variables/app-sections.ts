import { NO_FILE_STORE } from "../storage-settings.ts";
import {
  chosenStorage,
  inWorkspace,
  not,
  onSupabaseProject,
  supabaseParts,
  outsideWorkspace,
  realtimeOn,
  withFiles,
  withLiveSync,
  storageOn,
  type ChoicesMatch,
} from "./choices.ts";
import type { EnvSection } from "./env-variable.ts";

const filesInWorkspace: ChoicesMatch = (choices) => withFiles(choices) && inWorkspace(choices);
const filesOutsideWorkspace: ChoicesMatch = (choices) =>
  withFiles(choices) && outsideWorkspace(choices);

/** The app's own settings: its Supabase project, cleanup, file store and site. */
export const APP_SECTIONS: readonly EnvSection[] = [
  {
    // Named for what of Supabase's the host runs: its database's API, its Realtime, both or none;
    // a host without live sync on a database elsewhere reads nothing here.
    title: (choices) =>
      withLiveSync(choices)
        ? {
            both: "Database and live sync (Supabase)",
            db: "Database (Supabase) and live sync",
            realtime: "Live sync (Supabase)",
            none: "Live sync",
          }[supabaseParts(choices)]
        : "Database (Supabase)",
    intro: [],
    blocks: [
      [
        {
          name: "NEXT_PUBLIC_SUPABASE_URL",
          comment: ["Required. Read at build. Project settings -> API -> Project URL."],
          value: "https://your-project.supabase.co",
          readAtBuild: true,
          when: onSupabaseProject,
        },
        {
          name: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
          comment: [
            "Required. Read at build. The publishable key, sb_publishable_... (Project settings -> API",
            "Keys). The browser uses it only to join a clip's private live-sync channel: RLS refuses it",
            "every table.",
          ],
          value: "sb_publishable_...",
          readAtBuild: true,
          when: realtimeOn("supabase"),
        },
        {
          name: "SUPABASE_SECRET_KEY",
          comment: [
            "Required. Server only, never shown to the browser: a secret key, sb_secret_... (Project",
            "settings -> API Keys), which acts as the service_role role and bypasses RLS. Every read and",
            "write of a clip goes through it, unless POSTGREST_URL or DB_DRIVER=postgres below names",
            "another way to the database; and the server sends live sync's announcements to Supabase",
            "Realtime with it.",
          ],
          value: "sb_secret_...",
          when: onSupabaseProject,
        },
        {
          name: "REALTIME_SIGNING_KEY",
          comment: [
            'Required for live sync. Server only. An ES256 private key as a JWK (with "kid") that signs',
            "short-lived tokens for the private live-sync channels.",
            {
              when: realtimeOn("supabase"),
              line: "Generate one (`npx supabase gen signing-key --algorithm ES256`), import it in Supabase under",
            },
            {
              when: realtimeOn("supabase"),
              line: "Settings -> JWT Keys -> Create Standby Key, then Rotate to it.",
            },
            {
              when: not(realtimeOn("supabase")),
              line: "Generate one: `npx supabase gen signing-key --algorithm ES256`.",
            },
            {
              when: realtimeOn("copypaste"),
              line: 'The realtime server takes only its public half: the same JSON without "d".',
            },
          ],
          value: '{"kty":"EC","crv":"P-256","d":"...","x":"...","y":"...","kid":"..."}',
          when: withLiveSync,
        },
        {
          name: "REALTIME_TOPIC_SECRET",
          comment: [
            "Required for live sync. Server only. At least 32 random characters (`openssl rand -base64 32`)",
            "that clip names are hashed with into channel names, so a channel never gives its clip's name",
            "away. Changing it moves every clip to a new channel: open devices rejoin within the hour.",
          ],
          value: "replace-with-openssl-rand-base64-32",
          when: withLiveSync,
        },
      ],
    ],
  },
  {
    title: "Cleanup",
    intro: [],
    blocks: [
      [
        {
          name: "CRON_SECRET",
          comment: [
            "Required for the daily cleanup; unset, every call to it is refused. At least 32 random",
            "characters (`openssl rand -base64 32`) that its scheduler sends as a Bearer token to",
            {
              when: inWorkspace,
              line: "/api/cron/cleanup: Vercel Cron on Vercel, the cleanup container in compose.yml with Docker.",
            },
            {
              when: outsideWorkspace,
              line: "/api/cron/cleanup: Vercel Cron on Vercel (vercel.json), compose.yml's cleanup on Docker.",
            },
          ],
          value: "replace-with-openssl-rand-base64-32",
        },
      ],
    ],
  },
  {
    title: "File storage",
    intro: [
      {
        when: filesInWorkspace,
        line: "Where attached files live. docs/file-storage.md says how to set each store up;",
      },
      { when: filesInWorkspace, line: "`pnpm test:storage` checks the one these name." },
      {
        when: filesOutsideWorkspace,
        line: "Where attached files live. docs/file-storage.md says how to set each store up.",
      },
      { when: not(withFiles), line: "Where attached files live: nowhere. docs/file-storage.md." },
    ],
    blocks: [
      [
        {
          name: "STORAGE_DRIVER",
          comment: [
            {
              when: withFiles,
              line: "The store's API: s3, which Cloudflare R2, AWS S3, Supabase Storage, SeaweedFS and MinIO all",
            },
            {
              when: withFiles,
              line: `speak. Unset or ${NO_FILE_STORE}, the site takes no files, and reads none of the settings below.`,
            },
            {
              when: not(withFiles),
              line: `${NO_FILE_STORE}: this host installs no storage driver, so the site takes no files: clips hold text`,
            },
            { when: not(withFiles), line: "alone." },
          ],
          value: chosenStorage,
        },
      ],
      [
        {
          name: "S3_ENDPOINT",
          comment: [
            "Any S3-compatible bucket and a key with read and write on it. docs/file-storage.md has each",
            "store's values; for Cloudflare R2 (R2 -> Manage API tokens, Object Read & Write):",
            "  S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com  S3_REGION=auto",
            "  S3_FORCE_PATH_STYLE=true",
            "The S3 API's URL, with any path it needs, e.g. https://s3.us-east-1.amazonaws.com or",
            "https://<project-ref>.storage.supabase.co/storage/v1/s3",
          ],
          when: storageOn("s3"),
        },
        {
          name: "S3_REGION",
          comment: [],
          when: storageOn("s3"),
        },
        {
          name: "S3_BUCKET",
          comment: [],
          when: storageOn("s3"),
        },
        {
          name: "S3_ACCESS_KEY_ID",
          comment: [],
          when: storageOn("s3"),
        },
        {
          name: "S3_SECRET_ACCESS_KEY",
          comment: [],
          when: storageOn("s3"),
        },
        {
          name: "S3_FORCE_PATH_STYLE",
          comment: [
            "Optional. true puts the bucket in the path (endpoint/bucket/key) instead of the host",
            "(bucket.endpoint/key); R2, Supabase Storage and MinIO need it.",
          ],
          when: storageOn("s3"),
        },
        {
          name: "S3_PUBLIC_URL",
          comment: [
            "Optional. Host name, e.g. files.example.com (https assumed), or origin of a proxy you run that",
            "forwards to the store unchanged, for networks that block its host: the browser uses it instead.",
            "Empty, the browser talks to the store directly. The CSP allows only this origin for files.",
          ],
          when: storageOn("s3"),
        },
      ],
    ],
  },
  {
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
            "Optional. Read at build. The site's color in the light theme, in hex or OKLCH, e.g. #0a7d64: its",
            "buttons, links and focus ring. Text in it must read 4.5:1 on the theme's surfaces, or the build",
            "fails saying by how much. Empty, the app's.",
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
          name: "SITE_PASSWORD",
          comment: [
            "Optional. Locks the whole site: every visitor gets only a password page until they enter it.",
            "Empty, the site is open. Use a long password: wrong attempts are slowed, not limited. Changing",
            "it locks out every browser that entered the old one.",
          ],
        },
      ],
    ],
  },
];
