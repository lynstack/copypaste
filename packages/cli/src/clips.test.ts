import { readFile } from "node:fs/promises";
import { ApiError } from "@copypaste/client/api";
import { longestResendWait, sendUntilAnswered } from "@copypaste/client/outbox";
import type * as Cipher from "@copypaste/crypto/cipher";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it, vi } from "vitest";
import { CLI_RESEND_FOR_MS, cliResending, keyFor, openClip, readClip } from "./clips.ts";
import { NO_ANSWER_TRYING_AGAIN, tryingAgain } from "./failure-words.ts";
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
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";

vi.mock("@copypaste/crypto/cipher", async (importOriginal) => ({
  ...(await importOriginal<typeof Cipher>()),
  deriveKey: (await import("./test/fast-keys.ts")).fastDeriveKey,
}));

const { failNext, onNext, refusal, sent, settled, stored } = setupTestSite();

const OPEN_ROUTE = "/api/clip/open";
const [GET, OPEN] = [`GET ${CLIP_ROUTE}`, `POST ${OPEN_ROUTE}`];

/** The CLI with `passphrase` in its environment. */
const withPassphrase = (passphrase: string, more: Parameters<typeof ioDouble>[0] = {}) =>
  ioDouble({ ...more, env: { [PASSPHRASE_ENV]: passphrase } });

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

describe("keyFor and readClip", () => {
  it("read a plain clip with no key, asking nothing", async () => {
    const { io, written } = ioDouble({ interactive: true });
    const cli = cliOnSite(io);
    await seedClip("plain");
    const { clip } = await openClip(cli, SLUG, false);
    expect(await keyFor(cli, clip)).toBeNull();
    expect((await readClip(cli, clip, null)).text).toBe("plain");
    expect(written.asked).toEqual([]);
  });

  it("open an encrypted clip under its passphrase's key, and refuse another", async () => {
    await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const cli = cliOnSite(withPassphrase("right").io);
    const { clip, key } = await openClip(cli, SLUG, false);
    expect((await readClip(cli, clip, key)).text).toBe("secret");
    const wrong = await keyFor(cliOnSite(withPassphrase("wrong").io), clip);
    await expect(readClip(cli, clip, wrong)).rejects.toMatchObject({
      kind: "passphrase",
      message: "Wrong passphrase.",
    });
  });

  it("refuse an encrypted clip the server sent no salt for", async () => {
    const clip = {
      encrypted: true,
      salt: null,
      keyKind: "passphrase",
      kdfIterations: 600_000,
    } as const;
    await expect(keyFor(cliOnSite(withPassphrase("right").io), clip)).rejects.toThrow(
      "The server named no whole key for an encrypted clip",
    );
  });

  it("refuse a clip under a link's key, asking no passphrase", async () => {
    const { io, written } = ioDouble({ interactive: true });
    const clip = {
      encrypted: true,
      salt: SAVE_CASE.salt,
      keyKind: "link",
      kdfIterations: null,
    } as const;
    await expect(keyFor(cliOnSite(io), clip)).rejects.toMatchObject({
      kind: "passphrase",
      message: "This clip opens only with its full link.",
    });
    expect(written.asked).toEqual([]);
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

  it("opens it under the passphrase's key, saying it burned", async () => {
    const { key } = await sealedUnder("right");
    const cli = cliOnSite(withPassphrase("right").io);
    const opened = await openClip(cli, SLUG, true);
    expect(opened).toMatchObject({ key, burned: true });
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
    expect(sent()).toEqual([GET, OPEN, GET, OPEN]);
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
    expect(sent()).toEqual([GET, OPEN, GET]);
    const now = await stored(SLUG);
    expect(now?.salt).not.toBe(clip.salt);
  });

  it("stops after a few tries while the key keeps changing, burning nothing", async () => {
    const { by } = await sealedUnder("same");
    rekeyedOnEachReveal(by, "same", 4);
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "encryption",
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

  it("tries no reveal again once another device revealed it first", async () => {
    const { clip } = await sealedUnder("same");
    const reader = elsewhere();
    onNext("POST", OPEN_ROUTE, () =>
      sendUntilAnswered((idempotencyKey) =>
        reader.api.reveal(clip, { expectSalt: clip.salt }, { idempotencyKey }),
      ),
    );
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "notFound",
    });
    expect(sent()).toEqual([GET, OPEN]);
  });

  it("tries no reveal again that lost the race to burn it inside the server", async () => {
    await sealedUnder("same");
    // Two reveals between the clip's read and its burn: only `pnpm test:db` has two sessions.
    failNext("POST", OPEN_ROUTE, refusal("alreadyOpened"));
    await expect(openClip(cliOnSite(withPassphrase("same").io), SLUG, true)).rejects.toMatchObject({
      code: "alreadyOpened",
    });
    expect(sent()).toEqual([GET, OPEN]);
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
    expect(sent()).toEqual([GET, OPEN, GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });
});
