import { inWorkspace, knownAddressHeader, outsideWorkspace, withFiles } from "./choices.ts";
import type { EnvSection } from "./env-variable.ts";

/** The limits, logs, traces and deployment settings, each optional. */
export const LIMIT_SECTIONS: readonly EnvSection[] = [
  {
    title: "Limits",
    intro: [
      "Each optional, read at run time: a change takes effect on the next request, and pages and the",
      "CLI learn it from the server. Empty, the value in brackets.",
    ],
    blocks: [
      [
        {
          name: "CLIP_MAX_TEXT_KB",
          comment: ["A clip's text, in KB (1024 bytes), encrypted or not: 1 to 640 [512]."],
        },
        {
          name: "CLIP_MAX_FILE_MB",
          comment: [
            "One attached file, in MB (1024 × 1024 bytes): 1 to 4096 [10]. A bucket's own file size limit,",
            "if it has one, and a Supabase project's upload size limit must allow this plus 448 bytes",
            "for each MB.",
          ],
          when: withFiles,
        },
        {
          name: "CLIP_MAX_FILES",
          comment: ["The files one clip holds: 1 to 100 [10]."],
          when: withFiles,
        },
        {
          name: "CLIP_LIFETIMES",
          comment: [
            "The lifetimes a new clip may take, in the order offered, comma-separated: a whole number of",
            "minutes (m), hours (h) or days (d), up to 365d, or in-use to keep it while it is opened or",
            "edited [15m,1h,1d,7d,in-use]. The longest caps how far any clip's expiry can be extended.",
          ],
        },
        {
          name: "CLIP_DEFAULT_LIFETIME",
          comment: [
            "One of CLIP_LIFETIMES, which a new clip takes unless it asks for another [15m when offered,",
            "else the shortest offered].",
          ],
        },
        {
          name: "CLIP_KEPT_WHILE_USED_DAYS",
          comment: [
            "Days a clip kept while in use lasts after it was last opened or edited: 1 to 365 [7]. A clip",
            "keeps the number it was given when it began being kept so.",
          ],
        },
        {
          name: "CLIP_FILE_LIFETIME_DAYS",
          comment: [
            "Days a file lasts after its upload completes, whatever its clip's lifetime: 1 to 365 [2]. A",
            "file keeps the number it was given when it was uploaded.",
          ],
          when: withFiles,
        },
        {
          name: "LIVE_SYNC_MAX_DEVICES",
          comment: [
            "Devices syncing one clip live at once: 1 to 100 [10]. More still open and save it.",
          ],
        },
        {
          name: "CLIP_MAX_READ_LINKS",
          comment: [
            "The read-only links one clip holds: 1 to 8 [1]. A clip holding more since the setting was",
            "lowered keeps them, and gives no new one past it.",
          ],
        },
        {
          name: "CLIP_MAX_WRITE_LINKS",
          comment: ["The write-only links one clip holds, likewise: 1 to 8 [1]."],
        },
        {
          name: "DATABASE_SIZE_LIMIT_MB",
          comment: [
            "The size your database may reach, in MB (1,000,000 bytes, as hosts count): 1 or more [no",
            "limit]; 500 on Supabase Free. The daily cleanup logs a warning once the database holds 80% of",
            "it, and no new clip is made once it holds 90%.",
          ],
        },
        {
          name: "FILE_STORAGE_LIMIT_MB",
          comment: [
            "What the site's files may hold together in MB (1,000,000 bytes, as stores count): past it, new",
            "uploads are refused until files expire. 1 or more [no limit]; 8000 leaves room within R2's",
            "free 10 GB.",
          ],
          when: withFiles,
        },
      ],
      [
        {
          name: "CLIENT_ADDRESS_HEADER",
          comment: [
            "The request header your reverse proxy writes each client's address in: x-forwarded-for on",
            "Vercel and behind Caddy, cf-connecting-ip behind Cloudflare. Each amount below needs it;",
            "the header alone holds no one. Name only a header no client can write itself.",
          ],
          value: knownAddressHeader,
        },
        {
          name: "ADDRESS_DAILY_FILES_MB",
          comment: [
            "What one address may upload in a day, in MB (1,000,000 bytes), by the sizes it registers:",
            "1 or more [no limit]; 500 suits a small site.",
          ],
          when: withFiles,
        },
        {
          name: "ADDRESS_DAILY_CLIPS_MB",
          comment: [
            "What one address's writes may add to clips in a day, in MB (1,000,000 bytes): 1 or more",
            "[no limit]; 50 suits a small site.",
          ],
        },
        {
          name: "ADDRESS_DAILY_REWRITES_MB",
          comment: [
            "What one address's saves of a clip's whole text may write in a day, in MB (1,000,000 bytes),",
            "whether or not the clip grows: 1 or more [no limit]; 150 suits a small site.",
          ],
        },
        {
          name: "ADDRESS_DAILY_READS_MB",
          comment: [
            "What one address may be sent of clips in a day, in MB (1,000,000 bytes): 1 or more [no",
            "limit, or a tenth of the site's below when that is set]; 150 keeps one within Supabase Free.",
          ],
        },
        {
          name: "SITE_DAILY_READS_MB",
          comment: [
            "What every address together may be sent of clips in a day, likewise: past it no one opens a clip",
            "until the next. 1 or more [no cap]; 120 on Supabase Free.",
          ],
        },
      ],
    ],
  },
  {
    title: "Logs",
    intro: [],
    blocks: [
      [
        {
          name: "LOG_LEVEL",
          comment: [
            "Optional. The least severe lines written: debug, info (the default), warn or error.",
          ],
        },
        {
          name: "LOG_FORMAT",
          comment: [
            "Optional. json (the default): one line per event, for a log service. pretty: for a terminal.",
          ],
        },
        {
          name: "OTEL_SERVICE_NAME",
          comment: [
            "Optional. The `service.name` on every line (default copypaste), to tell deployments apart in",
            "one log store.",
          ],
        },
      ],
    ],
  },
  {
    title: "Traces",
    intro: [
      'Optional. OpenTelemetry\'s own variables (docs/operations.md, "Traces"). Set an OTLP/HTTP',
      "endpoint and the server sends its spans there, with no clip name in them; unset, it makes none.",
      "The exporter reads OTEL_EXPORTER_OTLP_HEADERS (e.g. an API key) and the rest of OpenTelemetry's",
      "exporter variables itself, and OTEL_RESOURCE_ATTRIBUTES adds to every span's resource.",
    ],
    blocks: [
      [
        {
          name: "OTEL_EXPORTER_OTLP_ENDPOINT",
          comment: [
            "The collector's base URL, e.g. http://localhost:4318; spans go to its /v1/traces.",
          ],
        },
        {
          name: "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
          comment: ["Optional. The traces' own URL, whole, taken before the endpoint above."],
        },
        {
          name: "OTEL_SDK_DISABLED",
          comment: ["Optional. true turns tracing off, the endpoint set or not."],
        },
        {
          name: "OTEL_TRACES_SAMPLER",
          comment: [
            "Optional. Which traces are kept: parentbased_always_on (the default), parentbased_always_off,",
            "parentbased_traceidratio, always_on, always_off or traceidratio.",
          ],
        },
        {
          name: "OTEL_TRACES_SAMPLER_ARG",
          comment: [
            "Optional. A traceidratio sampler's share of traces kept, from 0 to 1 (default 1).",
          ],
        },
      ],
    ],
  },
  {
    title: "Deployment",
    intro: [],
    blocks: [
      [
        {
          name: "NEXT_DEPLOYMENT_ID",
          comment: [
            "Optional. Read at build. A name for this build, which open tabs compare to offer a reload once",
            {
              when: inWorkspace,
              line: "the site is deployed again; Next.js also uses it against version skew. `pnpm docker:up` sets",
            },
            {
              when: inWorkspace,
              line: "it to the commit. Empty, Vercel's VERCEL_DEPLOYMENT_ID, else none and no tab is offered a reload.",
            },
            {
              when: outsideWorkspace,
              line: "the site is deployed again; Next.js also uses it against version skew: the commit, say. Empty,",
            },
            {
              when: outsideWorkspace,
              line: "Vercel's VERCEL_DEPLOYMENT_ID, else none and no tab is offered a reload.",
            },
          ],
          readAtBuild: true,
        },
      ],
    ],
  },
];
