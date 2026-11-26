// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { act, fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { ClipEditor } from "./clip-editor";
import {
  broadcast,
  editorField,
  editorText,
  eventually,
  openTab,
  openTwoTabs,
  setupUser,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { siteTells } from "../test/fake-api";
import { handOverKey } from "../test/fake-crypto";
import { savedElsewhere, serverContent } from "../test/fake-server-text";
import {
  ATTACHED_FILE,
  CLIP_PASSPHRASE,
  clipFixture,
  encryptedClip,
  world,
  storedClip,
} from "../test/fake-world";
import { holdAt, holdMarked } from "../test/held-requests";
import { flushPending, pastLongestSaveRetry, pastResend } from "../test/waits";

setupClipEditorTests();

describe("ClipEditor actions", () => {
  it("says files weren't attached when the clip they need couldn't be created", async () => {
    world.clip = null;
    world.failSave = 500;
    const a = openTab();
    await a.findText(/not saved yet/i);
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    await a.findText(/files weren't attached/i);
  });

  it("shows an encrypted upload's progress against the file's own size", async () => {
    handOverKey();
    world.clip = clipFixture({ encrypted: true, salt: "saltsaltsaltsalt", content: "enc:hello" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    const bar = await eventually(() => within(document.body).getByRole("progressbar"));
    await eventually(() => expect(bar.getAttribute("aria-valuenow")).toBe("100"));
  });

  it("reloads the clip when an upload is refused because encryption changed elsewhere", async () => {
    const { a } = await openTwoTabs();
    const loads = world.gets;
    world.failUpload = "fileEncryptionChanged";
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    await a.findText(
      MESSAGES.en.clip.files.uploadFailed(MESSAGES.en.api.refusals.fileEncryptionChanged),
    );
    await eventually(() => expect(world.gets).toBe(loads + 1));
    await flushPending();
    expect(world.gets).toBe(loads + 1);
    expect(world.clip?.files).toEqual([]);
  });

  it("loads nothing when storage never received an upload, which a load can't mend", async () => {
    const { a } = await openTwoTabs();
    const loads = world.gets;
    world.failUpload = "uploadMissing";
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    await a.findText(MESSAGES.en.clip.files.uploadFailed(MESSAGES.en.api.refusals.uploadMissing));
    await flushPending();
    expect(world.gets).toBe(loads);
  });

  it("says the site has no room when every file it holds takes it, loading nothing", async () => {
    const { a } = await openTwoTabs();
    const loads = world.gets;
    world.siteStorageFull = true;
    a.paste(new File(["hi"], "a.txt", { type: "text/plain" }));

    await a.findText(MESSAGES.en.clip.files.uploadFailed(MESSAGES.en.api.refusals.storageFull));
    await flushPending();
    expect(world.gets).toBe(loads);
    expect(world.uploadBodies).toEqual([]);
    expect(world.clip?.files).toEqual([]);
  });

  it("turns burn-after-read back off with the server's reason when it refuses", async () => {
    const { a } = await openTwoTabs();
    world.failSave = 403;
    a.toggleBurn();

    await a.findText(MESSAGES.en.api.failed(403));
    expect(a.burnSwitch().checked).toBe(false);
  });

  describe("on a clip made again under the name it missed", () => {
    const REPLACED = /deleted and created again/i;

    async function openThenReplaced() {
      const { a } = await openTwoTabs();
      world.clip = clipFixture({ content: "theirs", createdAt: "2026-02-01T00:00:00.000Z" });
      return a;
    }

    it("deletes nothing, says why and shows the clip the name holds", async () => {
      const a = await openThenReplaced();
      await a.deleteClip();

      await a.findText(REPLACED);
      expect(serverContent()).toBe("theirs");
      await eventually(() => expect(a.text()).toBe("theirs"));
    });

    it("adds no time to it", async () => {
      const a = await openThenReplaced();
      await a.addTime("+1h");

      await a.findText(REPLACED);
      expect(world.expiryRequests).toEqual([]);
    });

    it("leaves its burn-after-read off", async () => {
      const a = await openThenReplaced();
      a.toggleBurn();

      await a.findText(REPLACED);
      expect(world.clip?.burnAfterRead).toBe(false);
    });

    it("attaches no file to it, those waiting their turn included", async () => {
      siteTells({ ...TEST_SITE_LIMITS, maxFiles: 9 });
      const a = await openThenReplaced();
      const files = Array.from({ length: 9 }, (_, i) => new File(["hi"], `${i}.txt`));
      fireEvent.paste(a.field(), { clipboardData: { files, types: ["Files"] } });

      // Each upload refused says so in its own row.
      await eventually(() => expect(within(document.body).getAllByText(REPLACED).length).toBe(9));
      await pastResend(0);
      expect(world.uploadBodies).toEqual([]);
    });

    it("removes no file from it, and keeps showing a clip", async () => {
      world.clip = clipFixture({ files: [ATTACHED_FILE] });
      const { a } = await openTwoTabs();
      world.clip = clipFixture({
        content: "theirs",
        createdAt: "2026-02-01T00:00:00.000Z",
        files: [ATTACHED_FILE],
      });
      await a.removeFile();

      await a.findText(REPLACED);
      expect(world.clip?.files).toEqual([ATTACHED_FILE]);
      await eventually(() => expect(a.text()).toBe("theirs"));
    });

    it("leaves its burn-after-read off when a fetch showing it waited ahead of the change", async () => {
      const { a } = await openTwoTabs();
      const answer = holdMarked("slow", "slow");
      a.type("hello slow");
      await eventually(() => expect(world.savesInFlight).toBe(1));
      world.clip = clipFixture({ content: "theirs", createdAt: "2026-02-01T00:00:00.000Z" });
      const loads = world.gets;
      broadcast({ event: "changed", payload: {} });
      await eventually(() => expect(world.gets).toBeGreaterThan(loads));
      a.toggleBurn();
      await answer();

      await flushPending();
      expect(world.clip?.burnAfterRead).toBe(false);
    });
  });

  it("uploads no file in plain while encryption is being turned on, saying to wait", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const answer = holdAt("settingGate");
    const encrypting = a.encrypt("s3cret");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    fireEvent.paste(a.field(), {
      clipboardData: { files: [new File(["plain"], "a.txt")], types: ["Files"] },
    });

    await a.findText(/until encryption is on/i);
    await answer();
    await encrypting;
    expect(world.uploadBodies).toEqual([]);
  });

  describe("revealing a burn-after-read clip", () => {
    async function openSealed() {
      world.clip = clipFixture({ burnAfterRead: true, isOwner: false, content: "for one reader" });
      const view = render(<ClipEditor slug="my-clip" />);
      const reveal = await within(view.container).findByRole("button", { name: /reveal/i });
      return { view, reveal };
    }

    it("shows the text, deleting the clip", async () => {
      const { view, reveal } = await openSealed();
      fireEvent.click(reveal);

      await within(view.container).findByText(/for one reader/);
      expect(world.clip).toBeNull();
    });

    it("shows the text to the reader whose reveal was answered only once sent again", async () => {
      const { view, reveal } = await openSealed();
      world.loseNextAnswer = true;
      fireEvent.click(reveal);
      await eventually(() => expect(world.clip).toBeNull());
      await pastResend(0);

      await within(view.container).findByText(/for one reader/);
    });

    it("burns nothing of a clip made again under the name since it was sealed here", async () => {
      const { view, reveal } = await openSealed();
      world.clip = clipFixture({
        burnAfterRead: true,
        isOwner: false,
        content: "the next reader's",
        createdAt: "2026-02-01T00:00:00.000Z",
      });
      fireEvent.click(reveal);

      await within(view.container).findByText(/deleted and created again/i);
      expect(serverContent()).toBe("the next reader's");
      expect(within(view.container).queryByText(/the next reader's/)).toBeNull();
    });
  });

  describe("revealing an encrypted burn-after-read clip", () => {
    /** The clip sealed to this tab, encrypted under `salt`; its page and the passphrase field. */
    async function openSealedEncrypted(salt = "saltsaltsaltsalt") {
      world.clip = { ...encryptedClip(salt), burnAfterRead: true, isOwner: false };
      const view = render(<ClipEditor slug="my-clip" />);
      const page = within(view.container);
      const field = await page.findByLabelText("Passphrase");
      const shown = () => editorText(editorField(view.container));
      return { page, field, shown, user: setupUser() };
    }

    it("tries a wrong passphrase on its key check, revealing nothing", async () => {
      const { page, field, user } = await openSealedEncrypted();
      const opensBefore = world.opens;
      await user.type(field, "not it{Enter}");

      await page.findByText(MESSAGES.en.clip.encryption.wrong);
      expect(world.opens).toBe(opensBefore);
      expect(world.clip).not.toBeNull();
      expect(page.getByLabelText("Passphrase")).toBe(field);
    });

    it("says when the browser can't derive the key, revealing nothing", async () => {
      const { page, field, user } = await openSealedEncrypted();
      world.deriveFails = true;
      await user.type(field, `${CLIP_PASSPHRASE}{Enter}`);

      await page.findByText(MESSAGES.en.clip.locked.cantDerive);
      expect(world.opens).toBe(0);
      expect(world.clip).not.toBeNull();
      expect(page.queryByText(MESSAGES.en.clip.encryption.wrong)).toBeNull();
    });

    it("reveals it under the right one, showing its text without asking again", async () => {
      const { page, field, shown, user } = await openSealedEncrypted();
      await user.type(field, `${CLIP_PASSPHRASE}{Enter}`);

      await eventually(() => expect(shown()).toBe("hello"));
      expect(world.clip).toBeNull();
      expect(page.queryByLabelText("Passphrase")).toBeNull();
    });

    it("burns nothing under a key changed since, and asks again for the new one", async () => {
      const { page, field, shown, user } = await openSealedEncrypted("saltsaltsaltsalt");
      // Its creator changed its passphrase (to the same one, under a new salt).
      world.clip = { ...encryptedClip("salt2salt2salt22"), burnAfterRead: true, isOwner: false };
      const loadsBefore = world.gets;
      await user.type(field, `${CLIP_PASSPHRASE}{Enter}`);

      await page.findByText(MESSAGES.en.clip.sealed.keyChanged);
      expect(world.clip?.salt).toBe("salt2salt2salt22");
      await eventually(() => expect(world.gets).toBe(loadsBefore + 1));

      await user.type(await page.findByLabelText("Passphrase"), `${CLIP_PASSPHRASE}{Enter}`);
      await eventually(() => expect(shown()).toBe("hello"));
      expect(world.clip).toBeNull();
    });
  });

  it("uploads the files attached on the home page once the new clip opens, once", async () => {
    const { handOffFiles } = await import("#/entities/clip");
    handOffFiles("my-clip", [new File(["from home"], "a.txt")]);
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));

    await eventually(() => expect(world.uploadBodies).toHaveLength(1));
    expect(await world.uploadBodies[0]?.text()).toBe("from home");
    broadcast({ event: "changed", payload: {} });
    await flushPending();
    expect(world.uploadBodies).toHaveLength(1);
  });

  it("keeps the clip open when the file removed was already gone", async () => {
    world.clip = clipFixture({ files: [ATTACHED_FILE] });
    const { a } = await openTwoTabs();
    world.clip = { ...world.clip, files: [] }; // removed on another device, not heard of yet
    await a.removeFile();

    await a.findText(/file not found/i);
    expect(a.queryText(/expired or was deleted/i)).toBeNull();
    expect(a.text()).toBe("hello");
  });

  it("takes a file as removed when removing it, sent again after a lost answer, finds it gone", async () => {
    world.clip = clipFixture({ files: [ATTACHED_FILE] });
    const { a } = await openTwoTabs();
    world.loseNextAnswer = true;
    await a.removeFile();
    await pastResend(0);

    await eventually(() => expect(a.queryText(/notes\.txt/)).toBeNull());
    expect(a.queryText(/file not found/i)).toBeNull();
    expect(world.clip?.files).toEqual([]);
  });

  it("loads the clip once removing a file, sent again after a lost answer, finds it gone", async () => {
    world.clip = clipFixture({ files: [ATTACHED_FILE] });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Only a load tells this tab what changed: no announcement reaches it.
    world.announcementsLost = true;
    world.loseNextAnswer = true;
    await a.removeFile();
    // Another device's words land before the copy sent again.
    world.clip = savedElsewhere("hello, theirs");
    const gets = world.gets;
    await pastResend(0);

    await eventually(() => expect(a.text()).toBe("hello, theirs"));
    expect(world.gets).toBe(gets + 1);
    expect(a.queryText(/notes\.txt/)).toBeNull();
    expect(a.queryText(/file not found/i)).toBeNull();
  });

  it("saves the words typed while deleting the clip, once deleting fails", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("removeGate");
    world.failRemove = 409;
    const deleting = a.deleteClip();
    await flushPending();
    a.type("hello, typed meanwhile");
    await pastSaveDebounce();
    await answer();
    await deleting;

    await eventually(() => expect(serverContent()).toBe("hello, typed meanwhile"));
  });

  it("says on another page of the tab that deleting the clip failed", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("removeGate");
    world.failRemove = 409;
    const deleting = a.deleteClip();
    await flushPending();
    a.close(); // a language switch: the deletion goes on
    const again = openTab();
    await eventually(() => expect(again.text()).toBe("hello"));
    await answer();
    await deleting;
    await again.findText(MESSAGES.en.api.failed(409));
    expect(world.clip).not.toBeNull();
  });

  it("saves nothing more once the clip was deleted elsewhere while deleting it failed", async () => {
    const { a } = await openTwoTabs();
    const answer = holdAt("removeGate");
    world.failRemove = 409;
    const deleting = a.deleteClip();
    await flushPending();
    a.type("hello, typed meanwhile");
    act(() => {
      world.clip = null;
      for (const member of world.members) member.onMessage({ event: "deleted", payload: {} });
    });
    await a.findText(/deleted on another device/i);
    const attempts = world.saveAttempts;
    await answer();
    await deleting;

    await pastLongestSaveRetry();
    expect(world.saveAttempts).toBe(attempts);
  });

  it("says the clip was deleted here when deleting it is answered only once sent again", async () => {
    const { a } = await openTwoTabs();
    world.loseNextAnswer = true;
    const deleting = a.deleteClip();
    await pastResend(0);
    await deleting;

    await a.findText(/you deleted/i);
    expect(world.clip).toBeNull();
  });

  it("keeps saving what is typed when deleting the clip fails", async () => {
    const { a } = await openTwoTabs();
    world.failRemove = 409;
    await a.deleteClip();
    await a.findText(MESSAGES.en.api.failed(409));

    a.type("hello, kept");
    await eventually(() => expect(serverContent()).toBe("hello, kept"));
  });

  it("keeps the text readable when an action finds the clip gone", async () => {
    const { a } = await openTwoTabs();
    world.failSave = 404;
    a.toggleBurn();

    await a.findText(/this clip expired or was deleted/i);
    expect(a.text()).toBe("hello");
  });

  it("says why unlocking failed, without blaming the passphrase, when no key can be derived", async () => {
    world.clip = clipFixture({ encrypted: true, salt: "saltsaltsaltsalt", content: "enc:hello" });
    world.deriveFails = true;
    const { container } = render(<ClipEditor slug="my-clip" />);
    const user = setupUser();
    const input = await eventually(() => within(container).getByLabelText("Passphrase"));
    await user.type(input, "s3cret{Enter}");

    const page = within(document.body);
    await eventually(() => page.getByText(/can't decrypt clips/i));
    expect(page.queryByText(/wrong passphrase/i)).toBeNull();
    const unlock = page.getByRole<HTMLButtonElement>("button", { name: "Unlock" });
    await eventually(() => expect(unlock.disabled).toBe(false));
  });

  it("puts the caret in the passphrase field of a clip opened locked, read with why it's asked", async () => {
    world.clip = clipFixture({ encrypted: true, salt: "saltsaltsaltsalt", content: "enc:hello" });
    const { container } = render(<ClipEditor slug="my-clip" />);
    const input = await eventually(() => within(container).getByLabelText("Passphrase"));

    await eventually(() => expect(document.activeElement).toBe(input));
    const describedBy = (input.getAttribute("aria-describedby") ?? "").split(" ");
    const description = describedBy.map((id) => document.getElementById(id)?.textContent);
    expect(description[0]).toBe("This clip is encrypted");
    expect(description).toHaveLength(2);
  });

  it("keeps keys typed into a clip encrypted elsewhere out of the passphrase field", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.field().focus();
    // Another device, not a tab here: tabs in one document would share its focus.
    world.clip = clipFixture({
      encrypted: true,
      salt: "saltsaltsaltsalt",
      content: "enc:hello",
      version: 2,
    });
    broadcast({ event: "changed", payload: {} });

    const input = await eventually(() => within(document.body).getByLabelText("Passphrase"));
    expect(document.activeElement).not.toBe(input);
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("copies an ended clip into a new one under its own key's iteration count", async () => {
    handOverKey();
    world.clip = clipFixture({
      encrypted: true,
      salt: "saltsaltsaltsalt",
      kdfIterations: 600_000,
      content: "enc:hello",
    });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // expired
    a.type("hello, unsaved");
    await a.findText(/expired or was deleted/i);

    fireEvent.click(
      await eventually(() =>
        within(document.body).getByRole("button", { name: "Save as a new clip" }),
      ),
    );
    await eventually(() => expect(storedClip().content).toMatch(/^enc#\d+:hello, unsaved$/));
    expect(storedClip().kdfIterations).toBe(600_000);
    expect(world.bodies.at(-1)?.kdfIterations).toBe(600_000);
  });

  it("sends a copy into a new clip again unchanged while its answer is lost, making one", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.clip = null; // expired
    a.type("hello, unsaved");
    await a.findText(/expired or was deleted/i);

    world.loseNextAnswer = true;
    fireEvent.click(
      await eventually(() =>
        within(document.body).getByRole("button", { name: "Save as a new clip" }),
      ),
    );
    await eventually(() => expect(serverContent()).toBe("hello, unsaved"));
    await pastResend(0);
    const copies = () => world.bodies.flatMap((body, i) => (body.createOnly ? [i] : []));
    await eventually(() => expect(copies()).toHaveLength(2));
    const [first = -1, again = -1] = copies();
    expect(world.slugs[again]).toBe(world.slugs[first]);
    expect(world.bodies[again]).toEqual(world.bodies[first]);
    expect(world.saves).toBe(1);
  });
});

describe("ClipEditor refetching", () => {
  it("takes the settings of a clip created again under the name, though its versions start over", async () => {
    const a = openTab();
    await eventually(() => expect(world.members.size).toBe(1));
    a.type("hello again"); // saved as version 2
    await eventually(() => expect(world.clip?.version).toBe(2));

    // Deleted and created again by another device, while this tab missed the deletion.
    world.clip = clipFixture({ burnAfterRead: true, createdAt: "2026-02-01T00:00:00.000Z" });
    broadcast({ event: "changed", payload: {} });
    await eventually(() => expect(a.burnSwitch().checked).toBe(true));
  });

  it("ignores a load that answers after a newer save, keeping the newer settings", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    await eventually(() => expect(world.members.size).toBe(1));
    const answerOld = holdAt("getGate");
    broadcast({ event: "changed", payload: {} }); // a load starts, seeing version 1
    await eventually(() => expect(world.gets).toBeGreaterThan(2));

    a.toggleBurn(); // saved as version 2 while that load waits
    await eventually(() => expect(world.clip?.burnAfterRead).toBe(true));
    world.getGate = new Promise(() => {}); // the next load never answers
    await answerOld();
    await flushPending();

    expect(a.burnSwitch().checked).toBe(true);
  });
});
