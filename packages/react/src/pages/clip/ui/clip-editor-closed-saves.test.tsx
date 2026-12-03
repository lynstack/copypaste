// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import {
  advance,
  eventually,
  openTab,
  setupClipEditorTests,
  closeWhileSaveFails,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world, storedClip } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { leavingAsks } from "../test/leaving";
import { flushPending, pastLongestSaveRetry } from "../test/waits";

setupClipEditorTests();

/** The wait a failing save names (`Retry-After`). */
const RETRY_AFTER_MS = 60_000;

describe("ClipEditor saving a closed editor's words", () => {
  it("keeps trying a closed editor's save refused as stale while the clip can't be fetched", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.staleSaves = 1;
    world.failGet = 503;
    const gets = world.gets;
    a.type("hello, mine");
    a.close();
    await eventually(() => expect(world.saveAttempts).toBe(1));
    // The refusal's fetch fails.
    await eventually(() => expect(world.gets).toBe(gets + 1));
    world.failGet = null;

    await eventually(() => expect(serverContent()).toBe("hello, mine"));
  });

  it("merges a closed editor's words with what other devices saved first, refused by none", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.savedFirst = ["1: hello", "2: hello"];
    a.type("hello, mine");
    a.close();

    // Each append commits over whatever others saved since, so one request saves this text.
    await eventually(() => expect(serverContent()).toBe("1: hello, mine"));
    expect(world.bodies).toHaveLength(1);
    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("1: hello, mine"));
    expect(reopened.hasRescueBanner()).toBe(false);
  });

  it("saves a closed editor's last words later, and tells the live devices", async () => {
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(world.members.size).toBe(2));
    await eventually(() => expect(b.text()).toBe("hello"));
    world.failSave = 503;
    world.failSaveRetryAfterMs = RETRY_AFTER_MS;
    a.type("words typed before leaving");
    a.close();
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    await advance(RETRY_AFTER_MS);
    expect(serverContent()).toBe("words typed before leaving");
    await eventually(() => expect(b.text()).toBe("words typed before leaving"));
  });

  it("merges a closed editor's late save with words saved since, losing neither", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    world.failSave = 503;
    world.failSaveRetryAfterMs = RETRY_AFTER_MS;
    old.type("old words");
    old.close();
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    // Back on the same clip within the minute; small steps, so the old retry doesn't come due.
    const reopened = openTab();
    await flushPending();
    expect(reopened.text()).toBe("hello");
    reopened.type("newer words");
    await pastSaveDebounce();
    expect(serverContent()).toBe("newer words");

    await pastLongestSaveRetry();
    const merged = serverContent() ?? "";
    expect(merged).toContain("old words");
    expect(merged).toContain("newer words");
    await eventually(() => expect(reopened.text()).toBe(merged));
    expect(reopened.hasRescueBanner()).toBe(false);
  });

  it("asks before the tab closes while a closed editor checks a stale refusal", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await closeWhileSaveFails(a, "my words");
    world.clip = { ...storedClip(), version: storedClip().version + 1 }; // a setting changed
    const answerCheck = holdAt("getGate");
    const gets = world.gets;
    await eventually(() => expect(world.gets).toBe(gets + 1)); // the check, held
    expect(serverContent()).toBe("hello");
    expect(leavingAsks()).toBe(true);

    await answerCheck();
    await pastLongestSaveRetry();
    expect(serverContent()).toBe("my words");
    expect(leavingAsks()).toBe(false);
  });

  it("offers a closed editor's refused words in the next editor opened on the clip", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.clip = {
      ...storedClip(),
      content: "newer text",
      version: storedClip().version + 1,
    };
    await pastLongestSaveRetry();
    expect(serverContent()).toBe("newer text");

    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("newer text"));
    expect(await reopened.copyRescued()).toBe("old words");
  });

  it("offers a closed editor's words once its clip is gone", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.clip = null;
    await pastLongestSaveRetry();

    const reopened = openTab();
    await reopened.findText(/Not saved yet/);
    expect(await reopened.copyRescued()).toBe("old words");
  });

  it("offers a closed editor's words refused for good in the next editor", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.failSave = 403;
    await pastLongestSaveRetry();
    world.failSave = null;

    const reopened = openTab();
    await eventually(() => expect(reopened.text()).toBe("hello"));
    expect(await reopened.copyRescued()).toBe("old words");
  });

  it("hands words offered but not dismissed to the next editor on the clip", async () => {
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    await closeWhileSaveFails(old, "old words");
    world.clip = {
      ...storedClip(),
      content: "newer text",
      version: storedClip().version + 1,
    };
    const first = openTab();
    await pastLongestSaveRetry();
    expect(first.hasRescueBanner()).toBe(true);
    first.close();

    const second = openTab();
    await eventually(() => expect(second.text()).toBe("newer text"));
    expect(await second.copyRescued()).toBe("old words");
  });

  it("offers a closed editor's words once, though its refusal and the reload both give them up", async () => {
    handOverKey();
    world.slowEncryptMs = 1_000;
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const old = openTab();
    await eventually(() => expect(old.text()).toBe("hello"));
    old.type("slow words");
    await pastSaveDebounce(); // the save is encrypting
    old.close();
    world.clip = { ...world.clip, keyId: "newkeyidnewkeyid", version: world.clip.version + 1 };
    await pastLongestSaveRetry();

    const reopened = openTab();
    await eventually(() => expect(reopened.hasRescueBanner()).toBe(true));
    expect(await reopened.copyRescued()).toBe("slow words");
  });

  it("keeps a closed editor's words when only its own save changed the version", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.loseNextAnswer = true; // "first" is saved, but this tab never gets the response
    a.type("first");
    await eventually(() => expect(serverContent()).toBe("first"));
    a.type("first and second");
    a.close();

    await pastLongestSaveRetry();
    expect(serverContent()).toBe("first and second");
  });

  it("keeps a closed editor's words when only a setting changed the version", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = 503;
    world.failSaveRetryAfterMs = RETRY_AFTER_MS;
    a.type("my words");
    a.close();
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;
    // Another device turns burn-after-read on and off: the version moves, the text doesn't.
    world.clip = { ...storedClip(), version: storedClip().version + 2 };

    await pastLongestSaveRetry();
    expect(serverContent()).toBe("my words");
  });

  it("gives up a closed editor's words once the passphrase changed elsewhere", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, keyId: "keyidkeyidkeyid0", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await closeWhileSaveFails(a, "my words");
    // Re-encrypted under a new passphrase; the text reads the same, but not with a's key.
    world.clip = {
      ...storedClip(),
      keyId: "newkeyidnewkeyid",
      version: storedClip().version + 1,
    };

    await pastLongestSaveRetry();
    expect(serverContent()).toBe("enc:hello");
    const reopened = openTab();
    await reopened.findText(/enter the passphrase/i);
    expect(await reopened.copyRescued()).toBe("my words");
  });

  it("gives up a closed editor's words for someone else's, though they match words it sent before", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.type("A");
    await eventually(() => expect(serverContent()).toBe("A"));
    a.type("B");
    await eventually(() => expect(serverContent()).toBe("B"));
    await closeWhileSaveFails(a, "C");
    // Another device puts back the text "A".
    world.clip = { ...storedClip(), content: "A", version: storedClip().version + 1 };

    await pastLongestSaveRetry();
    expect(serverContent()).toBe("A");
  });
});
