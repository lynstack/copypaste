import type * as ClipKeys from "@copypaste/crypto/clip-keys";
import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { PASSPHRASE_ENV } from "./passphrase.ts";
import {
  advanceSettled,
  CLIP_ROUTE,
  cliOnSite,
  deleteAs,
  elsewhere,
  fakeTimers,
  giveReadLinkAs,
  PLAIN,
  rekeyAs,
  seedClip,
  SLUG,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";
import { POLL_MS, WAITING_FOR_CLIP, watchClip } from "./watch.ts";
import { putText } from "./writes.ts";

vi.mock("@copypaste/crypto/clip-keys", async (importOriginal) => {
  const real = await importOriginal<typeof ClipKeys>();
  const { fastSlotKeys } = await import("./test/fast-keys.ts");
  return { ...real, passphraseSlotKeys: fastSlotKeys(real.passphraseSlotKeys) };
});

const { failNext, refusal, sent, settled, stored } = setupTestSite();
const advance = advanceSettled(settled);

/** A watch without live sync of the clip `SLUG`, on `io`, until the returned `stop`. */
function watching(io = ioDouble().io, json = false) {
  const stopper = new AbortController();
  const done = watchClip(cliOnSite(io), SLUG, { liveSync: null, signal: stopper.signal, json });
  return { done, stop: () => stopper.abort() };
}

describe("watchClip, asking every POLL_MS", () => {
  it("writes the text, then each change, and waits on through a deletion", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io);
    await advance(0);
    expect(written.stdout).toBe("one\n");

    await advance(POLL_MS);
    expect(written.stdout).toBe("one\n");
    await putText(by, SLUG, "two\n", PLAIN);
    await advance(POLL_MS - 1);
    expect(written.stdout).toBe("one\n");
    await advance(1);
    expect(written.stdout).toBe("one\ntwo\n");
    expect(written.stderr).toMatch(/^Changed at /);

    const { createdAt: first } = await wholeClip(by);
    await deleteAs(by);
    await advance(POLL_MS);
    expect(written.stderr).toContain("The clip was deleted.");
    const { clip: again } = await seedClip("three", { by });
    expect(again.createdAt).not.toBe(first);
    await advance(POLL_MS);
    expect(written.stdout).toBe("one\ntwo\nthree\n");
    watch.stop();
    await watch.done;
  });

  it("writes no text again for a change that leaves it, but a clip made again with it", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io);
    await advance(0);
    // A new version, its text as it was.
    await giveReadLinkAs(by);
    await advance(POLL_MS);
    expect(written).toMatchObject({ stdout: "one\n", stderr: "" });

    // Deleted and made again between two asks: another clip, written though its text is the same.
    await deleteAs(by);
    await seedClip("one", { by });
    await advance(POLL_MS);
    expect(written.stdout).toBe("one\none\n");
    watch.stop();
    await watch.done;
  });

  it("writes a line for each version as JSON, its text the same or not", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io, true);
    await advance(0);
    await giveReadLinkAs(by);
    await advance(POLL_MS);
    const lines = written.stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as object);
    expect(lines).toEqual([
      expect.objectContaining({ version: 1, text: "one" }),
      expect.objectContaining({ version: 2, text: "one" }),
    ]);
    watch.stop();
    await watch.done;
  });

  it("says once that the name holds no clip yet, then writes the one made", async () => {
    fakeTimers();
    const { io, written } = ioDouble();
    const watch = watching(io);
    await advance(0);
    expect(written).toMatchObject({ stdout: "", stderr: WAITING_FOR_CLIP });
    await advance(POLL_MS);
    expect(written.stderr).toBe(WAITING_FOR_CLIP);
    await seedClip("made");
    await advance(POLL_MS);
    expect(written).toMatchObject({ stdout: "made\n", stderr: WAITING_FOR_CLIP });
    watch.stop();
    await watch.done;
  });

  it("writes one JSON line for each version, and for a deletion", async () => {
    fakeTimers();
    const { by, clip } = await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io, true);
    await advance(0);
    await deleteAs(by);
    await advance(POLL_MS);
    watch.stop();
    await watch.done;
    expect(
      written.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual([
      { slug: SLUG, version: clip.version, createdAt: clip.createdAt, text: "one" },
      { slug: SLUG, deleted: true },
    ]);
  });

  it("says a load failed, and goes on", async () => {
    fakeTimers();
    const { by } = await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io);
    await advance(0);
    failNext("GET", CLIP_ROUTE, "offline");
    await advance(POLL_MS);
    expect(written.stderr).toBe(
      "Couldn't load the clip: Couldn't reach the site. Check the connection, then try again.\n",
    );
    await putText(by, SLUG, "two", PLAIN);
    await advance(POLL_MS);
    expect(written.stdout).toBe("one\ntwo\n");
    watch.stop();
    await watch.done;
  });

  it("ends on a load refused for a day of reads, which no load mends before the next", async () => {
    fakeTimers();
    await seedClip("one");
    const { io, written } = ioDouble();
    const watch = watching(io);
    const ended = expect(watch.done).rejects.toMatchObject({ code: "siteReadsSpent" });
    await advance(0);
    failNext("GET", CLIP_ROUTE, refusal("siteReadsSpent"));
    await advance(POLL_MS);
    await ended;
    expect(written.stderr).toBe("");
    expect(written.stdout).toBe("one\n");
  });

  it("opens an encrypted clip it holds no key of, and again once its creator re-keys it", async () => {
    fakeTimers();
    const { by } = await seedClip("secret", { by: elsewhere("right"), encrypt: true });
    const { io, written } = ioDouble({ env: { [PASSPHRASE_ENV]: "right" } });
    const watch = watching(io);
    onTestFinished(() => watch.stop());
    // Opening a slot runs on Web Crypto, off the faked clock: done once the text is written.
    await vi.waitFor(() => expect(written.stdout).toBe("secret\n"));

    // Loaded locked under the new key, opened through the same passphrase's slot.
    await rekeyAs(by, "right");
    await putText(by, SLUG, "changed", PLAIN);
    await advance(POLL_MS);
    await vi.waitFor(() => expect(written.stdout).toBe("secret\nchanged\n"));
    watch.stop();
    await watch.done;
  });

  it("ends, once unlocked, for an encrypted burn-after-read clip, deleting nothing", async () => {
    await seedClip("once", { by: elsewhere("right"), encrypt: true, burnAfterRead: true });
    const io = ioDouble({ env: { [PASSPHRASE_ENV]: "right" } }).io;
    await expect(watching(io).done).rejects.toMatchObject({ kind: "refused", code: "sealed" });
    expect(await stored(SLUG)).not.toBeNull();
  });

  it("ends at once for a burn-after-read clip, which reading would delete", async () => {
    await seedClip("once", { burnAfterRead: true });
    await expect(watching().done).rejects.toMatchObject({ kind: "refused", code: "sealed" });
    expect(sent()).toEqual([`GET ${CLIP_ROUTE}`]);
    expect(await stored(SLUG)).not.toBeNull();
  });
});
