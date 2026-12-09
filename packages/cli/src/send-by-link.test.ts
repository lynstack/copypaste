import { sendUntilAnswered } from "@copypaste/client/outbox";
import { linkedKeyOf } from "@copypaste/client/sealing";
import type { LinkKind } from "@copypaste/core/access";
import { type HeldLink, holderLinkPath } from "@copypaste/core/clip-link";
import { MAX_ENTRY_BYTES } from "@copypaste/core/limits";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it, vi } from "vitest";
import { EXIT_CODES } from "./cli-error.ts";
import { openKeyFor } from "./clips.ts";
import { REFUSAL_WORDS } from "./failure-words.ts";
import { ENTRY_KEY_UNKNOWN, ENTRY_TOO_LONG } from "./send-by-link.ts";
import {
  elsewhere,
  giveLinkAs,
  PLAIN,
  seedClip,
  SLUG,
  turnOffLinkAs,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";
import { RUN_SITE, runOnSite } from "./test/run-on-site.ts";

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

const { sent } = setupTestSite();

/** The link of `kind` carrying `held`, on the site the runs name. */
const linkOf = (held: HeldLink, kind: LinkKind = "write") =>
  `${RUN_SITE}${holderLinkPath(kind, held)}`;

/** The requests sent since the `from`th, the site's settings left out. */
const sentSince = (from: number) =>
  sent()
    .slice(from)
    .filter((r) => r !== "GET /api/settings");

/** Runs `send` on `link` with `text` on standard input. */
const send = (link: string, text: string, args: string[] = []) =>
  runOnSite(["send", link, ...args], { io: ioDouble({ stdin: text }) });

describe("send by a write-only link", () => {
  it("sends standard input into an unencrypted clip as written, reading nothing of it", async () => {
    const { by } = await seedClip("hello");
    const held = await giveLinkAs(by, "write");
    const before = sent().length;
    expect(await send(linkOf(held), "sent in")).toMatchObject({
      code: 0,
      stdout: "",
      stderr: "Sent.\n",
    });
    expect(sentSince(before)).toEqual([
      "GET /api/clip/by-link/inbox",
      "POST /api/clip/by-link/entries",
    ]);
    // Kept apart from the clip's text until one of its devices merges it.
    expect((await wholeClip(by)).pendingEntries).toBe(1);
    expect(await by.api.entries(SLUG)).toEqual({
      entryKey: null,
      entries: [{ seq: expect.any(Number), keyId: null, entry: "sent in" }],
      links: [{ linkId: held.linkId, kind: "write", secret: held.secret, keyId: null }],
    });
  });

  it("says so as JSON", async () => {
    const { by } = await seedClip("hello");
    const held = await giveLinkAs(by, "write");
    const run = await send(linkOf(held), "sent in", ["--json"]);
    expect(JSON.parse(run.stdout)).toEqual({ sent: true });
  });

  it("seals what it sends into an encrypted clip, which the clip's key opens", async () => {
    const by = elsewhere("a passphrase");
    await seedClip("secret words", { by, encrypt: true });
    const held = await giveLinkAs(by, "write");
    expect((await send(linkOf(held), "a secret")).code).toBe(0);
    const listed = await by.api.entries(SLUG);
    const [entry] = listed.entries;
    expect(entry?.entry).not.toContain("a secret");
    const clip = await wholeClip(by);
    const key = await openKeyFor(by, clip);
    // As the clip's devices open it: with the secrets of the links listed beside its entries.
    const senders = await by.linkKeys.sendersOf(key, listed.links);
    expect(senders).toEqual([held.secret]);
    const open = by.entryKeys.openerOf(key, listed.entryKey, senders);
    expect(entry && (await open(entry))).toBe("a secret");
  });

  it("sends nothing by a link whose code doesn't fit the entry key the site hands out", async () => {
    const by = elsewhere("a passphrase");
    await seedClip("secret words", { by, encrypt: true });
    const clip = await wholeClip(by);
    const held = await openKeyFor(by, clip);
    const { entryKey } = await by.api.entries(SLUG);
    const under = linkedKeyOf(
      held,
      clip,
      held && (await by.entryKeys.ownPublicKey(held, entryKey)),
    );
    const [given, other] = await Promise.all([
      by.linkKeys.newLink("write", under),
      by.linkKeys.newLink("write", under),
    ]);
    // Kept with another link's code, as a site that swapped the entry key would leave it.
    const forged = { ...given.link, entryKeyMac: other.link.entryKeyMac, replaces: null };
    await sendUntilAnswered((idempotencyKey) => by.api.addLink(clip, forged, { idempotencyKey }));
    const before = sent().length;
    expect(await send(linkOf(given), "a secret")).toMatchObject({
      code: EXIT_CODES.refused,
      stdout: "",
      stderr: `copypaste: ${ENTRY_KEY_UNKNOWN}\n`,
    });
    expect(sentSince(before)).toEqual(["GET /api/clip/by-link/inbox"]);
  });

  // A site saying an encrypted clip is not would be sent the text as written.
  it("sends nothing as written by a link that says its clip is encrypted", async () => {
    const { by } = await seedClip("hello");
    const held = await giveLinkAs(by, "write");
    const before = sent().length;
    expect(await send(linkOf({ ...held, encrypted: true }), "a secret")).toMatchObject({
      code: EXIT_CODES.refused,
      stdout: "",
      stderr: `copypaste: ${ENTRY_KEY_UNKNOWN}\n`,
    });
    expect(sentSince(before)).toEqual(["GET /api/clip/by-link/inbox"]);
    expect((await wholeClip(by)).pendingEntries).toBe(0);
  });

  it("takes the text from a file, or from the clipboard when asked", async () => {
    const { by } = await seedClip("hello");
    const held = await giveLinkAs(by, "write");
    const pasting = ioDouble({ clipboard: "from the clipboard" });
    expect((await runOnSite(["send", linkOf(held), "--paste"], { io: pasting })).code).toBe(0);
    const { entries } = await by.api.entries(SLUG);
    expect(entries.map((e) => e.entry)).toEqual(["from the clipboard"]);
  });

  it("refuses a link turned off, as one that leads to no clip", async () => {
    const { by } = await seedClip("hello");
    const { linkId, ...held } = await giveLinkAs(by, "write");
    await turnOffLinkAs(by, linkId);
    expect(await send(linkOf(held), "sent in")).toMatchObject({
      code: EXIT_CODES.notFound,
      stderr: `copypaste: ${REFUSAL_WORDS.linkGone}\n`,
    });
    expect((await wholeClip(by)).pendingEntries).toBe(0);
  });

  it.each([
    ["a read-only link", "read" as const, "That is a read-only link: only copypaste get reads it."],
  ])("refuses %s, sending nothing", async (_name, kind, words) => {
    const { by } = await seedClip("hello");
    const held = await giveLinkAs(by, kind);
    const before = sent().length;
    expect(await send(linkOf(held, kind), "sent in")).toMatchObject({
      code: EXIT_CODES.usage,
      stderr: `copypaste: ${words}\n`,
    });
    expect(sentSince(before)).toEqual([]);
  });

  it("refuses a clip's name, which put and append write by", async () => {
    await seedClip("hello");
    const before = sent().length;
    expect(await send(SLUG, "sent in")).toMatchObject({
      code: EXIT_CODES.usage,
      stderr:
        "copypaste: copypaste send takes a write-only link. To write a clip by its name, use put or append.\n",
    });
    expect(sentSince(before)).toEqual([]);
  });

  it.each([
    ["nothing", "", "Nothing to send: the text is empty."],
    ["more than an entry holds", "a".repeat(MAX_ENTRY_BYTES + 1), ENTRY_TOO_LONG],
  ])("sends %s to no one", async (_name, text, words) => {
    const { by } = await seedClip("hello", PLAIN);
    const held = await giveLinkAs(by, "write");
    const before = sent().length;
    expect(await send(linkOf(held), text)).toMatchObject({
      code: EXIT_CODES.usage,
      stderr: `copypaste: ${words}\n`,
    });
    expect(sentSince(before)).toEqual([]);
  });
});
