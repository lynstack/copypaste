import { inWorkspace, outsideWorkspace } from "./choices.ts";
import type { CommentLine, EnvVariable } from "./env-variable.ts";

/** The lines heading the realtime server's .env.example. */
export const REALTIME_ENV_HEADER: readonly CommentLine[] = [
  "The realtime server's settings (docs/architecture/live-sync.md). Copy this file to .env and fill",
  {
    when: inWorkspace,
    line: "it in, replacing every example; `pnpm realtime` reads it. The app's server needs the same",
  },
  {
    when: inWorkspace,
    line: "server secret, and the private signing key whose public half is here.",
  },
  {
    when: outsideWorkspace,
    line: "it in, replacing every example; `docker compose up` here reads it. The app's server needs",
  },
  {
    when: outsideWorkspace,
    line: "the same server secret, and the private signing key whose public half is here.",
  },
];

/** Every variable the realtime server reads, in its .env.example's order. */
export const REALTIME_VARIABLES: readonly EnvVariable[] = [
  {
    name: "REALTIME_PUBLIC_KEY",
    comment: [
      "Required. The public half of the app's REALTIME_SIGNING_KEY, which verifies the live-sync",
      'tokens the app\'s server signs: the same JSON without "d". A private key is refused.',
    ],
    value: '{"kty":"EC","crv":"P-256","x":"...","y":"...","kid":"..."}',
  },
  {
    name: "REALTIME_SERVER_SECRET",
    comment: [
      "Required. Server only. At least 32 random characters (`openssl rand -base64 32`) the app's",
      "server posts announcements with. The same value as the app's.",
    ],
    value: "replace-with-openssl-rand-base64-32",
  },
  // Compose fixes the port a host outside the workspace publishes the server on.
  {
    name: "PORT",
    comment: ["Optional. The port it listens on (default 27101)."],
    when: inWorkspace,
  },
  {
    name: "LOG_LEVEL",
    comment: [
      "Optional. As the app's: LOG_LEVEL (debug, info, warn, error), LOG_FORMAT (json, pretty), and",
      "OTEL_SERVICE_NAME (default copypaste-realtime-node).",
    ],
  },
  { name: "LOG_FORMAT", comment: [] },
  { name: "OTEL_SERVICE_NAME", comment: [] },
];
