import { setupTestSite } from "@copypaste/server/test-site";
import { describe, expect, it } from "vitest";
import {
  advanceSettled,
  CLIP_ROUTE,
  cliOnSite,
  deleteAs,
  fakeTimers,
  PLAIN,
  seedClip,
  SLUG,
  wholeClip,
} from "./test/cli-site.ts";
import { ioDouble } from "./test/io-double.ts";
import { POLL_MS, WAITING_FOR_CLIP, watchClip } from "./watch.ts";
import { putText } from "./writes.ts";

const { failNext, sent, settled, stored } = setupTestSite();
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

  it("ends at once for a burn-after-read clip, which reading would delete", async () => {
    await seedClip("once", { burnAfterRead: true });
    await expect(watching().done).rejects.toMatchObject({ kind: "refused", code: "sealed" });
    expect(sent()).toEqual([`GET ${CLIP_ROUTE}`]);
    expect(await stored(SLUG)).not.toBeNull();
  });
});
