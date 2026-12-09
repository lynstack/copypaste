// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { fireEvent, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError } from "#/shared/api";
import {
  eventually,
  openPanelRows,
  openTab,
  pastSaveDebounce,
  setupClipEditorTests,
  type Tab,
} from "../test/clip-editor-tabs";
import { handOverKey } from "../test/fake-crypto";
import { SENDER_SECRET, sendEntryByLink, takeEntries, writeLinkKept } from "../test/fake-entries";
import { appendedElsewhere, clipWithState, serverText } from "../test/fake-server-text";
import { encryptedClip, holdLinks, world } from "../test/fake-world";
import { holdAt, holdNextAppend } from "../test/held-requests";
import { flushPending } from "../test/waits";

setupClipEditorTests();

const body = () => within(document.body);
/** A clip holding a write-only link, as the server lists it and the clip names it. */
function clipWithWriteLink(clip = clipWithState("hello")) {
  world.clip = clip;
  holdLinks([writeLinkKept(clip.keyId)]);
}

const KEY_ID = "keyidkeyidkeyid0";
/** The secret of another write-only link than the one the tests' entries are sent by. */
const OTHER_SECRET = "ZyX_-0abcABC9876543210";
const OTHER_LINK_ID = "88888888-8888-4888-8888-888888888888";

/** The strip of `tab` saying entries wait, if it shows. */
const strip = (tab: Tab) => tab.queryText(/sent into this clip/);
/** An entry whose text alone is as long as the test site lets a clip's text be. */
const TOO_LONG = "x".repeat(TEST_SITE_LIMITS.maxTextBytes);

describe("ClipEditor merging what a write-only link sends", () => {
  it("merges an entry sent while it is open, a paragraph after the text, and takes it from the clip", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const version = world.clip?.version ?? 0;
    sendEntryByLink("sent in");
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await eventually(() => expect(serverText()).toBe("hello\n\nsent in"));
    expect(world.entries).toEqual([]);
    expect(world.clip).toMatchObject({ version: version + 1, pendingEntries: 0 });
    expect(strip(a)).toBeNull();
  });

  it("merges the entries a clip holds as it opens, in the order sent", async () => {
    clipWithWriteLink();
    sendEntryByLink("one");
    sendEntryByLink("two\n");
    sendEntryByLink("three");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\none\n\ntwo\n\nthree"));
    await eventually(() => expect(serverText()).toBe("hello\n\none\n\ntwo\n\nthree"));
    expect(world.entries).toEqual([]);
  });

  it("merges entries left by a link since turned off, as the clip says it holds some", async () => {
    clipWithWriteLink();
    sendEntryByLink("left behind");
    holdLinks([]);
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\nleft behind"));
  });

  it("asks nothing of a clip that holds no entry and no write-only link", async () => {
    world.clip = clipWithState("hello");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    expect(world.entryLists).toBe(0);
  });

  it("reads no entries of a clip it may not edit, whatever news of them it hears", async () => {
    clipWithWriteLink(encryptedClip());
    openTab();
    await eventually(() => body().getByLabelText("Passphrase"));
    await flushPending();
    sendEntryByLink("a secret");
    await flushPending();
    expect(world.entryLists).toBe(0);
    expect(world.entries).toHaveLength(1);
  });

  it("opens an encrypted clip's entries under its key, and merges their text sealed", async () => {
    handOverKey();
    clipWithWriteLink(encryptedClip());
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    sendEntryByLink("a secret");
    await eventually(() => expect(a.text()).toBe("hello\n\na secret"));
    expect(world.entries).toEqual([]);
    // Neither the entry nor the update that merged it reached the server as written.
    expect(JSON.stringify([world.bodies, world.log])).not.toContain("a secret");
  });

  // The entry public key seals for anyone who has it, the server among them: only an entry
  // sealed with the secret of a link the clip holds is one its holder sent.
  // [who sealed it, the secret it was sealed with, the links the clip holds as it is read]
  it.each([
    ["a server sealed with a secret of its own", OTHER_SECRET, [writeLinkKept(KEY_ID)]],
    ["a link since turned off sent", SENDER_SECRET, []],
    ["a link since replaced sent", SENDER_SECRET, [writeLinkKept(KEY_ID, OTHER_SECRET)]],
    // A secret listed as written is no link's the clip's key holder gave: the server chose it.
    [
      "a server sealed for a link it lists as written",
      OTHER_SECRET,
      [writeLinkKept(null, OTHER_SECRET)],
    ],
  ])("merges nothing of an encrypted clip's entry that %s, and drops it", async (_, by, links) => {
    handOverKey();
    clipWithWriteLink(encryptedClip());
    sendEntryByLink("not its holder's", by);
    holdLinks(links);
    const a = openTab();
    await eventually(() => expect(world.entryDrops).toEqual([{ through: 1, count: 1 }]));
    await flushPending();
    expect(world.entries).toEqual([]);
    expect(a.text()).toBe("hello");
    expect(strip(a)).toBeNull();
    expect(JSON.stringify(world.bodies)).not.toContain("not its holder's");
  });

  // What the page offers to copy is the person's text now: a link turned off must not take it.
  it("keeps an encrypted clip's entries it opened waiting, though their link is replaced since", async () => {
    handOverKey();
    clipWithWriteLink(encryptedClip());
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    sendEntryByLink(TOO_LONG);
    await eventually(() => expect(strip(a)).not.toBeNull());
    holdLinks([writeLinkKept(KEY_ID, OTHER_SECRET, OTHER_LINK_ID)]);
    sendEntryByLink("short", OTHER_SECRET);
    // Read again with the new link alone: the one opened before still waits, beside the new one.
    await a.findText(/^2 items sent into this clip are waiting/);
    await flushPending();
    expect(world.entries).toHaveLength(2);
    expect(world.entryDrops).toEqual([]);
    expect(a.text()).toBe("hello");
  });

  // [the clip, what was sent into it, whether its link's changes say entries can be lost]
  it.each([
    ["an encrypted clip holding entries that wait", true, TOO_LONG, true],
    ["an encrypted clip holding none", true, null, false],
    // Taken as written, whatever became of their link.
    ["an unencrypted clip holding entries that wait", false, TOO_LONG, false],
  ])(
    "says before a write-only link of %s is turned off or replaced what can be lost",
    async (_, encrypted, sent, says) => {
      if (encrypted) handOverKey();
      clipWithWriteLink(encrypted ? encryptedClip() : undefined);
      const a = openTab();
      await eventually(() => expect(a.text()).toBe("hello"));
      if (sent !== null) {
        sendEntryByLink(sent);
        await eventually(() => expect(strip(a)).not.toBeNull());
      }
      await eventually(() => body().getByRole("button", { name: /^Write-only link/ }));
      openPanelRows("Write-only link");
      const warning = () => body().queryByText(/still waiting/)?.textContent ?? null;
      for (const change of ["Turn off", "New link"]) {
        fireEvent.click(await body().findByRole("button", { name: change }));
        body().getByRole("button", { name: "Cancel" });
        expect(warning()).toBe(
          says
            ? "1 item sent into this clip is still waiting. Copy it first: once this link stops working, it can be lost."
            : null,
        );
        fireEvent.click(body().getByRole("button", { name: "Cancel" }));
        expect(warning()).toBeNull();
      }
      // Asked, not done: the link and what waits are as they were.
      expect(world.links).toHaveLength(1);
      expect(world.entries).toHaveLength(sent === null ? 0 : 1);
    },
  );

  it("merges what each of an encrypted clip's write-only links sent, and nothing a stranger did", async () => {
    handOverKey();
    world.clip = encryptedClip();
    holdLinks([writeLinkKept(KEY_ID), writeLinkKept(KEY_ID, OTHER_SECRET, OTHER_LINK_ID)]);
    sendEntryByLink("by the first");
    sendEntryByLink("forged", "QqQ_-1qqqQQQ1111111111");
    sendEntryByLink("by the second", OTHER_SECRET);
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\nby the first\n\nby the second"));
    expect(world.entries).toEqual([]);
  });

  it("drops an entry that doesn't open, as a sender may send anything, changing no text", async () => {
    handOverKey();
    clipWithWriteLink(encryptedClip());
    world.entries = [{ seq: 1, keyId: KEY_ID, entry: "QUJD" }];
    world.entrySeq = 1;
    world.clip = world.clip && { ...world.clip, pendingEntries: 1 };
    const a = openTab();
    await eventually(() => expect(world.entryDrops).toEqual([{ through: 1, count: 1 }]));
    await flushPending();
    expect(world.entries).toEqual([]);
    expect(a.text()).toBe("hello");
    expect(strip(a)).toBeNull();
  });

  it("shows an entry only once the server stored it, and keeps what is typed meanwhile", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const send = holdNextAppend();
    sendEntryByLink("sent in");
    await flushPending();
    expect(a.text()).toBe("hello");
    a.type("hello typed");
    await send();
    await eventually(() => expect(a.text()).toContain("sent in"));
    await pastSaveDebounce();
    await eventually(() => expect(serverText()).toBe(a.text()));
    // Typed where the entry joined, at the text's end: both stay, in whichever order they merge.
    expect(a.text().match(/ typed/g)).toHaveLength(1);
    expect(a.text().match(/sent in/g)).toHaveLength(1);
  });

  it("merges an entry once though two pages of the tab, and another device, hear of it", async () => {
    clipWithWriteLink();
    const a = openTab();
    const again = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(again.text()).toBe("hello"));
    await flushPending();
    sendEntryByLink("sent in");
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await eventually(() => expect(again.text()).toBe("hello\n\nsent in"));
    await flushPending();
    expect(serverText()).toBe("hello\n\nsent in");
    expect(world.entries).toEqual([]);
  });

  it("leaves its text as it was when another device merged the entries first, showing them once", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const send = holdNextAppend();
    sendEntryByLink("sent in");
    await flushPending();
    // Another device merges it while this page's merge is on its way.
    appendedElsewhere("hello\n\nsent in");
    expect(takeEntries({ through: 1, count: 1 })).toBe(true);
    await send();
    // Refused, it loads the clip the other device wrote: the entry shows once, never twice.
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await flushPending();
    expect(serverText()).toBe("hello\n\nsent in");
    expect(strip(a)).toBeNull();
  });

  it("saves what the text owes the server first, a deletion's whole save among it, then merges", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const sent = world.bodies.length;
    a.type("he");
    sendEntryByLink("sent in");
    await eventually(() => expect(serverText()).toBe("he\n\nsent in"));
    expect(a.text()).toBe("he\n\nsent in");
    // The deletion went as a save of the whole text, never beside the stored text in an update.
    const kinds = world.bodies
      .slice(sent)
      .map((b) => (b.update === undefined ? "whole" : b.entries ? "merge" : "append"));
    expect(kinds).toEqual(["whole", "merge"]);
  });

  it("merges the entries a clip holds as it opens though its channel never joins", async () => {
    clipWithWriteLink();
    sendEntryByLink("sent in");
    holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
  });

  it("merges an entry sent while it was off the channel once it joins, as its news was missed", async () => {
    clipWithWriteLink();
    const join = holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    sendEntryByLink("sent in");
    await flushPending();
    expect(a.text()).toBe("hello");
    await join();
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
  });

  it("merges an entry sent after it opened once a save's response tells of it, with no channel", async () => {
    clipWithWriteLink();
    holdAt("joinGate");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    sendEntryByLink("sent in");
    await flushPending();
    expect(a.text()).toBe("hello");
    a.type("hello typed");
    await pastSaveDebounce();
    await eventually(() => expect(a.text()).toContain("sent in"));
    await eventually(() => expect(serverText()).toBe(a.text()));
    expect(world.entries).toEqual([]);
  });

  it("shows a merge whose response was lost as merged, with no channel to hear of it", async () => {
    clipWithWriteLink();
    holdAt("joinGate");
    sendEntryByLink("sent in");
    world.loseNextAnswer = true;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await flushPending();
    expect(serverText()).toBe("hello\n\nsent in");
    // Never said to have failed: not shown, and nothing of it read out.
    expect(body().queryByText(/Couldn't take in/)).toBeNull();
  });

  it("keeps merging entries that come as fast as it merges them, saying none failed", async () => {
    clipWithWriteLink();
    holdAt("joinGate");
    sendEntryByLink("one");
    // Another entry comes as each merge commits, more often than a lost race is tried again.
    const more = ["two", "three", "four", "five"];
    const append = api.append.bind(api);
    vi.spyOn(api, "append").mockImplementation(async (...args) => {
      const answer = await append(...args);
      const next = more.shift();
      if (next !== undefined) sendEntryByLink(next);
      return answer;
    });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\none\n\ntwo\n\nthree\n\nfour\n\nfive"));
    await flushPending();
    expect(world.entries).toEqual([]);
    expect(body().queryByText(/Couldn't take in/)).toBeNull();
  });

  it("folds the clip's updates when they are too many to take a merge, then merges", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const full = new ApiError(409, "refused", { code: "logFull" });
    vi.spyOn(api, "append").mockRejectedValueOnce(full);
    const sent = world.bodies.length;
    sendEntryByLink("sent in");
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await eventually(() => expect(serverText()).toBe("hello\n\nsent in"));
    // A save of the whole text folded them before the merge was sent again.
    expect(world.bodies.slice(sent).some((b) => b.update === undefined)).toBe(true);
    expect(strip(a)).toBeNull();
  });

  it("shows the entry though the response to its merge was lost, once", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    world.loseNextAnswer = true;
    sendEntryByLink("sent in");
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    await flushPending();
    expect(serverText()).toBe("hello\n\nsent in");
    expect(strip(a)).toBeNull();
  });

  it("keeps entries whose text doesn't fit the clip waiting, to copy or drop, asked twice", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    sendEntryByLink(TOO_LONG);
    await a.findText(
      "1 item sent into this clip is waiting: its text is full. Shorten the text to take it in, or copy and discard it.",
    );
    expect(a.text()).toBe("hello");
    expect(world.entries).toHaveLength(1);
    body().getByRole("button", { name: "Copy" });
    const discard = body().getByRole("button", { name: "Discard" });
    fireEvent.click(discard);
    expect(world.entries).toHaveLength(1);
    fireEvent.click(body().getByRole("button", { name: "Discard 1 item for good?" }));
    await eventually(() => expect(world.entries).toEqual([]));
    await eventually(() => expect(strip(a)).toBeNull());
    expect(a.text()).toBe("hello");
    expect(serverText()).toBe("hello");
  });

  it("says when it couldn't take entries in, and takes them in when asked again", async () => {
    clipWithWriteLink();
    sendEntryByLink("sent in");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
    world.failEntries = true;
    sendEntryByLink("later");
    await flushPending();
    // Nothing was read of them: nothing to say they wait.
    expect(strip(a)).toBeNull();
    world.failEntries = false;
    const fail = holdNextAppend(new ApiError(0, "offline"));
    sendEntryByLink("again");
    await flushPending();
    await fail();
    await a.findText("Couldn't take in 2 items sent into this clip.");
    fireEvent.click(body().getByRole("button", { name: "Try again" }));
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in\n\nlater\n\nagain"));
    await eventually(() => expect(strip(a)).toBeNull());
  });

  it("says entries wait once other devices kept taking some first, each time it read them", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const taken = new ApiError(409, "refused", { code: "entriesChanged" });
    const append = vi.spyOn(api, "append").mockRejectedValue(taken);
    sendEntryByLink("sent in");
    await a.findText("Couldn't take in 1 item sent into this clip.");
    expect(append).toHaveBeenCalledTimes(3);
    expect(a.text()).toBe("hello");
    append.mockRestore();
    fireEvent.click(body().getByRole("button", { name: "Try again" }));
    await eventually(() => expect(a.text()).toBe("hello\n\nsent in"));
  });

  it("keeps entries it couldn't drop waiting, to drop again", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    sendEntryByLink(TOO_LONG);
    await a.findText(/its text is full/);
    vi.spyOn(api, "dropEntries").mockRejectedValueOnce(new ApiError(0, "offline"));
    fireEvent.click(body().getByRole("button", { name: "Discard" }));
    fireEvent.click(body().getByRole("button", { name: "Discard 1 item for good?" }));
    await flushPending();
    expect(world.entries).toHaveLength(1);
    await a.findText(/its text is full/);
    // Not done, and no longer armed: asked and confirmed again, it drops them.
    fireEvent.click(body().getByRole("button", { name: "Discard" }));
    fireEvent.click(body().getByRole("button", { name: "Discard 1 item for good?" }));
    await eventually(() => expect(world.entries).toEqual([]));
  });

  it("merges the entries a clip is known to hold before its encryption is turned on, as written", async () => {
    clipWithWriteLink();
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await flushPending();
    const fail = holdNextAppend(new ApiError(0, "offline"));
    sendEntryByLink("sent in");
    await flushPending();
    await fail();
    await a.findText("Couldn't take in 1 item sent into this clip.");
    await a.encrypt("a passphrase");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    expect(a.text()).toBe("hello\n\nsent in");
    expect(world.entries).toEqual([]);
    expect(world.rekeys).toHaveLength(1);
    await eventually(() => expect(strip(a)).toBeNull());
  });
});
