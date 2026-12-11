import { docOneLine } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  BURN_FILE_GRACE_MINUTES,
  ENCRYPTION_OVERHEAD_BYTES,
  FILE_CHUNK_BYTES,
  KDF_ITERATIONS,
  PASSPHRASE_ADVISED_CHARACTERS,
  FOLD_AFTER_BYTES,
  FOLD_AFTER_UPDATES,
  LEAST_CRDT_STATE_BYTES,
  MAX_CRDT_STATE_BYTES,
  maxCrdtStateBytes,
  maxStoredCrdtStateBytes,
  ADVISED_ADDRESS_DAILY_CLIP_BYTES,
  ADVISED_ADDRESS_DAILY_FILE_BYTES,
  ADVISED_ADDRESS_DAILY_READ_BYTES,
  ADVISED_ADDRESS_DAILY_REWRITE_BYTES,
  MAX_LOG_UPDATES,
  MAX_SNAPSHOT_BYTES,
  BROADCAST_MAX_BYTES,
  REMEMBERED_KEY_DAYS,
  IDEMPOTENCY_KEY_TTL_HOURS,
  DEFAULT_SITE_LIMITS,
  longestLifetime,
  sealedFileBytes,
} from "./index.ts";

const SITE = DEFAULT_SITE_LIMITS;
const MB = 1024 * 1024;

const count = (n: number) => n.toLocaleString("en-US");

const OVERVIEW = "docs/architecture/overview.md";
const SECURITY = "docs/architecture/security.md";
const ENCRYPTION = "docs/architecture/encryption.md";
const CONCURRENCY = "docs/architecture/concurrency.md";
const LIVE_SYNC = "docs/architecture/live-sync.md";
const SAVING = "docs/architecture/saving.md";
const FILE_STORAGE = "docs/file-storage.md";
const CONFIGURATION = "docs/configuration.md";
const LIMITS = "docs/limits.md";
/**
 * How many saves of a whole plain text of `textBytes`, its history as long as a site of that limit
 * keeps, an address's advised day takes.
 */
const rewritesADay = (textBytes: number) =>
  ADVISED_ADDRESS_DAILY_REWRITE_BYTES /
  (textBytes + maxStoredCrdtStateBytes({ maxTextBytes: textBytes }) + MAX_SNAPSHOT_BYTES);
const README = "README.md";
const CLI_README = "packages/cli/README.md";

describe("the docs' limits", () => {
  it.each([
    [LIVE_SYNC, `Up to ${SITE.maxLiveDevices} devices`],
    [OVERVIEW, `${SITE.defaultLifetime} minutes by default`],
    [README, `A clip lasts ${SITE.defaultLifetime} minutes by default`],
    [OVERVIEW, `up to ${longestLifetime(SITE) / 1440} days`],
    [ENCRYPTION, `${count(KDF_ITERATIONS)} iterations`],
    [ENCRYPTION, `at fewer than ${PASSPHRASE_ADVISED_CHARACTERS} characters`],
    [CLI_README, `under ${PASSPHRASE_ADVISED_CHARACTERS} characters`],
    [OVERVIEW, `up to ${SITE.maxTextBytes / 1024} KB`],
    [CONCURRENCY, `a state (${maxCrdtStateBytes(SITE) / MB} MB on the`],
    [SAVING, `once the state passes ${maxCrdtStateBytes(SITE) / MB} MB on the default site`],
    [SAVING, `from ${LEAST_CRDT_STATE_BYTES / 1024} KB to ${MAX_CRDT_STATE_BYTES / MB} MB`],
    [LIMITS, `\`ADDRESS_DAILY_CLIPS_MB=${ADVISED_ADDRESS_DAILY_CLIP_BYTES / 1_000_000}\``],
    [LIMITS, `\`ADDRESS_DAILY_REWRITES_MB=${ADVISED_ADDRESS_DAILY_REWRITE_BYTES / 1_000_000}\``],
    [LIMITS, `\`ADDRESS_DAILY_FILES_MB=${ADVISED_ADDRESS_DAILY_FILE_BYTES / 1_000_000}\``],
    [LIMITS, `${ADVISED_ADDRESS_DAILY_REWRITE_BYTES / 1_000_000}, as advised above,`],
    [LIMITS, `${ADVISED_ADDRESS_DAILY_READ_BYTES / 1_000_000} keeps one address within`],
    [LIMITS, `about ${Math.floor(rewritesADay(SITE.maxTextBytes) / 10) * 10} such saves`],
    [LIMITS, `over ${Math.floor(rewritesADay(10 * 1024) / 100) * 100} of a short text`],
    [CONFIGURATION, `from ${LEAST_CRDT_STATE_BYTES / 1024} KB to ${MAX_CRDT_STATE_BYTES / MB} MB`],
    [OVERVIEW, `${SITE.maxFiles} files × ${SITE.maxFileBytes / 1024 / 1024} MB`],
    [README, `Each file is deleted ${SITE.fileLifetimeDays * 24} hours after it is attached`],
    [OVERVIEW, `Each file is deleted ${SITE.fileLifetimeDays * 24} hours after its upload`],
    [SECURITY, `downloadable for ${BURN_FILE_GRACE_MINUTES} minutes`],
    [ENCRYPTION, `keeps, for ${REMEMBERED_KEY_DAYS} days`],
    [
      FILE_STORAGE,
      `allow ${SITE.maxFileBytes / 1024 / 1024} MB plus ${sealedFileBytes(SITE.maxFileBytes) - SITE.maxFileBytes} bytes`,
    ],
    [FILE_STORAGE, `plus ${sealedFileBytes(MB) - MB} bytes for each MB`],
    [FILE_STORAGE, `in chunks of ${FILE_CHUNK_BYTES / 1024} KiB`],
    [FILE_STORAGE, `each ${ENCRYPTION_OVERHEAD_BYTES} bytes larger`],
    [CONCURRENCY, `pile up (${FOLD_AFTER_UPDATES}, or ${FOLD_AFTER_BYTES / 1024} KB)`],
    [CONCURRENCY, `an append past ${MAX_LOG_UPDATES} updates`],
    [CONCURRENCY, `(\`crdt_snapshot\`, up to ${MAX_SNAPSHOT_BYTES / 1024} KB)`],
    [LIVE_SYNC, `each left out past ${BROADCAST_MAX_BYTES / 1024} KB`],
    [LIVE_SYNC, `a change over ${BROADCAST_MAX_BYTES / 1024} KB`],
    [CONCURRENCY, `(\`clip_requests\`, for ${IDEMPOTENCY_KEY_TTL_HOURS} hours`],
    [
      CONCURRENCY,
      `for ${IDEMPOTENCY_KEY_TTL_HOURS - 1} hours (a reveal for ${BURN_FILE_GRACE_MINUTES - 1} minutes)`,
    ],
  ])("%s states %j as the code has it", (file, fact) => {
    expect(docOneLine(file)).toContain(fact);
  });
});
