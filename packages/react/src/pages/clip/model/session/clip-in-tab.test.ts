// @vitest-environment jsdom
import { longestResendWait } from "@copypaste/client/outbox";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "#/shared/api";
import { BURN_FILE_GRACE_MINUTES } from "#/shared/config";
import { newTabKeys } from "#/shared/crypto";
import { verbatim } from "#/shared/i18n";
import { ClipInTab } from "./clip-in-tab";
import { clipFixture, PASSPHRASE_SOURCE } from "../../test/fake-world";
import { leavingAsks } from "../../test/leaving";
import { flushPending } from "../../test/timers";
import { rescue } from "../text/rescued";

/** Two clips one name held, by when each was made. */
const CREATED = "2026-01-01T00:00:00.000Z";
const LATER = "2026-02-01T00:00:00.000Z";

const words = rescue("my words", verbatim("Not saved."), "plain");

describe("ClipInTab, the words closed editors gave up", () => {
  it("keeps words until an editor on the clip opens, and hands them over once", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    clip.handOverWords(words);
    const first = vi.fn();
    clip.claimWords(first)();
    const second = vi.fn();
    clip.claimWords(second)();
    expect(first).toHaveBeenCalledWith(words);
    expect(second).not.toHaveBeenCalled();
  });

  it("hands words straight to an editor already open on the clip", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const onWords = vi.fn();
    const release = clip.claimWords(onWords);
    clip.handOverWords(words);
    expect(onWords).toHaveBeenCalledWith(words);
    release();
    const later = vi.fn();
    clip.claimWords(later)();
    expect(later).not.toHaveBeenCalled();
  });

  it("hands words to the newest editor only, though two are open on the clip", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const first = vi.fn();
    const second = vi.fn();
    const releaseFirst = clip.claimWords(first);
    const releaseSecond = clip.claimWords(second);
    clip.handOverWords(words);
    releaseFirst();
    releaseSecond();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith(words);
  });

  it("asks before the tab closes while words wait, and not once claimed", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    expect(leavingAsks()).toBe(false);
    clip.handOverWords(words);
    expect(leavingAsks()).toBe(true);
    clip.claimWords(() => {})();
    expect(leavingAsks()).toBe(false);
  });
});

describe("ClipInTab, encryption turned on", () => {
  const key = {} as CryptoKey;
  const createdAt = "2026-01-01T00:00:00.000Z";
  /** A clip in a tab of its own, and how many times it told a member something changed. */
  function clipWithMember() {
    const keys = newTabKeys();
    const clip = new ClipInTab("my-clip", keys);
    const member = { encryptedHere: vi.fn(), changed: vi.fn() };
    clip.join(member);
    return { keys, clip, member };
  }

  it("counts a change turning encryption on as under way until it ends, saying so each time", async () => {
    const { clip, member } = clipWithMember();
    let finish = () => {};
    const work = clip.whileEncrypting(() => new Promise<void>((resolve) => (finish = resolve)));
    expect(clip.turningEncryptionOn).toBe(true);
    finish();
    await work;
    expect(clip.turningEncryptionOn).toBe(false);
    expect(member.changed).toHaveBeenCalledTimes(2);
  });

  it("holds the key its own encryption landed under, until the tab forgets it, and says so", () => {
    const { keys, clip, member } = clipWithMember();
    const landed = { salt: "new", source: PASSPHRASE_SOURCE, createdAt, version: 2 };
    clip.encryptedHere(key, landed);
    expect(keys.held("my-clip")?.key).toBe(key);
    expect(clip.lastEncryption).toEqual({ key, landed });
    expect(member.encryptedHere).toHaveBeenCalledWith(key, landed);
    keys.forget("my-clip", "new");
    expect(clip.lastEncryption).toBeNull();
    expect(member.changed).toHaveBeenCalledTimes(1);
  });

  // Kept when first held, so a load asked since still drops it if it opens nothing.
  it("leaves a key the tab already holds as it was kept", () => {
    const { keys, clip } = clipWithMember();
    const held = { key, salt: "new", source: PASSPHRASE_SOURCE, createdAt, keptAt: 1 };
    keys.hold("my-clip", held);
    clip.encryptedHere(key, { salt: "new", source: PASSPHRASE_SOURCE, createdAt, version: 2 });
    expect(keys.held("my-clip")).toEqual(held);
  });
});

describe("ClipInTab, the writes its sessions send", () => {
  const lost = () => new ApiError(0, "offline");

  beforeEach(() => void vi.useFakeTimers());

  /** A write the test answers, through `clip`'s outbox, and every send of it. */
  function pendingWrite(clip: ClipInTab, tag: Parameters<ClipInTab["send"]>[0]) {
    const sends: { fail: (err: unknown) => void; answer: () => void }[] = [];
    const done = clip.send(
      tag,
      () => () => new Promise<void>((answer, fail) => void sends.push({ answer, fail })),
    );
    return { done, sends };
  }

  it("tells every session each time a write is queued, sent, stuck or answered", async () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const changed = vi.fn();
    clip.join({ encryptedHere: () => {}, changed });
    const write = pendingWrite(clip, { kind: "expiry", expiresAt: null, createdAt: CREATED });
    await flushPending();
    write.sends[0]?.answer();
    await write.done;
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("names the kind of its oldest write that can't reach the server, while it can't", async () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const write = pendingWrite(clip, { kind: "delete" });
    void pendingWrite(clip, { kind: "expiry", expiresAt: null, createdAt: CREATED });
    await flushPending();
    expect(clip.stuckWrite).toBeNull();
    write.sends[0]?.fail(lost());
    await flushPending();
    expect(clip.stuckWrite).toBe("delete");
    await vi.advanceTimersByTimeAsync(longestResendWait(0));
    // Sent again, it may reach the server: no longer stuck, though its first answer was lost.
    expect(write.sends).toHaveLength(2);
    expect(clip.stuckWrite).toBeNull();
    write.sends[1]?.answer();
    await write.done;
    expect(clip.stuckWrite).toBeNull();
  });

  it("says a turn of encryption on lost an answer until it is answered, and never a turn off", async () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const on = pendingWrite(clip, { kind: "encryption", turnsOn: true });
    await flushPending();
    expect(clip.turnOnAnswerLost).toBe(false);
    on.sends[0]?.fail(lost());
    await vi.advanceTimersByTimeAsync(longestResendWait(0)); // sent again
    // Sent again: it may have landed all the same.
    expect(clip.turnOnAnswerLost).toBe(true);
    on.sends[1]?.answer();
    await on.done;
    expect(clip.turnOnAnswerLost).toBe(false);

    const off = pendingWrite(clip, { kind: "encryption", turnsOn: false });
    await flushPending();
    off.sends[0]?.fail(lost());
    await flushPending();
    expect(clip.turnOnAnswerLost).toBe(false);
  });

  it("shows a burn-after-read change on its way, and keeps text off the channel while it may turn it on", async () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const on = pendingWrite(clip, { kind: "burn", value: true, createdAt: CREATED });
    expect(clip.burn.newest?.value).toBe(true);
    expect(clip.burn.mayTurnOn(CREATED)).toBe(true);
    expect(clip.burn.mayTurnOn("2026-02-01T00:00:00.000Z")).toBe(false);
    await flushPending();
    on.sends[0]?.answer();
    await on.done;
    expect(clip.burn.newest).toBeNull();
    expect(clip.burn.mayTurnOn(CREATED)).toBe(false);
  });

  it("counts as a burn-after-read change none of the tab's other writes", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    void pendingWrite(clip, { kind: "expiry", expiresAt: null, createdAt: CREATED });
    void pendingWrite(clip, { kind: "delete" });
    expect(clip.burn.newest).toBeNull();
    expect(clip.expiry.changes).toEqual([{ kind: "expiry", expiresAt: null, createdAt: CREATED }]);
  });

  it("keeps burn-after-read chosen for a clip not created yet, telling every session, until a clip settles it", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const changed = vi.fn();
    clip.join({ encryptedHere: () => {}, changed });
    expect(clip.burn.forNewClip).toBe(false);

    clip.burn.chooseForNewClip(true, null);
    expect(clip.burn.forNewClip).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
    clip.burn.chooseForNewClip(true, null); // the same choice tells no one
    expect(changed).toHaveBeenCalledTimes(1);

    clip.burn.settle({ createdAt: CREATED, burnVersion: 1, burnAfterRead: true, isOwner: false });
    expect(clip.burn.forNewClip).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  describe("settling burn-after-read chosen for a clip not created yet", () => {
    /** A tab that chose `chosen` (null: nothing) for its new clip, and what it tells. */
    function tabChoosing(chosen: boolean | null, { createSent }: { createSent: boolean }) {
      const clip = new ClipInTab("my-clip", newTabKeys());
      const writeFailed = vi.fn();
      clip.join({ encryptedHere: () => {}, changed: () => {}, writeFailed });
      if (chosen !== null) clip.burn.chooseForNewClip(chosen, null);
      if (createSent) clip.burn.noteCreateSent();
      return { burn: clip.burn, writeFailed };
    }

    // The tab's own clip: this device owns it, found since the tab sent a create. Any other was
    // made elsewhere: not owned here, or found with no create sent (another tab's).
    it.each([
      { chosen: null, sent: true, owner: true, burn: false, change: null, said: false },
      { chosen: true, sent: true, owner: true, burn: true, change: null, said: false },
      { chosen: true, sent: true, owner: true, burn: false, change: true, said: false },
      { chosen: false, sent: true, owner: true, burn: true, change: false, said: false },
      { chosen: false, sent: true, owner: true, burn: false, change: null, said: false },
      { chosen: null, sent: true, owner: false, burn: false, change: null, said: false },
      { chosen: true, sent: true, owner: false, burn: false, change: null, said: true },
      { chosen: true, sent: false, owner: true, burn: false, change: null, said: true },
      { chosen: true, sent: true, owner: false, burn: true, change: null, said: false },
      { chosen: false, sent: true, owner: false, burn: false, change: null, said: false },
      { chosen: false, sent: false, owner: true, burn: true, change: null, said: false },
    ])(
      "chosen $chosen, a create sent $sent, owned $owner, burn $burn: change $change, said $said",
      ({ chosen, sent, owner, burn: burnAfterRead, change, said }) => {
        const { burn, writeFailed } = tabChoosing(chosen, { createSent: sent });
        const found = { createdAt: CREATED, burnVersion: 1, burnAfterRead, isOwner: owner };
        expect(burn.settle(found)).toBe(change);
        expect(writeFailed).toHaveBeenCalledTimes(said ? 1 : 0);
        expect(burn.forNewClip).toBe(false);
        // Settled once: a clip found again says and sends nothing more.
        expect(burn.settle(found)).toBeNull();
        expect(writeFailed).toHaveBeenCalledTimes(said ? 1 : 0);
      },
    );

    const older = { createdAt: CREATED, burnVersion: 1, burnAfterRead: false, isOwner: false };

    it("settles nothing by a clip made no later than the one the choosing page knew gone", () => {
      const { burn, writeFailed } = tabChoosing(null, { createSent: false });
      burn.settle(older);
      burn.chooseForNewClip(true, burn.newestFoundBy(Date.now()));
      expect(burn.settle(older)).toBeNull(); // a late answer about it
      expect(burn.forNewClip).toBe(true);
      burn.settle({ ...older, createdAt: LATER });
      expect(burn.forNewClip).toBe(false);
      expect(writeFailed).toHaveBeenCalledTimes(1);
    });

    it("settles by a clip found after the choosing page found the name free", () => {
      const { burn, writeFailed } = tabChoosing(null, { createSent: false });
      const freeAt = Date.now(); // the choosing page's load, before another page found the clip
      vi.advanceTimersByTime(1);
      burn.settle(older);
      burn.chooseForNewClip(true, burn.newestFoundBy(freeAt));
      burn.settle(older);
      expect(burn.forNewClip).toBe(false);
      expect(writeFailed).toHaveBeenCalledTimes(1);
    });

    it("keeps a choice for a clip made after the latest any choosing page knew gone", () => {
      const { burn } = tabChoosing(null, { createSent: false });
      burn.chooseForNewClip(true, CREATED);
      burn.chooseForNewClip(true, null); // another page, which knew none gone
      expect(burn.settle(older)).toBeNull();
      expect(burn.forNewClip).toBe(true);
      burn.settle({ ...older, createdAt: LATER });
      burn.chooseForNewClip(true, null); // chosen afresh: for any clip
      burn.settle(older);
      expect(burn.forNewClip).toBe(false);
    });

    it("takes the later of two pages' clips known gone, whichever chose first", () => {
      const { burn } = tabChoosing(null, { createSent: false });
      burn.chooseForNewClip(true, CREATED);
      burn.chooseForNewClip(true, LATER);
      expect(burn.settle({ ...older, createdAt: LATER })).toBeNull();
      expect(burn.forNewClip).toBe(true);
    });

    it("names the newest clip found by a time, each by when it was first found", () => {
      const { burn } = tabChoosing(null, { createSent: false });
      const before = Date.now();
      vi.advanceTimersByTime(1);
      burn.settle({ ...older, createdAt: LATER });
      const laterFound = Date.now();
      vi.advanceTimersByTime(1);
      burn.settle(older); // made earlier, found later
      burn.settle({ ...older, createdAt: LATER }); // found again
      expect(burn.newestFoundBy(before)).toBeNull();
      expect(burn.newestFoundBy(laterFound)).toBe(LATER);
      expect(burn.newestFoundBy(Date.now())).toBe(LATER);
    });

    it("says nothing of a clip found sealed for a reader, which burns", () => {
      const { burn, writeFailed } = tabChoosing(true, { createSent: true });
      expect(burn.settle({ createdAt: CREATED })).toBeNull();
      expect(writeFailed).not.toHaveBeenCalled();
      expect(burn.forNewClip).toBe(false);
    });

    it("takes no clip for the tab's own once one settled the choice since the create", () => {
      const { burn } = tabChoosing(false, { createSent: true });
      burn.settle({ createdAt: CREATED, burnVersion: 1, burnAfterRead: false, isOwner: false });
      burn.chooseForNewClip(true, null);
      const owned = { createdAt: LATER, burnVersion: 1, burnAfterRead: false, isOwner: true };
      expect(burn.settle(owned)).toBeNull();
    });
  });

  it("keeps text off the channel while the newest setting it was told burns", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    clip.burn.settle({ createdAt: CREATED, burnVersion: 2, burnAfterRead: true });
    clip.burn.settle({ createdAt: CREATED, burnVersion: 1, burnAfterRead: false }); // from before
    expect(clip.burn.mayTurnOn(CREATED)).toBe(true);
    // A clip made again under the name, not loaded yet: the old one's setting isn't its own.
    expect(clip.burn.mayTurnOn("2026-02-01T00:00:00.000Z")).toBe(false);
    clip.burn.settle({ createdAt: CREATED, burnVersion: 3, burnAfterRead: false });
    expect(clip.burn.mayTurnOn(CREATED)).toBe(false);
  });

  it("tells every session a burn-after-read answer, keeping its version for the next change", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const told: unknown[] = [];
    clip.join({ encryptedHere: () => {}, changed: () => {}, settingAnswered: (c) => told.push(c) });
    const answer = { createdAt: CREATED, burnVersion: 4, burnAfterRead: true } as Parameters<
      typeof clip.burn.answered
    >[0];
    clip.burn.answered(answer);
    expect(told).toEqual([answer]);
    expect(clip.burn.answeredVersion(CREATED)).toBe(4);
    expect(clip.burn.answeredVersion("2026-02-01T00:00:00.000Z")).toBeNull();
    // Before any session takes the answer in its queue, text stays off the channel.
    expect(clip.burn.mayTurnOn(CREATED)).toBe(true);
  });
});

describe("ClipInTab, the expiry answered to its sessions' changes", () => {
  const meta = (createdAt: string, expiryVersion: number) =>
    ({ createdAt, expiryVersion }) as Parameters<ClipInTab["expiry"]["answered"]>[0];

  it("keeps the newest version, of the newest clip, and tells every session the answer", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const told: unknown[] = [];
    clip.join({ encryptedHere: () => {}, changed: () => {}, settingAnswered: (c) => told.push(c) });
    clip.expiry.answered(meta(CREATED, 2));
    clip.expiry.answered(meta(CREATED, 1)); // an answer from before
    expect(clip.expiry.answeredVersion(CREATED)).toBe(2);
    expect(told).toHaveLength(2);
    clip.expiry.answered(meta(LATER, 0));
    expect(clip.expiry.answeredVersion(CREATED)).toBeNull();
    expect(clip.expiry.answeredVersion(LATER)).toBe(0);
  });
});

describe("ClipInTab, the clip a session revealed", () => {
  it("holds it for a page opened later until the clip's files can't be fetched", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const clip = new ClipInTab("my-clip", newTabKeys());
    const revealed = { clip: clipFixture(), key: null, salt: null, burnedAt: Date.now() };
    clip.shareRevealed(revealed);
    vi.advanceTimersByTime(BURN_FILE_GRACE_MINUTES * 60_000 - 1);
    expect(clip.forgetRevealedIfStale()).toBe(revealed);
    vi.advanceTimersByTime(1);
    expect(clip.forgetRevealedIfStale()).toBeNull();
  });
});

describe("ClipInTab, news a session says", () => {
  const news = verbatim("Removed.");
  const later = verbatim("Removed again.");
  const member = (told?: (n: unknown) => void) => ({
    encryptedHere: () => {},
    changed: () => {},
    ...(told ? { told } : {}),
  });

  it("tells every session on the clip once, and no one who joins later", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    const heard: string[] = [];
    clip.join(member(() => heard.push("first")));
    clip.join(member());
    clip.join(member(() => heard.push("second")));
    clip.say(news);
    clip.join(member(() => heard.push("later")));
    expect(heard).toEqual(["first", "second"]);
    expect(clip.takeNewsFor(CREATED)).toEqual([]);
  });

  it("holds news for the clip made at a time, for the page showing that clip only", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    clip.holdNewsFor(CREATED, news);
    clip.holdNewsFor(CREATED, later);
    expect(clip.takeNewsFor(CREATED)).toEqual([news, later]);
    expect(clip.takeNewsFor(CREATED)).toEqual([]);
  });

  it.each([
    ["a clip made again under the name", CREATED, LATER],
    ["news held since for another clip", LATER, CREATED],
  ])("drops held news once a page shows %s", (_case, heldFor, shown) => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    clip.holdNewsFor(heldFor, news);
    expect(clip.takeNewsFor(shown)).toEqual([]);
    expect(clip.takeNewsFor(heldFor)).toEqual([]);
  });

  it("holds news for one clip at a time, the newest", () => {
    const clip = new ClipInTab("my-clip", newTabKeys());
    clip.holdNewsFor(CREATED, news);
    clip.holdNewsFor(LATER, later);
    expect(clip.takeNewsFor(LATER)).toEqual([later]);
  });
});
