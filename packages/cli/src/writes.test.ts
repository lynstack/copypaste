import { longestResendWait } from "@copypaste/client/outbox";
import { createSealing, SEAL_LIMITS } from "@copypaste/client/sealing";
import { KDF_ITERATIONS, maxCrdtStateBytes } from "@copypaste/core/limits";
import { API_PATHS } from "@copypaste/core/paths";
import { REFUSALS } from "@copypaste/core/refusals";
import {
  applyStored,
  docOfStored,
  encodeChangesSince,
  encodeState,
  seedDoc,
  textOf,
} from "@copypaste/crdt/text-state";
import * as cipher from "@copypaste/crypto/cipher";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { passphraseSlotKeys } from "@copypaste/crypto/clip-keys";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import {
  type Fault,
  memoryOwnerTokens,
  setupTestSite,
  SITE_ORIGIN,
} from "@copypaste/server/test-site";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { NO_ANSWER_TRYING_AGAIN, REFUSAL_WORDS } from "./failure-words.ts";
import { PASSPHRASE_ENV } from "./passphrase.ts";
import {
  advanceSettled,
  burnAfterReadAs,
  CLIP_ROUTE,
  cliOnSite,
  deleteAs,
  elsewhere,
  fakeTimers,
  PLAIN,
  rekeyAs,
  seedClip,
  SLUG,
  textOn,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";
import {
  addWordsTo,
  APPEND_MAY_HAVE_LANDED,
  type Appending,
  appendText,
  MAX_WRITE_ATTEMPTS,
  putText,
  removeClip,
  removedUnstorable,
} from "./writes.ts";

const MAX_CONTENT_BYTES = TEST_SITE_LIMITS.maxTextBytes;

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

const { site, onNext, failNext, refusal, sent, settled, stored } = setupTestSite();

const PASSPHRASE = "correct horse";
const passphraseIo = () => ioDouble({ env: { [PASSPHRASE_ENV]: PASSPHRASE } }).io;

const [GET, PUT, SETTINGS] = [
  `GET ${CLIP_ROUTE}`,
  `PUT ${CLIP_ROUTE}`,
  `GET ${API_PATHS.settings}`,
];

/** The requests to the clip's route the device under test sent, settings left out. */
const sentToClip = () => sent().filter((r) => r !== SETTINGS);

/** The bodies of the device under test's requests, in order. */
const bodies = () => site.requests.map((r) => r.body);

describe("putText", () => {
  it("makes the clip when the name holds none, as the home page does", async () => {
    const cli = cliOnSite();
    const options = { ...PLAIN, burnAfterRead: true, ttlMinutes: 120 };
    const sentAt = Date.now();
    expect(await putText(cli, SLUG, "hello", options)).toBe(true);
    const answeredAt = Date.now();
    expect(sentToClip()).toEqual([GET, PUT]);
    expect(bodies().at(-1)).toEqual({
      content: "hello",
      encrypted: false,
      burnAfterRead: true,
      ttlMinutes: 120,
      createOnly: true,
    });
    const made = await stored(SLUG);
    expect(made).toMatchObject({ content: "hello", burn_after_read: true });
    // 120 minutes from a moment within the create, which the server's clock reads once.
    const expiresAt = Date.parse(made?.expires_at ?? "");
    expect(expiresAt).toBeGreaterThanOrEqual(sentAt + 120 * 60_000);
    expect(expiresAt).toBeLessThanOrEqual(answeredAt + 120 * 60_000);
  });

  it.each([15, null])(
    "refuses a lifetime the site doesn't offer (%j), asking nothing",
    async (ttl) => {
      site.limits = { ...TEST_SITE_LIMITS, lifetimes: [30, 120], defaultLifetime: 120 };
      const options = { ...PLAIN, ttlMinutes: ttl };
      await expect(putText(cliOnSite(), SLUG, "hello", options)).rejects.toMatchObject({
        kind: "usage",
        message: "This site offers clips that last 30m, 2h.",
      });
      expect(sentToClip()).toEqual([GET]);
      expect(await stored(SLUG)).toBeNull();
    },
  );

  it("says it tries again while the site doesn't answer a create, then makes the clip once", async () => {
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, "offline");
    const { io, written } = ioDouble();
    const putting = putText(cliOnSite(io), SLUG, "hello", PLAIN);
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await putting).toBe(true);
    expect(sentToClip()).toEqual([GET, PUT, PUT]);
    expect(await stored(SLUG)).toMatchObject({ content: "hello" });
  });

  it("asks the site's limits once however many checks need them", async () => {
    await putText(cliOnSite(), SLUG, "hello", { ...PLAIN, ttlMinutes: 30 });
    expect(sent().filter((r) => r === SETTINGS)).toHaveLength(1);
  });

  it("leaves the lifetime to the site when none is asked for", async () => {
    await putText(cliOnSite(), SLUG, "hello", PLAIN);
    expect(bodies().at(-1)).not.toHaveProperty("ttlMinutes");
  });

  it("replaces a clip's text on the doc it read, over the version it read", async () => {
    const { by } = await seedClip("old words");
    await putText(by, SLUG, "older words", PLAIN);
    const before = await wholeClip(by);
    const cli = cliOnSite();
    expect(await putText(cli, SLUG, "new words", PLAIN)).toBe(false);
    const body = bodies().at(-1);
    expect(body).toMatchObject({
      content: "new words",
      expectKeyId: null,
      baseVersion: before.version,
      baseCreatedAt: before.createdAt,
      mustExist: true,
      saveId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(body).not.toHaveProperty("encrypted");
    expect(body).toHaveProperty("state", expect.any(String));
    expect(await textOn(cli)).toBe("new words");
  });

  // [case, what happens meanwhile, the requests the put sends]
  it.each([
    [
      "another device saved",
      (by: ReturnType<typeof elsewhere>) => putText(by, SLUG, "x", PLAIN),
      [GET, PUT, GET, PUT],
    ],
    [
      // Read again locked under a key it holds none of: loaded once more, proving the key.
      "its creator re-keyed it",
      (by: ReturnType<typeof elsewhere>) => rekeyAs(by, PASSPHRASE),
      [GET, PUT, GET, GET, PUT],
    ],
    ["another device deleted it", deleteAs, [GET, PUT, GET, PUT]],
    [
      "another device deleted it and made it again",
      async (by: ReturnType<typeof elsewhere>) => {
        await deleteAs(by);
        await seedClip("again", { by });
      },
      [GET, PUT, GET, PUT],
    ],
  ])("reads the clip again and saves again when %s meanwhile", async (_, race, sent) => {
    const { by } = await seedClip("old");
    const cli = cliOnSite(passphraseIo());
    onNext("PUT", CLIP_ROUTE, () => race(by));
    await putText(cli, SLUG, "new", PLAIN);
    expect(sentToClip()).toEqual(sent);
    expect(await textOn(cliOnSite(passphraseIo()))).toBe("new");
  });

  it(`gives up after ${MAX_WRITE_ATTEMPTS} tries while the clip keeps moving on`, async () => {
    const { by } = await seedClip("old");
    for (let i = 0; i < MAX_WRITE_ATTEMPTS; i++) {
      onNext("PUT", CLIP_ROUTE, () => putText(by, SLUG, `theirs ${i}`, PLAIN));
    }
    await expect(putText(cliOnSite(), SLUG, "new", PLAIN)).rejects.toMatchObject({
      code: "stale",
    });
    expect(sentToClip().filter((r) => r === PUT)).toHaveLength(MAX_WRITE_ATTEMPTS);
    expect(await textOn(by)).toBe(`theirs ${MAX_WRITE_ATTEMPTS - 1}`);
  });

  it("gives up at once on a refusal that isn't the clip moving on", async () => {
    const { by } = await seedClip("theirs");
    onNext("PUT", CLIP_ROUTE, () => burnAfterReadAs(by));
    await expect(putText(cliOnSite(), SLUG, "new", PLAIN)).rejects.toMatchObject({
      code: "deniedEdit",
    });
    expect(sentToClip()).toEqual([GET, PUT]);
    expect(await textOn(by)).toBe("theirs");
  });

  it("saves over a clip another device made after the name was found free", async () => {
    onNext("PUT", CLIP_ROUTE, () => seedClip("theirs"));
    const cli = cliOnSite();
    expect(await putText(cli, SLUG, "mine", PLAIN)).toBe(false);
    expect(sentToClip()).toEqual([GET, PUT, GET, PUT]);
    expect(await textOn(cli)).toBe("mine");
  });

  it("refuses a text past what a clip holds, sending nothing", async () => {
    const tooLarge = "a".repeat(MAX_CONTENT_BYTES + 1);
    const over = `The text is over ${MAX_CONTENT_BYTES / 1024} KB, this site's limit for a clip.`;
    await expect(putText(cliOnSite(), SLUG, tooLarge, PLAIN)).rejects.toMatchObject({
      kind: "refused",
      code: "tooLarge",
      message: `${over} Attach it as a file instead.`,
    });
    // A site with no file store has no file to attach it as.
    site.fileStore = false;
    await expect(putText(cliOnSite(), SLUG, tooLarge, PLAIN)).rejects.toMatchObject({
      kind: "refused",
      code: "tooLarge",
      message: over,
    });
    expect(sentToClip()).toEqual([]);
  });

  it.each([
    ["put", putText],
    ["append", appendText],
  ])("refuses to %s on a burn-after-read clip sealed to this device", async (_, write) => {
    const { by } = await seedClip("theirs", { burnAfterRead: true });
    await expect(write(cliOnSite(), SLUG, "new", PLAIN)).rejects.toMatchObject({
      kind: "refused",
      code: "deniedEdit",
      message: REFUSAL_WORDS.deniedEdit,
    });
    expect(sentToClip()).toEqual([GET]);
    expect(await textOn(by)).toBe("theirs");
  });

  it("changes a burn-after-read clip this device made", async () => {
    const cli = cliOnSite();
    await seedClip("mine", { by: cli, burnAfterRead: true });
    await putText(cli, SLUG, "new", PLAIN);
    expect(await textOn(cli)).toBe("new");
  });

  it("makes an encrypted clip in one slot, its passphrase's, which alone opens its text", async () => {
    const cli = cliOnSite(passphraseIo());
    vi.mocked(passphraseSlotKeys).mockClear();
    await putText(cli, SLUG, "secret", { ...PLAIN, encrypt: true });
    const body = bodies().at(-1);
    expect(body).toMatchObject({
      encrypted: true,
      keyId: expect.any(String),
      keyProof: expect.any(String),
      keySlots: [{ kind: "passphrase", kdfIterations: KDF_ITERATIONS }],
    });
    // The slot's key, derived at the count the slot names.
    expect(vi.mocked(passphraseSlotKeys).mock.calls).toEqual([
      [PASSPHRASE, expect.any(String), KDF_ITERATIONS],
    ]);
    expect(cli.heldKeys.get(SLUG)?.proof).toEqual(expect.any(String));
    expect((await stored(SLUG))?.content).not.toContain("secret");
    expect(await textOn(cli)).toBe("secret");
    const wrong = cliOnSite(ioDouble({ env: { [PASSPHRASE_ENV]: "wrong" } }).io);
    await expect(textOn(wrong)).rejects.toMatchObject({ kind: "passphrase" });
  });

  it("saves under an encrypted clip's key, naming its key id", async () => {
    const { clip } = await seedClip("old", { by: elsewhere(PASSPHRASE), encrypt: true });
    const cli = cliOnSite(passphraseIo());
    await putText(cli, SLUG, "new secret", PLAIN);
    expect(bodies().at(-1)).toMatchObject({ expectKeyId: clip.keyId });
    expect(await textOn(cli)).toBe("new secret");
  });
});

describe("appendText", () => {
  it("adds the words as one update, which merges into the text", async () => {
    const { by } = await seedClip("first");
    await putText(by, SLUG, "first", PLAIN);
    const before = await wholeClip(by);
    const cli = cliOnSite();
    expect(await appendText(cli, SLUG, ", then more", PLAIN)).toBe(false);
    expect(sentToClip()).toEqual([GET, PUT]);
    const body = bodies().at(-1);
    expect(body).toMatchObject({
      update: expect.any(String),
      snapshot: expect.any(String),
      expectKeyId: null,
      baseVersion: before.version,
      mustExist: true,
    });
    expect(body).not.toHaveProperty("content");
    expect(await textOn(cli)).toBe("first, then more");
  });

  it("adds the words once, sending the same update again, though its answer was lost", async () => {
    await seedClip("first");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, "answerLost");
    const { io, written } = ioDouble();
    const cli = cliOnSite(io);
    const appending = appendText(cli, SLUG, ", then more", PLAIN);
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await appending).toBe(false);
    expect(sentToClip()).toEqual([GET, PUT, PUT]);
    expect(bodies().at(-1)).toEqual(bodies().at(-2));
    expect(await textOn(cli)).toBe("first, then more");
  });

  it("adds the words once though the clip moved on past an append that landed", async () => {
    const { by } = await seedClip("first");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, "answerLost");
    // Another device saves the whole text over the append, past the version it was sent over.
    onNext("PUT", CLIP_ROUTE, () => putText(by, SLUG, "first, then more, and theirs", PLAIN));
    const { io, written } = ioDouble();
    const cli = cliOnSite(io);
    const appending = appendText(cli, SLUG, ", then more", PLAIN);
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await appending).toBe(false);
    expect(sentToClip()).toEqual([GET, PUT, PUT, GET]);
    expect(await textOn(cli)).toBe("first, then more, and theirs");
  });

  type Race = (by: ReturnType<typeof elsewhere>) => Promise<unknown>;
  const RACES: [string, Race, string][] = [
    ["another device saved", (by) => putText(by, SLUG, "x", PLAIN), "x+new"],
    ["its creator re-keyed it", (by) => rekeyAs(by, PASSPHRASE), "old+new"],
    ["another device deleted it", deleteAs, "+new"],
    [
      "another device deleted it and made it again",
      async (by) => {
        await deleteAs(by);
        await seedClip("again", { by });
      },
      "again+new",
    ],
  ];

  it.each([
    ["put", putText, "new", "new"],
    ["append", appendText, "+new", "old+new"],
  ])(
    "%ss again under the new key, the proof of its old one refused, once its creator re-keyed it",
    async (_, write, words, text) => {
      const { by } = await seedClip("old", { by: elsewhere(PASSPHRASE), encrypt: true });
      onNext("PUT", CLIP_ROUTE, () => rekeyAs(by, PASSPHRASE));
      await write(cliOnSite(passphraseIo()), SLUG, words, PLAIN);
      // Each load finds it locked under a key it holds none of, and loads it again proving it.
      expect(sentToClip()).toEqual([GET, GET, PUT, GET, GET, PUT]);
      expect(await textOn(cliOnSite(passphraseIo()))).toBe(text);
    },
  );

  it.each(RACES)(
    "adds the words afresh, once, when %s before its append landed",
    async (_, race, text) => {
      const { by } = await seedClip("old");
      onNext("PUT", CLIP_ROUTE, () => race(by));
      await appendText(cliOnSite(passphraseIo()), SLUG, "+new", PLAIN);
      expect(await textOn(cliOnSite(passphraseIo()))).toBe(text);
    },
  );

  it("adds the words to the clip made again after an append whose answer was lost", async () => {
    const { by } = await seedClip("old");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, "answerLost");
    onNext("PUT", CLIP_ROUTE, async () => {
      await deleteAs(by);
      await seedClip("again", { by });
    });
    const { io, written } = ioDouble();
    const appending = appendText(cliOnSite(io), SLUG, "+new", PLAIN);
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    await appending;
    expect(await textOn(by)).toBe("again+new");
  });

  /** A fault the site responds to a request with: `status`, as no route of its would. */
  function respondWith(status: number): Fault {
    return () => new Response(null, { status });
  }
  const TOO_MANY = "The site is getting too many requests. Trying again…\n";
  const HAD_A_PROBLEM = "The site had a problem (error 503). Trying again…\n";

  it.each<[string, [Fault, string][], string]>([
    ["its answer was lost", [["answerLost", NO_ANSWER_TRYING_AGAIN]], "old+new"],
    ["the site had a problem", [[respondWith(503), HAD_A_PROBLEM]], "old"],
    [
      "its answer was lost and then the site got too many requests",
      [
        ["answerLost", NO_ANSWER_TRYING_AGAIN],
        [respondWith(429), TOO_MANY],
      ],
      "old+new",
    ],
  ])(
    "says the words may have landed when the clip was re-keyed after %s",
    async (_, faults, text) => {
      const { by } = await seedClip("old");
      fakeTimers();
      vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
      for (const [fault] of faults) failNext("PUT", CLIP_ROUTE, fault);
      onNext("PUT", CLIP_ROUTE, () => rekeyAs(by, PASSPHRASE));
      const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: PASSPHRASE } });
      const appending = appendText(cliOnSite(io), SLUG, "+new", PLAIN);
      const failed = expect(appending).rejects.toMatchObject({
        kind: "offline",
        code: "mayHaveLanded",
        message: APPEND_MAY_HAVE_LANDED,
      });
      let said = "";
      for (const [attempt, [, words]] of faults.entries()) {
        said += words;
        await vi.waitFor(() => expect(written.stderr).toBe(said));
        await advanceSettled(settled)(longestResendWait(attempt));
      }
      await failed;
      expect(await textOn(cliOnSite(passphraseIo()))).toBe(text);
    },
  );

  const BUSY_REFUSAL: Fault = () =>
    Response.json({ error: REFUSALS.busy.error, code: "busy" }, { status: REFUSALS.busy.status });
  const BUSY = "Someone else is changing this clip. Trying again…\n";

  // Each refused before anything committed.
  it.each<[string, Fault, string]>([
    ["the site got too many requests", respondWith(429), TOO_MANY],
    ["the site was busy with another change", BUSY_REFUSAL, BUSY],
  ])("adds the words afresh when the clip was re-keyed after %s", async (_, fault, words) => {
    const { by } = await seedClip("old");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, fault);
    onNext("PUT", CLIP_ROUTE, () => rekeyAs(by, PASSPHRASE));
    const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: PASSPHRASE } });
    const appending = appendText(cliOnSite(io), SLUG, "+new", PLAIN);
    await vi.waitFor(() => expect(written.stderr).toBe(words));
    await advanceSettled(settled)(longestResendWait(0));
    expect(await appending).toBe(false);
    expect(sentToClip().filter((r) => r === PUT)).toHaveLength(3);
    expect(await textOn(cliOnSite(passphraseIo()))).toBe("old+new");
  });

  it(`gives up after ${MAX_WRITE_ATTEMPTS} tries while the clip keeps moving on, none unanswered`, async () => {
    const { by } = await seedClip("old");
    for (let n = 1; n <= MAX_WRITE_ATTEMPTS; n++) {
      onNext("PUT", CLIP_ROUTE, () => putText(by, SLUG, `old${"!".repeat(n)}`, PLAIN));
    }
    await expect(appendText(cliOnSite(), SLUG, "+new", PLAIN)).rejects.toMatchObject({
      code: "stale",
    });
    expect(sentToClip().filter((r) => r === PUT)).toHaveLength(MAX_WRITE_ATTEMPTS);
    expect(await textOn(by)).toBe(`old${"!".repeat(MAX_WRITE_ATTEMPTS)}`);
  });

  it("passes on a refusal not of the clip moving on, after a copy went unanswered", async () => {
    const { by } = await seedClip("old");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    failNext("PUT", CLIP_ROUTE, "answerLost");
    onNext("PUT", CLIP_ROUTE, () => burnAfterReadAs(by)); // its copy no longer this device's
    const { io, written } = ioDouble();
    const appending = appendText(cliOnSite(io), SLUG, "+new", PLAIN);
    const failed = expect(appending).rejects.toMatchObject({ code: "deniedEdit" });
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    await failed;
  });

  it("says the words may have landed when the last try's copy went unanswered", async () => {
    const { by } = await seedClip("old");
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    const saveOver = (n: number) => () => putText(by, SLUG, `old${"!".repeat(n)}`, PLAIN);
    for (let n = 1; n < MAX_WRITE_ATTEMPTS; n++) onNext("PUT", CLIP_ROUTE, saveOver(n));
    failNext("PUT", CLIP_ROUTE, "answerLost"); // the last try commits
    onNext("PUT", CLIP_ROUTE, saveOver(MAX_WRITE_ATTEMPTS)); // and its copy is behind
    const { io, written } = ioDouble();
    const appending = appendText(cliOnSite(io), SLUG, "+new", PLAIN);
    const failed = expect(appending).rejects.toMatchObject({
      kind: "offline",
      code: "mayHaveLanded",
    });
    await vi.waitFor(() => expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN));
    await advanceSettled(settled)(longestResendWait(0));
    await failed;
    // Every try sent, and the last one's copy: nothing more after it.
    expect(sentToClip().filter((r) => r === PUT)).toHaveLength(MAX_WRITE_ATTEMPTS + 1);
    expect(await textOn(by)).toBe(`old${"!".repeat(MAX_WRITE_ATTEMPTS)}`);
  });

  it("saves the whole text once the clip's log is full", async () => {
    await seedClip("first");
    failNext("PUT", CLIP_ROUTE, refusal("logFull"));
    const cli = cliOnSite();
    await appendText(cli, SLUG, "!", PLAIN);
    expect(sentToClip()).toEqual([GET, PUT, PUT]);
    expect(bodies().at(-2)).toHaveProperty("update");
    expect(bodies().at(-1)).toHaveProperty("content", "first!");
    expect(await textOn(cli)).toBe("first!");
  });

  it("removes a NUL another device appended before saving the whole text, saying so", async () => {
    const { by } = await seedClip("first");
    // Another client's append, which the server stores as it came.
    await appendText(by, SLUG, "\u0000", PLAIN);
    failNext("PUT", CLIP_ROUTE, refusal("logFull"));
    const { io, written } = ioDouble();
    const cli = cliOnSite(io);
    await appendText(cli, SLUG, "!", PLAIN);
    expect(bodies().at(-1)).toHaveProperty("content", "first!");
    expect(await textOn(by)).toBe("first!");
    expect(written.stderr).toBe(removedUnstorable(1));
    expect(removedUnstorable(2)).toBe("Removed 2 null characters, which no clip can store.\n");
  });

  it("says the NUL removed once, however many tries the whole save takes", async () => {
    const { by } = await seedClip("first");
    await appendText(by, SLUG, "\u0000", PLAIN);
    failNext("PUT", CLIP_ROUTE, refusal("logFull"));
    // The whole save refused for a newer version; read again, the append is refused as full again.
    onNext("PUT", CLIP_ROUTE, async () => {
      await appendText(by, SLUG, "?", PLAIN);
      failNext("PUT", CLIP_ROUTE, refusal("logFull"));
    });
    const { io, written } = ioDouble();
    await appendText(cliOnSite(io), SLUG, "!", PLAIN);
    expect(await textOn(by)).toBe("first?!");
    expect(
      bodies().filter((body) => typeof body === "object" && body !== null && "content" in body),
    ).toHaveLength(2);
    expect(written.stderr).toBe(removedUnstorable(1));
  });

  it("appends beside a NUL another device appended, replacing nothing", async () => {
    const { by } = await seedClip("first");
    await appendText(by, SLUG, "\u0000", PLAIN);
    const { io, written } = ioDouble();
    await appendText(cliOnSite(io), SLUG, "!", PLAIN);
    expect(await textOn(by)).toBe("first\u0000!");
    expect(written.stderr).toBe("");
  });

  it("saves the whole text, appending nothing, past what an update may hold", async () => {
    await seedClip("first");
    const cli = cliOnSite();
    const sealing = createSealing(cipher, () => ({ ...SEAL_LIMITS, maxUpdateBytes: 1 }));
    await appendText({ ...cli, sealing }, SLUG, "!", PLAIN);
    expect(sentToClip()).toEqual([GET, PUT]);
    expect(bodies().at(-1)).toHaveProperty("content", "first!");
    expect(await textOn(cli)).toBe("first!");
  });

  it("keeps the state it seals within the site's own cap, lower than any site's", async () => {
    const { sealing } = cliOnSite();
    const sealed = (bytes: number) =>
      sealing.sealText(null, {
        text: "x",
        state: new Uint8Array(bytes),
        snapshot: new Uint8Array(),
        createdAt: null,
      });
    const cap = maxCrdtStateBytes(TEST_SITE_LIMITS);
    expect(await sealed(cap)).toHaveProperty("state");
    expect(await sealed(cap + 1)).not.toHaveProperty("state");
  });

  it("makes the clip holding the words when the name holds none", async () => {
    const cli = cliOnSite();
    expect(await appendText(cli, SLUG, "only words", PLAIN)).toBe(true);
    expect(await textOn(cli)).toBe("only words");
  });

  it("refuses words that take the text past what a clip holds", async () => {
    const { by } = await seedClip("a".repeat(MAX_CONTENT_BYTES));
    await expect(appendText(cliOnSite(), SLUG, "b", PLAIN)).rejects.toMatchObject({
      code: "tooLarge",
    });
    expect(sentToClip()).toEqual([GET]);
    expect(await textOn(by)).toBe("a".repeat(MAX_CONTENT_BYTES));
  });

  it("appends under an encrypted clip's key, naming its key id", async () => {
    const { clip } = await seedClip("a", { by: elsewhere(PASSPHRASE), encrypt: true });
    const cli = cliOnSite(passphraseIo());
    await appendText(cli, SLUG, "b", PLAIN);
    expect(bodies().at(-1)).toMatchObject({ update: expect.any(String), expectKeyId: clip.keyId });
    expect(await textOn(cli)).toBe("ab");
  });
});

describe("removeClip", () => {
  it.each([
    ["agreed by the script", ioDouble().io, true],
    ["agreed at the terminal", ioDouble({ interactive: true, answers: ["y"] }).io, false],
  ])("deletes the clip %s", async (_, io, confirmed) => {
    await seedClip("x");
    await removeClip(cliOnSite(io), SLUG, confirmed);
    expect(await stored(SLUG)).toBeNull();
  });

  it("deletes an encrypted clip it made, asking no passphrase, which its creator needs not", async () => {
    const ownerTokens = memoryOwnerTokens();
    await seedClip("x", { by: cliOnSite(passphraseIo(), SITE_ORIGIN, ownerTokens), encrypt: true });
    // The same device in a later run: it holds no key.
    const { io, written } = ioDouble({ interactive: true, answers: ["y"] });
    await removeClip(cliOnSite(io, SITE_ORIGIN, ownerTokens), SLUG, false);
    expect(written.asked).toEqual(["Delete this clip for everyone? [y/N] "]);
    expect(await stored(SLUG)).toBeNull();
  });

  it("opens the key of a clip made again under its name to delete it, its owner token an earlier clip's", async () => {
    const ownerTokens = memoryOwnerTokens();
    const mine = cliOnSite(passphraseIo(), SITE_ORIGIN, ownerTokens);
    await seedClip("mine", { by: mine });
    await deleteAs(mine);
    await seedClip("theirs", { by: elsewhere(PASSPHRASE), encrypt: true });
    const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: PASSPHRASE } });
    const before = sentToClip().length;
    await removeClip(cliOnSite(io, SITE_ORIGIN, ownerTokens), SLUG, true);
    // Refused as needing the key; then its locked form opened, loaded proving it, and deleted.
    const DELETE = `DELETE ${CLIP_ROUTE}`;
    expect(sentToClip().slice(before)).toEqual([GET, DELETE, GET, DELETE]);
    expect(written.stderr).toBe("");
    expect(await stored(SLUG)).toBeNull();
  });

  it("deletes no clip made again under its name while it opened the key of the one agreed for", async () => {
    const ownerTokens = memoryOwnerTokens();
    const mine = cliOnSite(passphraseIo(), SITE_ORIGIN, ownerTokens);
    await seedClip("mine", { by: mine });
    await deleteAs(mine);
    const { by } = await seedClip("theirs", { by: elsewhere(PASSPHRASE), encrypt: true });
    // Found locked; made again before the load that proves its key.
    onNext("GET", CLIP_ROUTE, async () => {});
    onNext("GET", CLIP_ROUTE, async () => {
      await deleteAs(by);
      await seedClip("again", { by, encrypt: true });
    });
    const io = ioDouble({ env: { [PASSPHRASE_ENV]: PASSPHRASE } }).io;
    await expect(
      removeClip(cliOnSite(io, SITE_ORIGIN, ownerTokens), SLUG, true),
    ).rejects.toMatchObject({ kind: "refused", code: "replaced" });
    expect(await textOn(cliOnSite(passphraseIo()))).toBe("again");
  });

  it("opens another device's encrypted clip under its passphrase to delete it, proving its key", async () => {
    await seedClip("x", { by: elsewhere(PASSPHRASE), encrypt: true });
    await removeClip(cliOnSite(passphraseIo()), SLUG, true);
    expect(await stored(SLUG)).toBeNull();
  });

  it("says the clip is gone once it goes while its key opens", async () => {
    const { by } = await seedClip("x", { by: elsewhere(PASSPHRASE), encrypt: true });
    // Found locked; deleted before the load that proves its key.
    onNext("GET", CLIP_ROUTE, async () => {});
    onNext("GET", CLIP_ROUTE, () => deleteAs(by));
    await expect(removeClip(cliOnSite(passphraseIo()), SLUG, true)).rejects.toMatchObject({
      kind: "notFound",
    });
    expect(sentToClip()).toEqual([GET, GET]);
  });

  it("deletes nothing of another device's encrypted clip under a wrong passphrase", async () => {
    await seedClip("x", { by: elsewhere(PASSPHRASE), encrypt: true });
    const io = ioDouble({ env: { [PASSPHRASE_ENV]: "wrong" } }).io;
    await expect(removeClip(cliOnSite(io), SLUG, true)).rejects.toMatchObject({
      kind: "passphrase",
      message: "Wrong passphrase.",
    });
    expect(sentToClip()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it.each([
    ["with no terminal", ioDouble().io, "Run again with --yes to delete it."],
    ["when the person says no", ioDouble({ interactive: true, answers: ["n"] }).io, "Not deleted."],
  ])("deletes nothing unless agreed: %s", async (_, io, message) => {
    await seedClip("x");
    await expect(removeClip(cliOnSite(io), SLUG, false)).rejects.toMatchObject({
      kind: "confirm",
      message,
    });
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("refuses a burn-after-read clip sealed to this device before asking anything", async () => {
    const { io, written } = ioDouble({ interactive: true, answers: ["y"] });
    await seedClip("x", { burnAfterRead: true });
    await expect(removeClip(cliOnSite(io), SLUG, false)).rejects.toMatchObject({
      kind: "refused",
      code: "deniedDelete",
      message: REFUSAL_WORDS.deniedDelete,
    });
    expect(written.asked).toEqual([]);
    expect(sentToClip()).toEqual([GET]);
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("deletes the clip it was agreed for, not one made again while the person decided", async () => {
    const { by } = await seedClip("first");
    const { io } = ioDouble({ interactive: true });
    io.confirm = async () => {
      await deleteAs(by);
      await seedClip("again", { by });
      return true;
    };
    await expect(removeClip(cliOnSite(io), SLUG, false)).rejects.toMatchObject({
      code: "replaced",
    });
    expect(await textOn(by)).toBe("again");
  });

  it("says it tries again while the site doesn't answer, then deletes the clip", async () => {
    fakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    await seedClip("x");
    failNext("DELETE", CLIP_ROUTE, "offline");
    const { io, written } = ioDouble();
    const removing = removeClip(cliOnSite(io), SLUG, true);
    await advanceSettled(settled)(longestResendWait(0) - 1);
    expect(sentToClip()).toEqual([GET, `DELETE ${CLIP_ROUTE}`]);
    expect(written.stderr).toBe(NO_ANSWER_TRYING_AGAIN);
    await advanceSettled(settled)(1);
    await removing;
    expect(sentToClip()).toEqual([GET, `DELETE ${CLIP_ROUTE}`, `DELETE ${CLIP_ROUTE}`]);
    expect(await stored(SLUG)).toBeNull();
  });

  it("deletes the clip once, though the answer to its delete was lost", async () => {
    await seedClip("x");
    failNext("DELETE", CLIP_ROUTE, "answerLost");
    await removeClip(cliOnSite(), SLUG, true);
    expect(sentToClip()).toEqual([GET, `DELETE ${CLIP_ROUTE}`, `DELETE ${CLIP_ROUTE}`]);
    expect(await stored(SLUG)).toBeNull();
  });

  it("says there is no clip by that name", async () => {
    await expect(removeClip(cliOnSite(), SLUG, true)).rejects.toMatchObject({
      kind: "notFound",
    });
  });
});

describe("writing past a race", () => {
  it("gives up when the name keeps being taken and freed", async () => {
    /** Another device takes the name as the CLI makes it, and frees it as the CLI reads it. */
    const takeThenFree = (tries: number) =>
      onNext("PUT", CLIP_ROUTE, async () => {
        const { by } = await seedClip("theirs");
        if (tries > 1) onNext("GET", CLIP_ROUTE, () => deleteAs(by));
        if (tries > 1) takeThenFree(tries - 1);
      });
    takeThenFree(MAX_WRITE_ATTEMPTS);
    await expect(putText(cliOnSite(), SLUG, "w", PLAIN)).rejects.toMatchObject({
      kind: "failed",
      message: "The clip keeps changing. Try again.",
    });
    expect(sentToClip().filter((r) => r === PUT)).toHaveLength(MAX_WRITE_ATTEMPTS);
  });

  it("passes on a create the site refuses for another reason", async () => {
    onNext("PUT", CLIP_ROUTE, async () => {
      site.limits = { ...TEST_SITE_LIMITS, maxTextBytes: 1 };
    });
    await expect(putText(cliOnSite(), SLUG, "words", PLAIN)).rejects.toMatchObject({
      code: "tooLarge",
    });
    expect(await stored(SLUG)).toBeNull();
  });
});

describe("addWordsTo", () => {
  const CREATED = "2026-01-01T00:00:00.000Z";

  /**
   * A clip's stored state holding a change set aside, as when a device saved before another's
   * change it built on reached it: "old", with "B" made on an "A" the state lacks.
   */
  function stateHoldingAside() {
    const base = seedDoc("old", "old");
    const a = new Y.Doc();
    Y.applyUpdateV2(a, Y.encodeStateAsUpdateV2(base));
    textOf(a).insert(3, "A");
    const beforeB = Y.encodeStateVector(a);
    textOf(a).insert(4, "B");
    const lacking = docOfStored({ text: "old", state: null, updates: [], stored: "old" });
    applyStored(lacking, [encodeChangesSince(a, beforeB)]);
    return encodeState(lacking);
  }

  const read = (state: Uint8Array<ArrayBuffer>, updates: Uint8Array<ArrayBuffer>[] = []) =>
    docOfStored({ text: "old", state, updates, stored: "old" });

  it.each([
    ["holds it already, its append landed", true, null],
    ["lacks it, its append lost", false, "old+new"],
  ])(
    "merges an update that may have landed in a clip holding changes aside that %s",
    (_, landed, text) => {
      const state = stateHoldingAside();
      const appending: Appending = {
        added: "+new",
        update: null,
        madeFor: null,
        mayHaveLanded: false,
      };
      const update = addWordsTo(read(state), CREATED, appending);
      appending.mayHaveLanded = true;
      const doc = read(state, landed && update ? [update] : []);
      const again = addWordsTo(doc, CREATED, appending);
      expect(again === null).toBe(text === null);
      if (text !== null) expect(textOf(doc).toString()).toBe(text);
    },
  );
});
