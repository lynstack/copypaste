// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clipInTab } from "../model/session/clip-in-tab";
import {
  broadcast,
  pastTypingBroadcast,
  openTab,
  sentText,
  setupClipEditorTests,
  type Tab,
  eventually,
  expectConverged,
} from "../test/clip-editor-tabs";
import { channelOf } from "../test/fake-realtime";
import { serverContent } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { pastLongestSaveRetry } from "../test/waits";

setupClipEditorTests();

describe("ClipEditor creating the clip", () => {
  it("sends no text before the clip exists, when burn-after-read may still be turned on", async () => {
    world.clip = null;
    const a = openTab();
    openTab();
    await a.findText(/Live · 2 devices/);

    a.type("early words");
    await pastTypingBroadcast();
    expect(world.saves).toBe(0);
    expect(sentText("early words")).toBe(false);
  });

  it("moves every tab from the unused name's channel to the new clip's own once it is created", async () => {
    world.clip = null;
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(world.members.size).toBe(2));

    a.type("first words");
    await eventually(() => {
      const created = channelOf(world.clip);
      expect(world.clip).not.toBeNull();
      expect([...world.members].map((m) => m.channel)).toEqual([created, created]);
    });
    await b.findText(/Live · 2 devices/);
    await expectConverged("first words", a, b);
  });

  it("merges words typed while waiting on the unused name into the clip another device creates", async () => {
    world.clip = null;
    const a = openTab();
    const b = openTab();
    await eventually(() => expect(world.members.size).toBe(2));
    world.failSave = 403;
    b.type("b words");
    await eventually(() => expect(world.saveAttempts).toBe(1));
    world.failSave = null;

    a.type("a text");
    const merged = await eventually(() => {
      const content = serverContent() ?? "";
      expect(content).toMatch(/b words/);
      return content;
    });
    expect(merged).toContain("a text");
    await expectConverged(merged, a, b);
  });

  it("says burn-after-read isn't on when another device created the clip first", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.toggleBurn();
    // Created elsewhere; its message is still on its way.
    world.clip = clipFixture({ content: "theirs", isOwner: false });
    a.type("mine");

    await a.findText(/burn after read isn't on/i);
    expect(world.clip?.burnAfterRead).toBe(false);
    // Created without the CRDT (the home page): its text stands, and this tab's text is offered
    // to copy.
    expect(serverContent()).toBe("theirs");
    expect(await a.copyRescued()).toBe("mine");
  });

  it("says nothing when another device created the clip first with burn-after-read on too", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.toggleBurn();
    world.clip = clipFixture({ content: "theirs", burnAfterRead: true });
    a.type("mine");

    await a.findText(/another device created this clip first/i);
    expect(await a.copyRescued()).toBe("mine");
    expect(a.queryText(/burn after read isn't on/i)).toBeNull();
  });

  it("turns burn-after-read on with the clip this tab creates", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.toggleBurn();
    a.type("mine");

    await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
    expect(a.queryText(/burn after read isn't on/i)).toBeNull();
  });

  it("creates the clip with the burn-after-read an earlier page of the tab chose", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.toggleBurn();
    // The switch tells its change a microtask after the click.
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    a.close(); // a language switch
    const again = openTab(); // the same tab
    await again.findText(/not saved yet/i);
    expect((await again.burnSwitch()).checked).toBe(true);
    again.type("mine");

    const created = await eventually(() => defined(world.clip ?? undefined));
    expect(created.content).toBe("mine");
    expect(created.burnAfterRead).toBe(true);
  });

  it("shows burn-after-read chosen on the unused name on every page of the tab at once", async () => {
    world.clip = null;
    const a = openTab();
    const b = openTab();
    await a.findText(/not saved yet/i);
    await b.findText(/not saved yet/i);
    await a.toggleBurn();
    await eventually(async () => expect((await b.burnSwitch()).checked).toBe(true));
    await b.toggleBurn();
    await eventually(async () => expect((await a.burnSwitch()).checked).toBe(false));
    a.type("mine");

    const created = await eventually(() => defined(world.clip ?? undefined));
    expect(created.burnAfterRead).toBe(false);
  });

  describe("forgets the burn-after-read chosen on the unused name once the tab has a clip", () => {
    /** Has `page` close and the clip go, then a new page of the tab create one, without burn. */
    async function expectNextClipWithoutBurn(page: Tab) {
      page.close();
      world.clip = null; // deleted, the name unused again
      const again = openTab(); // the same tab
      await again.findText(/not saved yet/i);
      expect((await again.burnSwitch()).checked).toBe(false);
      again.type("second");
      const created = await eventually(() => defined(world.clip ?? undefined));
      expect(created.content).toBe("second");
      expect(created.burnAfterRead).toBe(false);
    }

    it("created with its text", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      a.type("first");
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await expectNextClipWithoutBurn(a);
    });

    it("created empty, for a file", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      expect(world.bodies.at(-1)).toMatchObject({ content: "", createOnly: true });
      await expectNextClipWithoutBurn(a);
    });

    it("created by another device while words were typed here", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      // No load after the one finding the clip: the clip's channel isn't joined.
      const joinClipChannel = holdAt("joinGate");
      world.clip = clipFixture({ content: "theirs", isOwner: false });
      a.type("mine");
      await a.findText(/burn after read isn't on/i);
      await joinClipChannel();
      await expectNextClipWithoutBurn(a);
    });
  });

  describe("burn-after-read chosen again while the tab's create is on its way", () => {
    it.each([
      { first: true, then: false },
      { first: false, then: true },
    ])("gives the clip made with $first the $then chosen since", async ({ first, then }) => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      if (first) await a.toggleBurn();
      const answer = holdMarked("slow", "words");
      a.type("words");
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(first));
      await a.toggleBurn();
      await answer();

      await eventually(() => expect(world.clip?.burnAfterRead).toBe(then));
      expect(serverContent()).toBe("words");
      expect((await a.burnSwitch()).checked).toBe(then);
      expect(a.queryText(/burn after read isn't on/i)).toBeNull();
    });

    it("gives the clip the setting chosen since, another page of the tab loading it first", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      const answer = holdMarked("slow", "words");
      a.type("words");
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await a.toggleBurn();
      const b = openTab(); // the same tab, loading the clip the create made
      await eventually(() => expect(b.text()).toBe("words"));
      await answer();

      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      await eventually(async () => expect((await b.burnSwitch()).checked).toBe(false));
      expect(b.queryText(/burn after read isn't on/i)).toBeNull();
    });

    it.each([
      { first: true, then: false },
      { first: false, then: true },
    ])(
      "gives the clip made with $first, its answer lost, the $then chosen before the retry",
      async ({ first, then }) => {
        world.announcementsLost = true; // no live sync: only the retry finds the clip
        world.clip = null;
        const a = openTab();
        await a.findText(/not saved yet/i);
        if (first) await a.toggleBurn();
        world.loseNextAnswer = true;
        a.type("words");
        await eventually(() => expect(world.clip?.burnAfterRead).toBe(first));
        await a.toggleBurn();

        await eventually(() => expect(world.clip?.burnAfterRead).toBe(then));
        expect(serverContent()).toBe("words");
        await eventually(async () => expect((await a.burnSwitch()).checked).toBe(then));
        expect(a.queryText(/burn after read isn't on/i)).toBeNull();
      },
    );

    it("gives the clip created empty, for a file, the setting chosen since", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      const answer = holdAt("burnAnswerGate");
      a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await a.toggleBurn();
      await answer();

      await eventually(() => expect(world.clip?.burnAfterRead).toBe(false));
      expect(world.bodies[0]).toMatchObject({ content: "", createOnly: true });
      await eventually(async () => expect((await a.burnSwitch()).checked).toBe(false));
    });

    it("changes no clip made again under the name before the create's answer", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/not saved yet/i);
      await a.toggleBurn();
      const answer = holdMarked("slow", "words");
      a.type("words");
      await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
      await a.toggleBurn();
      // Deleted and made again by another device, under a key: shown before the response.
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:theirs",
        createdAt: "2099-01-01T00:00:00.000Z",
        isOwner: false,
      });
      broadcast({ event: "changed", payload: {} });
      await a.findText(/enter the passphrase/i);
      await answer();

      await pastLongestSaveRetry();
      expect(world.bodies.filter((body) => body.burnAfterRead !== undefined)).toHaveLength(1);
      expect(world.clip.burnAfterRead).toBe(false);
    });
  });

  it("settles the choice by a clip another device made, found sealed", async () => {
    world.clip = null;
    const a = openTab();
    await a.findText(/not saved yet/i);
    await a.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    world.clip = clipFixture({ content: "theirs", burnAfterRead: true, isOwner: false });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(false));
    expect(a.queryText(/burn after read isn't on/i)).toBeNull();

    a.close();
    world.clip = null; // revealed elsewhere, the name unused again
    const again = openTab(); // the same tab
    await again.findText(/not saved yet/i);
    expect((await again.burnSwitch()).checked).toBe(false);
  });

  it("keeps the choice from a late answer about a clip deleted before it was made", async () => {
    const a = openTab();
    await a.findText(/hello/);
    const answer = holdMarked("slow", " zzz");
    a.type("hello zzz");
    await eventually(() => expect(serverContent()).toBe("hello zzz"));
    world.clip = null; // deleted elsewhere
    a.close();
    // Its first load alone tells the page the name is free: no channel, so no load again.
    const join = holdAt("joinGate");
    const b = openTab(); // the same tab, on the name now unused
    await b.findText(/not saved yet/i);
    await b.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    await answer();

    expect((await b.burnSwitch()).checked).toBe(true);
    expect(b.queryText(/burn after read isn't on/i)).toBeNull();
    await join();
    b.type("mine");
    const created = await eventually(() => defined(world.clip ?? undefined));
    expect(created.content).toBe("mine");
    expect(created.burnAfterRead).toBe(true);
  });

  it("keeps the choice from a late answer about a clip found and deleted while the name was free here", async () => {
    world.clip = null;
    const b = openTab();
    await b.findText(/not saved yet/i);
    world.clip = clipFixture({ content: "hello", isOwner: true });
    const a = openTab(); // the same tab, finding the clip another device made
    await eventually(() => expect(a.text()).toBe("hello"));
    const answer = holdMarked("slow", " zzz");
    a.type("hello zzz");
    await eventually(() => expect(serverContent()).toBe("hello zzz"));
    world.clip = null; // deleted elsewhere
    const gets = world.gets;
    broadcast({ event: "changed", payload: {} }); // b loads again, finding the name free
    await eventually(() => expect(world.gets).toBe(gets + 2));
    await b.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    await answer();

    expect(b.queryText(/burn after read isn't on/i)).toBeNull();
    expect(clipInTab("my-clip").burn.forNewClip).toBe(true);
  });

  it("takes no clip for the tab's own after saving only to an earlier one", async () => {
    const a = openTab();
    await a.findText(/hello/);
    a.type("hello there");
    await eventually(() => expect(serverContent()).toBe("hello there"));
    world.clip = null; // deleted elsewhere
    a.close();
    const b = openTab();
    await b.findText(/not saved yet/i);
    await b.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    // Made by another tab of this browser, which owns it as this one would.
    world.clip = clipFixture({ content: "theirs", createdAt: "2099-01-01T00:00:00.000Z" });
    broadcast({ event: "changed", payload: {} });

    await b.findText(/burn after read isn't on/i);
    await pastLongestSaveRetry();
    expect(world.clip.burnAfterRead).toBe(false);
  });

  it("settles the choice by a clip another page found after this one found the name free", async () => {
    world.clip = null;
    const b = openTab();
    await b.findText(/not saved yet/i);
    world.clip = clipFixture({ content: "theirs", isOwner: false }); // made elsewhere, unheard
    const a = openTab(); // the same tab, finding it
    await eventually(() => expect(a.text()).toBe("theirs"));
    await b.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    broadcast({ event: "changed", payload: {} });

    await b.findText(/burn after read isn't on/i);
    expect(clipInTab("my-clip").burn.forNewClip).toBe(false);
  });

  it("tells every page burn-after-read isn't on, another device creating the clip first", async () => {
    world.clip = null;
    const a = openTab();
    const b = openTab();
    await a.findText(/not saved yet/i);
    await b.findText(/not saved yet/i);
    await a.toggleBurn();
    await eventually(() => expect(clipInTab("my-clip").burn.forNewClip).toBe(true));
    world.clip = clipFixture({ content: "theirs", isOwner: false });
    broadcast({ event: "changed", payload: {} });

    await a.findText(/burn after read isn't on/i);
    await b.findText(/burn after read isn't on/i);
    expect(world.clip.burnAfterRead).toBe(false);
  });

  describe("words typed on an unused name another device creates meanwhile", () => {
    it("opens the clip, encrypted, and offers the words", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/Not saved yet/);
      world.clip = clipFixture({
        encrypted: true,
        keyId: "keyidkeyidkeyid0",
        content: "enc:theirs",
      });
      a.type("early words");
      await pastLongestSaveRetry();

      expect(serverContent()).toBe("enc:theirs");
      expect(a.queryText(/Not saved yet/)).toBeNull();
      await a.findText(/enter the passphrase/i);
      expect(await a.copyRescued()).toBe("early words");
    });

    it("opens the clip, sealed for burn-after-read, and offers the words", async () => {
      world.clip = null;
      const a = openTab();
      await a.findText(/Not saved yet/);
      world.clip = clipFixture({ burnAfterRead: true, isOwner: false, content: "theirs" });
      a.type("early words");
      await pastLongestSaveRetry();

      expect(serverContent()).toBe("theirs");
      expect(a.queryText(/Not saved yet/)).toBeNull();
      await a.findText(/this clip will self-destruct/i);
      expect(await a.copyRescued()).toBe("early words");
    });
  });

  // "my-clip" is shorter than SHORT_SLUG_WARNING_LENGTH.
  const SHORT_NAME = /Short names are easy to guess/;

  it.each([
    { who: "its creator, once the clip is created", isOwner: true, shown: true },
    { who: "anyone else", isOwner: false, shown: false },
  ])("shows the short name's warning to $who: $shown", async ({ isOwner, shown }) => {
    world.clip = null;
    const a = openTab();
    await a.findText(SHORT_NAME);

    a.type("first words");
    await eventually(() => expect(serverContent()).toBe("first words"));
    // The banner stays above the text while the creator types on, so the text doesn't jump.
    expect(a.queryText(SHORT_NAME) !== null).toBe(true);

    world.clip = clipFixture({ content: "first words", isOwner });
    const b = openTab();
    // The header's expiry button: the clip loaded.
    await b.findText(/^Expiry/);
    expect(b.queryText(SHORT_NAME) !== null).toBe(shown);
  });

  it.each([
    { how: "a secret link", encrypt: (tab: Tab) => tab.turnOnSecretLink() },
    { how: "a passphrase", encrypt: (tab: Tab) => tab.encrypt("correct horse battery") },
  ])("hides the short name's warning while encrypted by $how", async ({ encrypt }) => {
    world.clip = null;
    const a = openTab();
    await a.findText(SHORT_NAME);

    await encrypt(a);
    await eventually(() => expect(a.queryText(SHORT_NAME)).toBeNull());

    await a.turnEncryptionOff();
    await a.findText(SHORT_NAME);
  });

  it("opens encryption's panel from the short name's warning, with focus in it", async () => {
    world.clip = null;
    const a = openTab();
    const warning = await a.findText(SHORT_NAME);
    expect(warning.querySelector("code")?.textContent).toBe("#my-clip");
    fireEvent.click(screen.getByRole("button", { name: "Encrypt clip" }));
    await eventually(() => screen.getByRole("button", { name: /^Encryption/, expanded: true }));
    const panel = screen.getByRole("dialog", { name: "Encryption" });
    await eventually(() => expect(panel.contains(document.activeElement)).toBe(true));
    screen.getByRole("button", { name: "Turn on", description: /full link opens it/ });
  });
});
