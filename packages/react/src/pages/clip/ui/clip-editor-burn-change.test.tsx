// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import "../test/mock-clip-modules";
import { within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import {
  advance,
  pastTypingBroadcast,
  openTab,
  openTwoTabs,
  sentText,
  setupClipEditorTests,
  eventually,
} from "../test/clip-editor-tabs";
import { channelOf, serverAnnounce } from "../test/fake-realtime";
import { clipFixture, world, storedClip } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending, pastLongestResend, pastResend } from "../test/waits";

setupClipEditorTests();

/** How many times `tab` shows that its burn-after-read change is being sent again. */
const retryingShown = (tab: { queryAllText: (text: RegExp) => HTMLElement[] }) =>
  tab.queryAllText(/trying again/i).filter((el) => el.getAttribute("role") !== "status").length;

/** The burn-after-read each change that reached the server asked for, in order. */
const burnsSent = () => world.bodies.flatMap((body) => body.burnAfterRead ?? []);

/** The setting's version each burn-after-read change was sent over, in order. */
const burnBases = () =>
  world.bodies.filter((body) => body.burnAfterRead !== undefined).map((b) => b.baseBurnVersion);

/** Another device sets burn-after-read to `value` on the server, unheard here. */
function burnSetElsewhere(value: boolean) {
  const clip = storedClip();
  world.clip = {
    ...clip,
    burnAfterRead: value,
    burnVersion: clip.burnVersion + 1,
    version: clip.version + 1,
  };
}

const SAID_ELSEWHERE = /changed on another device/i;

describe("ClipEditor changing burn-after-read", () => {
  describe("the channel", () => {
    it("joins the clip's channel again once burn-after-read is turned on", async () => {
      const { a, b } = await openTwoTabs();
      const before = channelOf(world.clip);
      await a.toggleBurn();
      await eventually(() => {
        expect(world.clip?.burnAfterRead).toBe(true);
        const burning = channelOf(world.clip);
        expect(burning).not.toBe(before);
        expect([...world.members].map((m) => m.channel)).toEqual([burning, burning]);
      });
      await b.findText(/Live · 2 devices/);
    });

    it("joins the burning clip's channel though the change lands after the switch is flipped", async () => {
      const { a } = await openTwoTabs();
      const land = holdAt("burnGate");
      await a.toggleBurn();
      await flushPending(); // a grant asked for now would still be the normal clip's
      await land();
      await eventually(() => {
        const burning = channelOf(world.clip);
        expect(world.clip?.burnAfterRead).toBe(true);
        expect([...world.members].map((m) => m.channel)).toEqual([burning, burning]);
      });
    });

    it("sends no text while burn-after-read it turned on is on its way", async () => {
      const { a } = await openTwoTabs();
      const land = holdAt("burnGate");
      await a.toggleBurn();
      a.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
      await land();
    });

    it("sends no text while a newer change is on its way over one turning it on that got no answer", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503; // on: a 503, not committed; it may still commit
      await a.toggleBurn();
      await flushPending();
      world.failSave = null;
      const land = holdAt("burnGate");
      await a.toggleBurn(); // off, waiting at the server
      await flushPending();
      a.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
      await land();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
    });

    it("sends text again once a load shows an unanswered change can no longer land", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503; // a 503, not committed
      await a.toggleBurn();
      await flushPending();
      world.failSave = 403; // retried, refused: the change ends without committing
      await pastResend(0);
      world.failSave = null;
      await eventually(async () => expect((await a.burnSwitch()).checked).toBe(false));
      // Another device turns it on and off: past the version the change was sent over.
      burnSetElsewhere(true);
      burnSetElsewhere(false);
      serverAnnounce({ event: "changed", payload: {} });
      await eventually(() => expect(world.gets).toBeGreaterThan(0));
      await flushPending();
      a.type("hello, open words");
      await pastTypingBroadcast();
      expect(sentText("open words")).toBe(true);
    });
  });

  describe("a lost answer", () => {
    it("sends the change again over the same setting's version, done once it shows landed", async () => {
      const { a } = await openTwoTabs();
      world.loseNextAnswer = true;
      const answerLoads = holdAt("getGate");
      await a.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending(); // the response is lost; the change committed
      a.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
      expect((await a.burnSwitch()).checked).toBe(true);
      await answerLoads();
      await pastResend(0);
      // Retried over the same version: refused, since it already committed (it commits only
      // once); the load shows it done.
      await eventually(() => expect(burnBases()).toEqual([0, 0]));
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(world.clip?.burnVersion).toBe(1);
      await eventually(() => {
        const burning = channelOf(world.clip);
        expect([...world.members].map((m) => m.channel)).toEqual([burning, burning]);
      });
      expect((await a.burnSwitch()).checked).toBe(true);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
      expect(sentText("secret words")).toBe(false);
    });

    it("doesn't undo another device's change made after its own landed, and says so", async () => {
      const { a } = await openTwoTabs();
      world.loseNextAnswer = true;
      await a.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending(); // the response is lost
      burnSetElsewhere(false);
      await pastResend(0);
      await a.findText(SAID_ELSEWHERE);
      expect(burnsSent()).toEqual([true, true]);
      expect(world.clip?.burnAfterRead).toBe(false);
      expect((await a.burnSwitch()).checked).toBe(false);
    });

    it("takes the user's last choice when a change of its own whose answer was lost landed first", async () => {
      const { a } = await openTwoTabs();
      world.announcementsLost = true;
      world.loseNextAnswer = true;
      await a.toggleBurn(); // on: commits, its response lost
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending();
      await a.toggleBurn(); // off, over the version before the lost change
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(world.clip?.burnAfterRead).toBe(false);
      expect((await a.burnSwitch()).checked).toBe(false);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("takes the last choice of another page of the tab over a change whose answer was lost", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      world.announcementsLost = true;
      world.loseNextAnswer = true;
      await a.toggleBurn(); // on: commits, its response lost
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending();
      await again.toggleBurn(); // off, from the other page
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(world.clip?.burnAfterRead).toBe(false);
      expect(again.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("has every page of the tab load the clip once a lost change is settled, though no announcement comes", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      world.announcementsLost = true;
      world.loseNextAnswer = true;
      await a.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending(); // the response is lost; the change committed
      await pastResend(0);
      // The change is over: what the tab shows comes from the clip each page holds.
      await eventually(() => expect(world.savesInFlight).toBe(0));
      await flushPending();
      expect((await again.burnSwitch()).checked).toBe(true);
      again.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
    });

    it("says, beside the switch and to screen readers, it is being sent again, until it gets through", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503;
      await a.toggleBurn();
      await flushPending();
      for (const attempt of [0, 1, 2]) await pastResend(attempt);
      expect(burnsSent()).toEqual([true, true, true, true]);
      expect(retryingShown(a)).toBe(1);
      // Read through the announcer, which a sheet over the page doesn't hide.
      expect(announcedLines("polite")).toEqual([MESSAGES.en.clip.status.retrying.burn]);
      world.failSave = null;
      await pastLongestResend();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await eventually(() => expect(a.queryAllText(/trying again/i)).toHaveLength(0));
    });

    it("shows another page's change on its way only over the clip it was chosen for", async () => {
      const old = openTab();
      await eventually(() => expect(old.text()).toBe("hello"));
      world.announcementsLost = true;
      world.clip = clipFixture({ content: "made again", createdAt: "2026-02-01T00:00:00.000Z" });
      const fresh = openTab(); // the same tab, showing the clip made again
      await eventually(() => expect(fresh.text()).toBe("made again"));
      const answer = holdAt("burnAnswerGate"); // it commits, its response held
      await fresh.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      expect((await fresh.burnSwitch()).checked).toBe(true);
      expect(old.text()).toBe("hello");
      expect((await old.burnSwitch()).checked).toBe(false);
      await answer();
      await eventually(() => expect(world.savesInFlight).toBe(0));
    });

    it("shows on another page of the tab that the change is being sent again", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503;
      await a.toggleBurn();
      await flushPending();
      a.close(); // a language switch: the change goes on
      const again = openTab();
      await eventually(() => expect(again.text()).toBe("hello"));
      expect((await again.burnSwitch()).checked).toBe(true);
      expect(retryingShown(again)).toBe(1);
      world.failSave = null;
      await pastLongestResend();
      await eventually(() => expect(retryingShown(again)).toBe(0));
      expect(world.clip?.burnAfterRead).toBe(true);
    });

    it("stops sending a change that got no answer once a newer one replaced it", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503;
      await a.toggleBurn();
      await flushPending();
      world.failSave = null;
      await a.toggleBurn();
      await eventually(() => expect(burnsSent().at(-1)).toBe(false));
      await eventually(() => expect(world.savesInFlight).toBe(0));
      const sent = burnsSent().length;
      await pastLongestResend();
      expect(burnsSent()).toHaveLength(sent);
      expect(burnsSent().at(-1)).toBe(false);
    });
  });

  describe("many changes", () => {
    it("sends nothing of a change another page replaced while it waited its turn", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      const release = holdMarked("slow", "held words");
      a.type("held words");
      await eventually(() => expect(world.savesInFlight).toBe(1)); // its response held
      await a.toggleBurn(); // on, waiting behind the save
      await flushPending();
      world.loseNextAnswer = true;
      await again.toggleBurn(); // off, from the other page: it commits, its response lost
      await flushPending();
      await release();
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(burnsSent()).not.toContain(true);
      expect(world.clip?.burnAfterRead).toBe(false);
      expect(again.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("keeps text off the channel while a change turning it on, landed, waits for its answer", async () => {
      const { a } = await openTwoTabs();
      world.announcementsLost = true; // only the tab itself tells its pages
      const answer = holdAt("burnAnswerGate");
      await a.toggleBurn(); // on: it commits, its response in flight
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await a.toggleBurn(); // off again at once, waiting behind it
      await flushPending();
      a.type("hello, secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
      await answer();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
    });

    it("sends another page's change once the tab's waiting for its answer is answered", async () => {
      const { a } = await openTwoTabs();
      world.announcementsLost = true; // only the tab itself tells its pages
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      const answer = holdAt("burnAnswerGate");
      await a.toggleBurn(); // on: it commits, its response in flight
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      world.burnAnswerGate = null;
      await again.toggleBurn(); // off, from the other page: sent once the one before gets its response
      await flushPending();
      expect(burnsSent()).toEqual([true]);
      expect(world.clip?.burnAfterRead).toBe(true);
      await answer();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(world.clip?.burnAfterRead).toBe(false);
      expect(again.queryText(SAID_ELSEWHERE)).toBeNull();
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("sends text again once burn-after-read is off, the change that named lost ones answered", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 503; // each gets a 503; neither commits
      await a.toggleBurn(); // on
      await flushPending();
      await a.toggleBurn(); // off
      await flushPending();
      world.failSave = null;
      await a.toggleBurn(); // on, naming both: gets its response
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending();
      await a.toggleBurn(); // off: gets its response
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      await eventually(() => expect(world.savesInFlight).toBe(0));
      await flushPending();
      a.type("hello, open words");
      await pastTypingBroadcast();
      expect(sentText("open words")).toBe(true);
    });

    it("goes over what another page of the tab was answered, which its own clip doesn't show yet", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      world.announcementsLost = true;
      // The other page's queue is held: its text save committed, its response (of the setting
      // before the change below) in flight.
      const answerSave = holdMarked("slow", "held words");
      again.type("held words");
      await eventually(() => expect(world.savesInFlight).toBe(1));
      const answer = holdAt("burnAnswerGate");
      await a.toggleBurn(); // on: it commits, its response in flight
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      world.burnAnswerGate = null;
      await again.toggleBurn(); // off, waiting its page's turn
      await flushPending();
      await answer();
      await flushPending();
      again.type("held words, secret");
      await pastTypingBroadcast();
      // The tab was told the clip burns: no text goes, though that page's clip doesn't show it.
      expect(sentText("secret")).toBe(false);
      await answerSave();
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(world.clip?.burnAfterRead).toBe(false);
      expect(again.queryText(SAID_ELSEWHERE)).toBeNull();
    });
  });

  describe("a change refused because the setting changed since", () => {
    it("lands though another device's save moved the clip, which only text did", async () => {
      const { a } = await openTwoTabs();
      world.clip = {
        ...storedClip(),
        content: "hello there",
        version: storedClip().version + 1,
      };
      await a.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      expect(burnsSent()).toEqual([true]);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("is done, saying nothing, when another device set the same value", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      await a.toggleBurn();
      await flushPending();
      await eventually(async () => expect((await a.burnSwitch()).checked).toBe(true));
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect(burnsSent()).toEqual([true]);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("says another device changed it, showing the clip as it is", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      burnSetElsewhere(false);
      await a.toggleBurn();
      await a.findText(SAID_ELSEWHERE);
      expect(burnsSent()).toEqual([true]);
      expect(world.clip?.burnAfterRead).toBe(false);
      expect((await a.burnSwitch()).checked).toBe(false);
    });

    it("loads again, sending nothing, while its load can't reach the server", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      world.failGet = 503;
      await a.toggleBurn();
      await eventually(() => expect(retryingShown(a)).toBe(1));
      await pastLongestResend();
      expect(burnsSent()).toEqual([true]);
      expect(retryingShown(a)).toBe(1);
      world.failGet = null;
      await pastLongestResend();
      await eventually(() => expect(retryingShown(a)).toBe(0));
      expect((await a.burnSwitch()).checked).toBe(true);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("waits as long as the server names before loading again", async () => {
      const RETRY_AFTER_MS = 30_000;
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      world.failGet = 429;
      world.failGetRetryAfterMs = RETRY_AFTER_MS;
      await a.toggleBurn();
      await flushPending();
      const gets = world.gets;
      world.failGet = null;
      await advance(RETRY_AFTER_MS - 1);
      expect(world.gets).toBe(gets);
      await advance(1);
      // The load, which is the catch-up of the burning clip's channel the refusal had it join too.
      expect(world.gets).toBe(gets + 1);
      expect(world.connects).toBe(3);
      await eventually(() => expect(retryingShown(a)).toBe(0));
    });

    it("ends with the load's error when the load is refused", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      world.failGet = 403;
      await a.toggleBurn();
      await a.findText(MESSAGES.en.api.failed(403));
      await pastLongestResend();
      expect(burnsSent()).toEqual([true]);
      expect(retryingShown(a)).toBe(0);
    });

    it("stops once the clip is gone", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      world.failGet = 404; // the load the refusal asks for finds no clip
      await a.toggleBurn();
      await a.findText(/deleted/i);
      await pastLongestResend();
      expect(burnsSent()).toEqual([true]);
    });

    it("leaves the outcome to a newer change made while it loaded", async () => {
      const { a } = await openTwoTabs();
      burnSetElsewhere(true);
      burnSetElsewhere(false);
      world.failGet = 503;
      await a.toggleBurn(); // on: refused, its load can't get through
      await flushPending();
      await a.toggleBurn(); // off: refused too, the server holding what it asks for
      await flushPending();
      world.failGet = null;
      await pastLongestResend();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      expect((await a.burnSwitch()).checked).toBe(false);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
      expect(retryingShown(a)).toBe(0);
    });

    it("tells every page of the tab how it ended", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      burnSetElsewhere(true);
      burnSetElsewhere(false);
      await a.toggleBurn();
      await again.findText(SAID_ELSEWHERE);
    });
  });

  describe("other refusals and answers", () => {
    it("shows the server's setting again after it refuses a change", async () => {
      const { a } = await openTwoTabs();
      world.failSave = 403;
      const gets = world.gets;
      await a.toggleBurn();
      await flushPending();
      // Fetched again: another device may have changed it.
      await eventually(() => expect(world.gets).toBeGreaterThan(gets));
      expect((await await a.burnSwitch()).checked).toBe(false);
      await pastLongestResend();
      expect(burnsSent()).toEqual([true]);
    });

    it("gives every page of the tab the answer, though no announcement comes", async () => {
      const { a } = await openTwoTabs();
      world.announcementsLost = true;
      const land = holdAt("burnGate");
      await a.toggleBurn();
      await flushPending();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      await land();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await flushPending();
      expect((await again.burnSwitch()).checked).toBe(true);
      again.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
    });

    it("keeps the newest of two pages' changes, whichever reaches the server first", async () => {
      const { a } = await openTwoTabs();
      const landFirst = holdAt("burnGate");
      await a.toggleBurn();
      await flushPending(); // on, waiting at the server
      const again = openTab(); // the same tab, as after a language switch
      await eventually(async () => expect((await again.burnSwitch()).checked).toBe(true));
      world.burnGate = null; // the next change commits as it arrives
      await again.toggleBurn();
      await flushPending();
      await landFirst();
      await eventually(() => expect(world.savesInFlight).toBe(0));
      // The older change, over the setting's version the newer one moved on, can't commit after it.
      expect(world.clip?.burnAfterRead).toBe(false);
      expect((await again.burnSwitch()).checked).toBe(false);
      expect(again.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("shows the newest of two quick changes until it lands, and takes both", async () => {
      const { a } = await openTwoTabs();
      const landFirst = holdAt("burnGate");
      await a.toggleBurn();
      await flushPending(); // the first change waits at the server
      expect((await a.burnSwitch()).checked).toBe(true);
      await a.toggleBurn();
      await flushPending();
      expect((await a.burnSwitch()).checked).toBe(false);
      // Read by the second change, which is sent once the first has committed.
      const landSecond = holdAt("burnGate");
      await landFirst();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      expect((await a.burnSwitch()).checked).toBe(false);
      await landSecond();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      expect((await a.burnSwitch()).checked).toBe(false);
      // The second went over the version the first moved it to: its own, not another device's.
      expect(burnBases()).toEqual([0, 1]);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("goes over the setting's version the page heard when it goes, not when it was chosen", async () => {
      const { a } = await openTwoTabs();
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      const answer = holdAt("burnAnswerGate");
      await again.toggleBurn(); // on: it commits, its response in flight
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      world.burnAnswerGate = null;
      await eventually(async () => expect((await a.burnSwitch()).checked).toBe(true));
      await a.toggleBurn(); // off: chosen over the version a shows now, it waits its turn
      burnSetElsewhere(true); // heard by a before it goes
      const gets = world.gets;
      serverAnnounce({ event: "changed", payload: {} }, storedClip());
      await flushPending();
      // a and the other device load it; the page sending the first change is busy with it.
      expect(world.gets - gets).toBe(2);
      await answer();

      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      expect(burnBases()).toEqual([0, 2]);
      expect(a.queryText(SAID_ELSEWHERE)).toBeNull();
    });

    it("follows another device's change once its own landed", async () => {
      const { a } = await openTwoTabs();
      await a.toggleBurn();
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      burnSetElsewhere(false);
      serverAnnounce({ event: "changed", payload: {} }, { ...storedClip(), burnAfterRead: true });
      await eventually(async () => expect((await a.burnSwitch()).checked).toBe(false));
    });

    it("sends no text from another page of the tab while one turns burn-after-read on", async () => {
      const { a } = await openTwoTabs();
      const land = holdAt("burnGate");
      await a.toggleBurn();
      await flushPending(); // the change waits at the server
      const again = openTab(); // the same tab, as after a language switch
      await eventually(() => expect(again.text()).toBe("hello"));
      expect((await again.burnSwitch()).checked).toBe(true);
      again.type("secret words");
      await pastTypingBroadcast();
      expect(sentText("secret words")).toBe(false);
      await land();
    });
  });

  it("says burn after read is off, then on, on its button, reading what it does with the switch", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const { hint } = MESSAGES.en.clipCommon.burn;
    const button = (state: string) =>
      within(document.body).queryByRole("button", { name: `Burn after read: ${state}` });
    expect(button(MESSAGES.en.clip.encryption.off)).not.toBeNull();
    const burnSwitch = await a.burnSwitch();
    expect(
      within(document.body).getByRole("switch", { name: /burn after read/i, description: hint }),
    ).toBe(burnSwitch);
    await a.toggleBurn();
    await eventually(() => expect(button(MESSAGES.en.clip.panel.on)).not.toBeNull());
    expect((await a.burnSwitch()).checked).toBe(true);
  });
});
