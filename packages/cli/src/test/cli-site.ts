import { sendUntilAnswered } from "@copypaste/client/outbox";
import { createSealing } from "@copypaste/client/sealing";
import { KDF_ITERATIONS } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import { importLinkKey } from "@copypaste/crypto/link-key";
import type { SaveClipRequest } from "@copypaste/protocol/api";
import {
  deviceApi,
  ELSEWHERE_ORIGIN,
  memoryOwnerTokens,
  SITE_ORIGIN,
  type ApiRouteTemplate,
} from "@copypaste/server/test-site";
import { vi } from "vitest";
import type { CliIo } from "../cli-io.ts";
import { type Cli, keyFor, limitsOnce, readClip } from "../clips.ts";
import { PASSPHRASE_ENV } from "../passphrase.ts";
import { createClip, type NewClip } from "../writes.ts";
import { ioDouble } from "./io-double.ts";

/** The name every CLI test's clip goes by. */
export const SLUG = "my-clip";

/** The clip route's template, as the test site records requests by. */
export const CLIP_ROUTE: ApiRouteTemplate = "/api/clip";
/** The route an upload registers its file at. */
export const FILES_ROUTE: ApiRouteTemplate = "/api/clip/files";

/** A clip made with no setting asked for. */
export const PLAIN: NewClip = {
  encrypt: false,
  linkSecret: null,
  burnAfterRead: false,
  ttlMinutes: undefined,
};

/**
 * The CLI on the test site (`setupTestSite`, which each test file sets up): the device under test
 * by default, whose requests the site records, or another (`elsewhere`). Its owner tokens are
 * `ownerTokens`, in memory, its own unless a test hands the same to several runs; its cipher is
 * whatever the test file's mock of it makes.
 */
export function cliOnSite(
  io: CliIo = ioDouble().io,
  origin = SITE_ORIGIN,
  ownerTokens = memoryOwnerTokens(),
): Cli {
  const api = deviceApi(origin, ownerTokens);
  const sealing = createSealing({ ...cipher, importLinkKey });
  return { api, sealing, io, limits: limitsOnce(api), linkSecret: null };
}

/** The CLI on another device, which made what the device under test meets. */
export const elsewhere = (passphrase?: string) =>
  cliOnSite(
    ioDouble({ env: passphrase ? { [PASSPHRASE_ENV]: passphrase } : {} }).io,
    ELSEWHERE_ORIGIN,
  );

/**
 * Makes the clip `SLUG` holding `text` on `by` (another device by default; encrypted under the
 * passphrase its io holds), as the CLI makes one. Returns the clip as `by` then loads it, and the
 * key its text is sealed under.
 */
export async function seedClip(
  text: string,
  { by = elsewhere(), ...newClip }: Partial<NewClip> & { by?: Cli } = {},
) {
  const made = await createClip(by, SLUG, text, { ...PLAIN, ...newClip });
  if (!made) throw new Error("The name is taken");
  return { by, clip: await wholeClip(by), key: made.key };
}

/** The clip `SLUG` as `by` loads it, whole: `by` made it, or it isn't sealed. */
export async function wholeClip(by: Cli) {
  const { clip } = await by.api.get(SLUG);
  if ("sealed" in clip) throw new Error("The clip is sealed to this device");
  return clip;
}

/** The text of the clip `SLUG` as `by` reads it now, under the passphrase its io holds. */
export async function textOn(by: Cli) {
  const clip = await wholeClip(by);
  return (await readClip(by, clip, await keyFor(by, clip))).text;
}

/** Deletes the clip `SLUG`, as `by`, which may. */
export async function deleteAs(by: Cli) {
  const { createdAt } = await wholeClip(by);
  await sendUntilAnswered((idempotencyKey) =>
    by.api.remove({ slug: SLUG, createdAt }, { idempotencyKey }),
  );
}

/**
 * Re-keys the clip `SLUG` to `passphrase` under a new salt, as `by`, its creator, turns
 * encryption on again: its text read under `by`'s passphrase, sealed under the new key.
 */
export async function rekeyAs(by: Cli, passphrase: string) {
  const clip = await wholeClip(by);
  const text = await textOn(by);
  const salt = cipher.newSalt();
  const key = await cipher.deriveKey(passphrase, salt, KDF_ITERATIONS);
  const body = {
    content: await cipher.encryptText(key, text),
    encrypted: true,
    salt,
    keyCheck: await by.sealing.sealKeyCheck(key),
    keyKind: "passphrase",
    kdfIterations: KDF_ITERATIONS,
    baseVersion: clip.version,
    baseCreatedAt: clip.createdAt,
    mustExist: true,
  } satisfies SaveClipRequest;
  await sendUntilAnswered((idempotencyKey) => by.api.save(SLUG, body, { idempotencyKey }));
  return { salt, key };
}

/** Turns burn-after-read on for the clip `SLUG`, as `by`, its creator. */
export async function burnAfterReadAs(by: Cli) {
  const { createdAt, burnVersion } = await wholeClip(by);
  const body = {
    burnAfterRead: true,
    mustExist: true,
    baseCreatedAt: createdAt,
    baseBurnVersion: burnVersion,
  } satisfies SaveClipRequest;
  await sendUntilAnswered((idempotencyKey) => by.api.save(SLUG, body, { idempotencyKey }));
}

/**
 * Attaches a file named `name` holding `text` to the clip `SLUG`, as `by` (another device by
 * default) sends one: its name and bytes as given, under the key `salt` names. Lets a test give
 * a file a name the CLI would never send, as another client may.
 */
export async function attachAs(
  name: string,
  { by = elsewhere(), text = "x", salt = null as string | null } = {},
) {
  const { createdAt } = await wholeClip(by);
  const meta = { name, mime: "text/plain", salt };
  return by.api.uploadFile({ slug: SLUG, createdAt }, meta, new Blob([text]));
}

/**
 * Fake timers a watch's polls and retries run on. `Date` stays real: the test site's database
 * reads it, and a clip made again must get a `createdAt` of its own.
 */
export const fakeTimers = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });

/**
 * Moves the fake clock on by `ms`, then waits until what the timers it ran sent was answered
 * (`settled`, the test site's), and the CLI took the answers.
 */
export const advanceSettled = (settled: () => Promise<void>) => async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
  await vi.advanceTimersByTimeAsync(0);
};
