import { randomUUID } from "node:crypto";
import { sendUntilAnswered } from "@copypaste/client/outbox";
import { type HeldKey, linkedKeyOf } from "@copypaste/client/sealing";
import { SENDING_LINK_KINDS, type LinkKind } from "@copypaste/core/access";
import type { HeldLink } from "@copypaste/core/clip-link";
import type { RekeyClipRequest, SaveClipRequest } from "@copypaste/protocol/api";
import {
  ELSEWHERE_ORIGIN,
  memoryOwnerTokens,
  SITE_ORIGIN,
  type ApiRouteTemplate,
} from "@copypaste/server/test-site";
import { vi } from "vitest";
import type { CliIo } from "../cli-io.ts";
import { type Cli, holdKey, openKeyFor, loadClip, readClip } from "../clips.ts";
import { cliOn } from "../connect.ts";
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
 * whatever the test file's mock of it makes. It holds no clip's key until it opens or makes one.
 */
export function cliOnSite(
  io: CliIo = ioDouble().io,
  origin = SITE_ORIGIN,
  ownerTokens = memoryOwnerTokens(),
): Cli {
  return cliOn({ url: (path) => `${origin}${path}`, ownerTokens }, io);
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

/**
 * The clip `SLUG` as `by` loads it (`loadClip`), whole: `by` made it, or it isn't sealed, its key
 * opened under the passphrase its io holds or the secret its link carries when it holds none.
 */
export async function wholeClip(by: Cli) {
  const clip = await loadClip(by, SLUG);
  if (!clip) throw new Error("The name holds no clip");
  if ("sealed" in clip) throw new Error("The clip is sealed to this device");
  return clip;
}

/**
 * The text of the clip `SLUG` as `by` reads it now, under the passphrase its io holds or the
 * secret its link carries.
 */
export async function textOn(by: Cli) {
  const clip = await wholeClip(by);
  return (await readClip(by, clip, await openKeyFor(by, clip))).text;
}

/** Deletes the clip `SLUG`, as `by`, which may. */
export async function deleteAs(by: Cli) {
  const { createdAt } = await wholeClip(by);
  await sendUntilAnswered((idempotencyKey) =>
    by.api.remove({ slug: SLUG, createdAt }, { idempotencyKey }),
  );
}

const emptyDoc = { text: "", state: new Uint8Array(), snapshot: new Uint8Array(), createdAt: null };

/**
 * Re-keys the clip `SLUG` to a new key in one slot, `passphrase`'s, as `by`, its creator, gives it
 * a new passphrase on the page (`POST /api/clip/key`): its text read under `by`'s passphrase,
 * sealed under the new key, and each file's own key wrapped again under it. `by` holds the new key
 * (`holdKey`), which it returns.
 */
export async function rekeyAs(by: Cli, passphrase: string): Promise<HeldKey> {
  const clip = await wholeClip(by);
  const from = await openKeyFor(by, clip);
  const { text } = await readClip(by, clip, from);
  const clipKey = await by.clipKeys.newClipKey();
  const { slot, opener } = await by.clipKeys.newPassphraseSlot(SLUG, clipKey, passphrase);
  const to: HeldKey = { ...clipKey, opener, slots: [slot] };
  const live = clip.files.filter((file) => file.wrappedKey !== null);
  const rewrapped = (under: HeldKey) =>
    Promise.all(
      live.map(async (file) => [file.id, await by.clipKeys.rewrapFileKey(under, to, file)]),
    );
  const fileKeys = from ? Object.fromEntries(await rewrapped(from)) : {};
  const body: RekeyClipRequest = {
    baseVersion: clip.version,
    expectKeyId: clip.keyId,
    expectSlotIds: clip.keySlots.map((s) => s.slotId),
    key: {
      keyId: to.keyId,
      keyProof: to.proof,
      keySlots: [slot],
      fileKeys,
      entryKey: await by.clipKeys.newEntryKey(to),
    },
    content: (await by.sealing.sealText(to, { ...emptyDoc, text })).content,
    saveId: randomUUID(),
    // The CLI gives no links, so the clips its tests rekey hold none to replace.
    links: [],
  };
  const ref = { slug: SLUG, createdAt: clip.createdAt };
  await sendUntilAnswered((idempotencyKey) => by.api.rekey(ref, body, { idempotencyKey }));
  return holdKey(by, SLUG, to);
}

/**
 * Gives the clip `SLUG` a link of `kind`, as `by`, its creator, does from the page's panel
 * (`POST /api/clip/links`), made under the key `by` opens it with (its passphrase or its link's
 * secret) when encrypted; returns its id and what its link carries.
 */
export async function giveLinkAs(by: Cli, kind: LinkKind): Promise<{ linkId: string } & HeldLink> {
  const clip = await wholeClip(by);
  const held = await openKeyFor(by, clip);
  // As the page gives one: a link its holder sends by, with the entry public key proved its own.
  const entryPublicKey =
    held !== null && SENDING_LINK_KINDS.includes(kind)
      ? await by.entryKeys.ownPublicKey(held, (await by.api.entries(SLUG)).entryKey)
      : null;
  const { link, ...carried } = await by.linkKeys.newLink(
    kind,
    linkedKeyOf(held, clip, entryPublicKey),
  );
  const { linkId } = await sendUntilAnswered((idempotencyKey) =>
    by.api.addLink(clip, { ...link, replaces: null }, { idempotencyKey }),
  );
  return { linkId, ...carried };
}

/** `giveLinkAs`, of a read-only link. */
export const giveReadLinkAs = (by: Cli) => giveLinkAs(by, "read");

/** Turns the clip `SLUG`'s link `linkId` off, as `by`, its creator (`DELETE /api/clip/links`). */
export async function turnOffLinkAs(by: Cli, linkId: string) {
  const { createdAt } = await wholeClip(by);
  await by.api.removeLink({ slug: SLUG, createdAt }, linkId);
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
 * default) sends one: its name and bytes as given, unencrypted. Under the key `keyId` names, which
 * `by` must hold, the file's own key is wrapped under another clip key, which no slot of the clip
 * opens. Lets a test give a file a name the CLI would never send, as another client may.
 */
export async function attachAs(
  name: string,
  { by = elsewhere(), text = "x", keyId = null as string | null } = {},
) {
  const { createdAt } = await wholeClip(by);
  const wrappedKey =
    keyId === null ? null : (await by.clipKeys.newFileKey(await by.clipKeys.newClipKey())).wrapped;
  const meta = { name, mime: "text/plain", keyId, wrappedKey };
  return by.api.uploadFile({ slug: SLUG, createdAt }, meta, new Blob([text]));
}

/**
 * Fake timers a watch's polls and retries run on. `Date` stays real: the test site's database
 * reads it, and a clip made again must get a `createdAt` of its own.
 */
export const fakeTimers = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });

/**
 * Moves the fake clock on by `ms`, then waits until each request the timers it ran sent got its
 * response (`settled`, the test site's), and the CLI handled the responses.
 */
export const advanceSettled = (settled: () => Promise<void>) => async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
  await vi.advanceTimersByTimeAsync(0);
};
