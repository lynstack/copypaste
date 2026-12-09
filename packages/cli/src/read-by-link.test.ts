import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sendUntilAnswered } from "@copypaste/client/outbox";
import { linkedKeyOf } from "@copypaste/client/sealing";
import type { LinkKind } from "@copypaste/core/access";
import { type HeldLink, holderLinkPath } from "@copypaste/core/clip-link";
import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { setupTestSite } from "@copypaste/server/test-site";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { EXIT_CODES } from "./cli-error.ts";
import { openKeyFor } from "./clips.ts";
import { REFUSAL_WORDS } from "./failure-words.ts";
import { uploadFiles } from "./files.ts";
import {
  deleteAs,
  elsewhere,
  giveReadLinkAs,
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

const PASSPHRASE = "a passphrase";
/** The link of `kind` carrying `held`, on the site the runs name. */
const linkOf = (held: HeldLink, kind: LinkKind = "read") =>
  `${RUN_SITE}${holderLinkPath(kind, held)}`;

/** The requests sent since the `from`th, the site's settings left out. */
const sentSince = (from: number) =>
  sent()
    .slice(from)
    .filter((r) => r !== "GET /api/settings");

describe("get by a read-only link", () => {
  it("writes an unencrypted clip's text, and as JSON with its link and no name", async () => {
    const { by } = await seedClip("hello");
    const held = await giveReadLinkAs(by);
    const before = sent().length;
    expect(await runOnSite(["get", linkOf(held)])).toMatchObject({
      code: 0,
      stdout: "hello",
      stderr: "",
    });
    expect(sentSince(before)).toEqual(["GET /api/clip/by-link"]);
    const copying = ioDouble();
    expect(await runOnSite(["get", linkOf(held), "--copy"], { io: copying })).toMatchObject({
      code: 0,
      stdout: "hello",
      clipboard: "hello",
    });
    const json = await runOnSite(["get", linkOf(held), "--json"]);
    const { expiresAt } = await wholeClip(by);
    expect(JSON.parse(json.stdout)).toEqual({
      slug: null,
      url: linkOf(held),
      text: "hello",
      encrypted: false,
      burnAfterRead: false,
      expiresAt,
      burned: false,
      files: [],
      saved: [],
    });
  });

  it("opens an encrypted clip's text and files' names with the link alone, asking nothing", async () => {
    const by = elsewhere(PASSPHRASE);
    await seedClip("secret words", { by, encrypt: true });
    const at = await mkdtemp(path.join(tmpdir(), "copypaste-link-"));
    await writeFile(path.join(at, "notes.txt"), "x");
    await uploadFiles(by, SLUG, [path.join(at, "notes.txt")], PLAIN);
    const held = await giveReadLinkAs(by);
    const before = sent().length;
    const json = await runOnSite(["get", linkOf(held), "--json"]);
    const stored = await wholeClip(by);
    expect(json).toMatchObject({ code: 0, stderr: "" });
    expect(JSON.parse(json.stdout)).toMatchObject({
      // The link as given, saying its clip is encrypted: one passed on from here says so too.
      url: linkOf(held),
      text: "secret words",
      encrypted: true,
      // Its size as stored, as `get` by its name says it: the ciphertext's.
      files: [{ name: "notes.txt", mime: "text/plain", size: stored.files[0]?.size }],
    });
    expect(sentSince(before)).toEqual(["GET /api/clip/by-link"]);
    expect(json.asked).toEqual([]);
  });

  it("says the link no longer works once it is turned off, or its clip ends", async () => {
    const { by } = await seedClip("hello");
    const { linkId, ...held } = await giveReadLinkAs(by);
    await turnOffLinkAs(by, linkId);
    expect(await runOnSite(["get", linkOf(held)])).toMatchObject({
      code: EXIT_CODES.notFound,
      stdout: "",
      stderr: `copypaste: ${REFUSAL_WORDS.linkGone}\n`,
    });
    const other = await giveReadLinkAs(by);
    await deleteAs(by);
    expect((await runOnSite(["get", linkOf(other)])).code).toBe(EXIT_CODES.notFound);
  });

  it("says a link whose key opens nothing of the clip is the wrong key, writing nothing", async () => {
    const by = elsewhere(PASSPHRASE);
    await seedClip("secret words", { by, encrypt: true });
    const clip = await wholeClip(by);
    const key = await openKeyFor(by, clip);
    // Named by the token of one secret, its slot wrapped by another's.
    const named = await by.linkKeys.newLink("read", linkedKeyOf(key, clip, null));
    const other = await by.linkKeys.newLink("read", linkedKeyOf(key, clip, null));
    const link = { ...named.link, readSlot: other.link.readSlot, replaces: null };
    await sendUntilAnswered((idempotencyKey) => by.api.addLink(clip, link, { idempotencyKey }));
    expect(await runOnSite(["get", linkOf(named)])).toMatchObject({
      code: EXIT_CODES.passphrase,
      stdout: "",
      stderr: "copypaste: This link's key doesn't open this clip.\n",
    });
  });

  // A site handing over text as written in place of an encrypted clip's.
  it("writes nothing of an unencrypted clip by a link that says its clip is encrypted", async () => {
    const { by } = await seedClip("forged");
    const held = await giveReadLinkAs(by);
    expect(await runOnSite(["get", linkOf({ ...held, encrypted: true })])).toMatchObject({
      code: EXIT_CODES.passphrase,
      stdout: "",
      stderr: "copypaste: This link's key doesn't open this clip.\n",
    });
  });

  it("refuses every other command at a read-only link, sending nothing", async () => {
    const { by } = await seedClip("hello");
    const held = await giveReadLinkAs(by);
    const before = sent().length;
    const commands = [["put"], ["append"], ["rm"], ["files"], ["watch"], ["download"], ["open"]];
    for (const [command, ...rest] of [...commands, ["upload", "x"]]) {
      const run = await runOnSite([defined(command), linkOf(held), ...rest]);
      expect(run).toMatchObject({
        code: EXIT_CODES.usage,
        stderr: "copypaste: That is a read-only link: only copypaste get reads it.\n",
      });
    }
    expect(sentSince(before)).toEqual([]);
    expect(await wholeClip(by)).toMatchObject({ slug: SLUG });
  });

  it("refuses to read by a write-only link, sending nothing", async () => {
    const before = sent().length;
    expect(
      await runOnSite([
        "get",
        linkOf({ secret: "AbC_-9xyzXYZ0123456789", encrypted: false }, "write"),
      ]),
    ).toMatchObject({
      code: EXIT_CODES.usage,
      stdout: "",
      stderr: "copypaste: That is a write-only link: only copypaste send sends by it.\n",
    });
    expect(sentSince(before)).toEqual([]);
  });
});
