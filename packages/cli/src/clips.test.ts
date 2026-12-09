import { readFile } from "node:fs/promises";
import { ApiError } from "@copypaste/client/api";
import { longestResendWait } from "@copypaste/client/outbox";
import { KDF_ITERATIONS } from "@copypaste/core/limits";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { passphraseSlotKeys } from "@copypaste/crypto/clip-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it, vi } from "vitest";
import {
  assertMay,
  CLI_RESEND_FOR_MS,
  cliResending,
  openKeyFor,
  loadClip,
  MAX_LOCKED_LOADS,
  mayWithoutKey,
  openClip,
  readClip,
} from "./clips.ts";
import { NO_ANSWER_TRYING_AGAIN, tryingAgain, UNREADABLE } from "./failure-words.ts";
import { PASSPHRASE_ENV } from "./passphrase.ts";
import {
  advanceSettled,
  CLIP_ROUTE,
  cliOnSite,
  deleteAs,
  elsewhere,
  fakeTimers,
  rekeyAs,
  seedClip,
  SLUG,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

const { failNext, onNext, refusal, sent, settled, stored } = setupTestSite();

const OPEN_ROUTE = "/api/clip/reveal";
const [GET, OPEN] = [`GET ${CLIP_ROUTE}`, `POST ${OPEN_ROUTE}`];

/** The CLI with `passphrase` in its environment. */
const withPassphrase = (passphrase: string, more: Parameters<typeof ioDouble>[0] = {}) =>
  ioDouble({ ...more, env: { [PASSPHRASE_ENV]: passphrase } });

/** The secret a secret link carries after the name. */
const SECRET = newLinkSecret();

/** An encrypted clip as a load returns it, made by this device. */
const ENCRYPTED = {
  slug: SLUG,
  content: "",
  state: null,
  updates: [],
  encrypted: true,
  keyId: SAVE_CASE.keyId as string | null,
  pendingEntries: 0,
  keySlots: [PASSPHRASE_SLOT],
  burnAfterRead: false,
  version: 1,
  burnVersion: 0,
  expiryVersion: 0,
  keptDays: null,
  createdAt: SAVE_CASE.createdAt,
  updatedAt: SAVE_CASE.createdAt,
  expiresAt: null,
  isOwner: true,
  files: [],
  links: [],
  channel: "0123456789abcdef",
};

/** How the CLI refuses a response it can't read, asking nothing. */
const UNREADABLE_CLIP = { kind: "failed", code: "unreadable", message: UNREADABLE };

/** A burn-after-read clip made elsewhere, so sealed to the device under test. */
const burning = () => seedClip("once", { burnAfterRead: true });

/** A burn-after-read clip made elsewhere, encrypted under `passphrase`. */
const sealedUnder = (passphrase: string) =>
  seedClip("secret words", { by: elsewhere(passphrase), burnAfterRead: true, encrypt: true });

describe("cliResending", () => {
  it(`gives a write up after ${CLI_RESEND_FOR_MS} ms, saying each time it waits to go again`, () => {
    const { io, written } = ioDouble();
    const resending = cliResending(io);
    expect(resending.forMs).toBe(CLI_RESEND_FOR_MS);
    const lost = new ApiError(0, "offline");
    const failed = new ApiError(502, "refused");
    resending.retrying?.(true, lost);
    resending.retrying?.(false, lost);
    resending.retrying?.(true, failed);
    expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN + tryingAgain(failed));
    expect(tryingAgain(failed)).not.toBe(NO_ANSWER_TRYING_AGAIN);
  });

  it("is as long as the README says, in its words", async () => {
    const readme = (await readFile(new URL("../README.md", import.meta.url), "utf8")).replaceAll(
      /\s+/g,
      " ",
    );
    expect(readme).toContain(`for up to ${CLI_RESEND_FOR_MS / 60_000} minutes`);
    expect(readme).toContain(`such as "${NO_ANSWER_TRYING_AGAIN.trim()}"`);
  });
});

describe("openClip", () => {
  it("answers a clip that isn't sealed as it is, deleting nothing", async () => {
    await seedClip("hello");
    expect((await openClip(cliOnSite(), SLUG, false)).clip.content).toBe("hello");
    expect(sent()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it.each([
    ["the script passes --reveal", ioDouble().io, true],
    ["the person agrees", ioDouble({ interactive: true, answers: ["y"] }).io, false],
  ])("reveals a sealed clip, which deletes it, when %s", async (_, io, reveal) => {
    await burning();
    const opened = await openClip(cliOnSite(io), SLUG, reveal);
    expect(opened).toMatchObject({ clip: { content: "once" }, burned: true });
    expect(sent()).toEqual([GET, OPEN]);
    expect(await stored(SLUG)).toBeNull();
  });

  it("says it tries again while the site doesn't answer a reveal, then burns the clip once", async () => {
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    await burning();
    failNext("POST", OPEN_ROUTE, "offline");
    const { io, written } = ioDouble();
    const opening = openClip(cliOnSite(io), SLUG, true);
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await opening).toMatchObject({ clip: { content: "once" }, burned: true });
    expect(sent()).toEqual([GET, OPEN, OPEN]);
    expect(await stored(SLUG)).toBeNull();
  });

  it.each([
    ["with no terminal", ioDouble().io, /--reveal/],
    [
      "when the person says no",
      ioDouble({ interactive: true, answers: ["n"] }).io,
      /^Not shown\.$/,
    ],
  ])("reveals nothing unless agreed: %s", async (_, io, message) => {
    await burning();
    await expect(openClip(cliOnSite(io), SLUG, false)).rejects.toMatchObject({
      kind: "confirm",
      message: expect.stringMatching(message),
    });
    expect(sent()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("says when the name holds no clip", async () => {
    await expect(openClip(cliOnSite(), SLUG, true)).rejects.toMatchObject({
      kind: "notFound",
      message: "No clip by that name: it expired, was deleted, or never existed.",
    });
  });

  it("passes on a failure that isn't the clip being gone", async () => {
    await seedClip("hello");
    failNext("GET", CLIP_ROUTE, "offline");
    await expect(openClip(cliOnSite(), SLUG, false)).rejects.toMatchObject({
      failure: "offline",
    });
  });
});

describe("openKeyFor and readClip", () => {
  it("read a plain clip with no key, asking nothing", async () => {
    const { io, written } = ioDouble({ interactive: true });
    const cli = cliOnSite(io);
    await seedClip("plain");
    const { clip } = await openClip(cli, SLUG, false);
    expect(await openKeyFor(cli, clip)).toBeNull();
    expect((await readClip(cli, clip, null)).text).toBe("plain");
    expect(written.asked).toEqual([]);
  });

  it("open an encrypted clip through its passphrase's slot, holding its key's proof", async () => {
    await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const cli = cliOnSite(withPassphrase("right").io);
    const { clip, key } = await openClip(cli, SLUG, false);
    expect(key?.opener.kind).toBe("passphrase");
    expect(passphraseSlotKeys).toHaveBeenLastCalledWith("right", key?.opener.salt, KDF_ITERATIONS);
    expect([...cli.heldKeys]).toEqual([[SLUG, key]]);
    expect((await readClip(cli, clip, key)).text).toBe("secret");
  });

  it("open a clip through its link's slot by the secret the link carries, asking nothing", async () => {
    await seedClip("secret", { by: elsewhere("right"), linkSecret: SECRET });
    const { io, written } = ioDouble({ interactive: true });
    const cli = { ...cliOnSite(io), linkSecret: SECRET };
    const { clip, key } = await openClip(cli, SLUG, false);
    expect(key?.opener.kind).toBe("link");
    expect([...cli.heldKeys]).toEqual([[SLUG, key]]);
    expect((await readClip(cli, clip, key)).text).toBe("secret");
    expect(written.asked).toEqual([]);
  });

  it.each([
    ["a wrong passphrase", "wrong", null, "Wrong passphrase."],
    // A link's secret opens a link's slot alone, though a passphrase's would open the clip.
    [
      "a link's secret, at a clip with none",
      "right",
      SECRET,
      "This link's key doesn't open this clip.",
    ],
  ])("refuse %s, holding no proof", async (_, given, secret, message) => {
    await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const cli = { ...cliOnSite(withPassphrase(given).io), linkSecret: secret };
    await expect(openClip(cli, SLUG, false)).rejects.toMatchObject({ kind: "passphrase", message });
    expect(cli.heldKeys.size).toBe(0);
  });

  it.each([
    ["a passphrase's", { encrypt: true }, null, "Wrong passphrase."],
    ["a link's", { linkSecret: SECRET }, SECRET, "This link's key doesn't open this clip."],
  ])("say a text that won't open under %s key, worded for it", async (_, made, secret, message) => {
    const by = { ...elsewhere("right"), linkSecret: secret };
    await seedClip("secret", { by, ...made });
    const cli = { ...cliOnSite(withPassphrase("right").io), linkSecret: secret };
    const { key } = await openClip(cli, SLUG, false);
    await rekeyAs(by, "new");
    const rekeyed = await wholeClip(by);
    await expect(readClip(cli, rekeyed, key)).rejects.toMatchObject({
      kind: "passphrase",
      message,
    });
  });

  it("open the key of a clip handed whole, which this device holds none of", async () => {
    const { by } = await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const clip = await wholeClip(by);
    const cli = cliOnSite(withPassphrase("right").io);
    const key = await openKeyFor(cli, clip);
    expect(key?.keyId).toBe(clip.keyId);
    expect(cli.heldKeys.get(SLUG)).toBe(key);
    expect((await readClip(cli, clip, key)).text).toBe("secret");
  });

  it("refuse a clip with no passphrase's slot at a link without a secret, asking nothing", async () => {
    const { io, written } = ioDouble({ interactive: true });
    const clip = { ...ENCRYPTED, keySlots: [LINK_SLOT] };
    await expect(openKeyFor(cliOnSite(io), clip)).rejects.toMatchObject({
      kind: "passphrase",
      message: "This clip opens only with its full link.",
    });
    expect(written.asked).toEqual([]);
  });

  it("refuse an encrypted clip the server named no key for, as an answer it can't read", async () => {
    const clip = { ...ENCRYPTED, keyId: null };
    const { io, written } = ioDouble({ interactive: true });
    await expect(openKeyFor(cliOnSite(io), clip)).rejects.toMatchObject(UNREADABLE_CLIP);
    expect(written.asked).toEqual([]);
  });
});

describe("loading a clip locked to this device", () => {
  it("opens its key, then loads it whole, proving it", async () => {
    await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const cli = cliOnSite(withPassphrase("right").io);
    const clip = await loadClip(cli, SLUG);
    expect(clip).toMatchObject({ encrypted: true, content: expect.any(String) });
    expect(sent()).toEqual([GET, GET]);
    expect(cli.heldKeys.get(SLUG)?.keyId).toBe(clip?.keyId);
  });

  it("gives up, as needing its key, once its key keeps changing as it opens it, asking once", async () => {
    const { by } = await seedClip("secret", { by: elsewhere("same"), encrypt: true });
    for (let i = 0; i <= MAX_LOCKED_LOADS; i++)
      onNext("GET", CLIP_ROUTE, () => rekeyAs(by, "same"));
    const io = ioDouble({ interactive: true, answers: ["same"] });
    await expect(loadClip(cliOnSite(io.io), SLUG)).rejects.toMatchObject({
      kind: "refused",
      code: "keyRequired",
    });
    expect(sent()).toEqual(Array.from({ length: MAX_LOCKED_LOADS + 1 }, () => GET));
    expect(io.written.asked).toEqual(["Passphrase: "]);
  });
});

describe("what this device may do to an encrypted clip", () => {
  it.each([
    ["delete", "its creator", true, true],
    ["attachFiles", "its creator", false, true],
    ["delete", "anyone else", false, false],
    ["edit", "anyone else", false, false],
  ] as const)(
    "lets %s be done by %s proving its key; without it: %s",
    (action, _, withoutKey, isOwner) => {
      const clip = { ...ENCRYPTED, isOwner };
      expect(() => assertMay(action, clip)).not.toThrow();
      expect(mayWithoutKey(action, clip)).toBe(withoutKey);
    },
  );

  it("refuses anyone else what its key's proof doesn't allow", () => {
    expect(() => assertMay("changeBurn", { ...ENCRYPTED, isOwner: false })).toThrow(
      expect.objectContaining({ kind: "refused", code: "deniedChangeBurn" }),
    );
  });
});

describe("revealing an encrypted burn-after-read clip", () => {
  it("has the passphrase before the reveal, and burns nothing without one", async () => {
    await sealedUnder("right");
    await expect(openClip(cliOnSite(), SLUG, true)).rejects.toMatchObject({
      kind: "passphrase",
    });
    expect(sent()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("burns nothing under a wrong passphrase", async () => {
    await sealedUnder("right");
    await expect(openClip(cliOnSite(withPassphrase("wrong").io), SLUG, true)).rejects.toMatchObject(
      { kind: "passphrase", message: "Wrong passphrase." },
    );
    expect(sent()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("opens it under the passphrase's key, proving it to reveal, saying it burned", async () => {
    const { key } = await sealedUnder("right");
    const cli = cliOnSite(withPassphrase("right").io);
    const opened = await openClip(cli, SLUG, true);
    expect(opened).toMatchObject({ key: { keyId: key?.keyId, proof: key?.proof }, burned: true });
    expect(cli.heldKeys.get(SLUG)).toBe(opened.key);
    expect((await readClip(cli, opened.clip, opened.key)).text).toBe("secret words");
    expect(await stored(SLUG)).toBeNull();
  });
});

describe("revealing a clip re-keyed since it was loaded", () => {
  /** Its creator re-keys the clip to `passphrase` as each of the next `times` reveals is sent. */
  function rekeyedOnEachReveal(by: ReturnType<typeof elsewhere>, passphrase: string, times = 1) {
    for (let i = 0; i < times; i++) onNext("POST", OPEN_ROUTE, () => rekeyAs(by, passphrase));
  }

  it("burns nothing under the new key, then loads it again and opens it under that key", async () => {
    const { by } = await sealedUnder("same");
    rekeyedOnEachReveal(by, "same");
    const io = withPassphrase("same");
    const cli = cliOnSite(io.io);
    const opened = await openClip(cli, SLUG, true);
    // Each load finds it locked under a key it holds none of, and loads it again proving it.
    expect(sent()).toEqual([GET, GET, OPEN, GET, GET, OPEN]);
    expect((await readClip(cli, opened.clip, opened.key)).text).toBe("secret words");
    expect(io.written.stderr).toBe(
      "The clip's key changed since it was loaded. Loading it again.\n",
    );
    expect(await stored(SLUG)).toBeNull();
  });

  it("burns nothing when the new key's passphrase isn't the one given", async () => {
    const { by, clip } = await sealedUnder("old");
    rekeyedOnEachReveal(by, "new");
    await expect(openClip(cliOnSite(withPassphrase("old").io), SLUG, true)).rejects.toMatchObject({
      kind: "passphrase",
    });
    expect(sent()).toEqual([GET, GET, OPEN, GET]);
    const now = await stored(SLUG);
    expect(now?.key_id).not.toBe(clip.keyId);
  });

  it.each(["encryption", "keyRequired"] as const)(
    "loads it again and reveals it once a reveal is refused as %s",
    async (code) => {
      await sealedUnder("same");
      failNext("POST", OPEN_ROUTE, refusal(code));
      const io = withPassphrase("same");
      const opened = await openClip(cliOnSite(io.io), SLUG, true);
      // Locked at first, then sealed for the key it proves, after the refusal too.
      expect(sent()).toEqual([GET, GET, OPEN, GET, OPEN]);
      expect(opened.burned).toBe(true);
      expect(io.written.stderr).toBe(
        "The clip's key changed since it was loaded. Loading it again.\n",
      );
    },
  );

  it("stops after a few tries while the key keeps changing, burning nothing", async () => {
    const { by } = await sealedUnder("same");
    rekeyedOnEachReveal(by, "same", 4);
    // The proof of the key the reveal opened is another key's by then.
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "keyRequired",
    });
    expect(sent().filter((r) => r === OPEN)).toHaveLength(3);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("asks to reveal once, however many times its key changed", async () => {
    const { by } = await sealedUnder("same");
    rekeyedOnEachReveal(by, "same");
    const io = withPassphrase("same", { interactive: true, answers: ["y"] });
    await openClip(cliOnSite(io.io), SLUG, false);
    expect(io.written.asked).toEqual([
      "This clip burns after reading: showing it deletes it for everyone. Show it? [y/N] ",
    ]);
  });

  it("asks the passphrase at the terminal once, however many times its key changed", async () => {
    const { by } = await sealedUnder("same");
    rekeyedOnEachReveal(by, "same");
    const io = ioDouble({ interactive: true, answers: ["same", "y"] });
    const opened = await openClip(cliOnSite(io.io), SLUG, false);
    expect(opened.burned).toBe(true);
    // Unlocked first: only then does the clip tell it burns after reading.
    expect(io.written.asked).toEqual([
      "Passphrase: ",
      "This clip burns after reading: showing it deletes it for everyone. Show it? [y/N] ",
    ]);
  });

  it("tries no reveal again once another device revealed it first", async () => {
    await sealedUnder("same");
    // Another reader, which proves the key as it reveals.
    onNext("POST", OPEN_ROUTE, () => openClip(elsewhere("same"), SLUG, true));
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "notFound",
    });
    expect(sent()).toEqual([GET, GET, OPEN]);
  });

  it("tries no reveal again that lost the race to burn it inside the server", async () => {
    await sealedUnder("same");
    // Two reveals between the clip's read and its burn: only `pnpm test:db` has two sessions.
    failNext("POST", OPEN_ROUTE, refusal("alreadyRevealed"));
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "alreadyRevealed",
    });
    expect(sent()).toEqual([GET, GET, OPEN]);
  });

  it("burns nothing of a clip made again under the name since it was loaded", async () => {
    const { by } = await sealedUnder("same");
    onNext("POST", OPEN_ROUTE, async () => {
      await deleteAs(by);
      await seedClip("made again", { by, burnAfterRead: true, encrypt: true });
    });
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "replaced",
    });
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("reveals no clip made again under the name while its key changed", async () => {
    const { by } = await sealedUnder("same");
    onNext("POST", OPEN_ROUTE, async () => {
      await rekeyAs(by, "same"); // re-keyed: this reveal is refused
      // Then deleted and made again under the name, before the CLI loads it again.
      onNext("GET", CLIP_ROUTE, async () => {
        await deleteAs(by);
        await seedClip("made again", { by, burnAfterRead: true, encrypt: true });
      });
    });
    const io = withPassphrase("same", { interactive: true, answers: ["y"] });
    await expect(openClip(cliOnSite(io.io), SLUG, false)).rejects.toMatchObject({
      kind: "refused",
      code: "replaced",
    });
    // The clip made again comes locked too, and is opened to tell it is another.
    expect(sent()).toEqual([GET, GET, OPEN, GET, GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });
});
