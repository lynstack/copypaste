// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it, vi } from "vitest";
import { api } from "#/shared/api";
import { clipInTab } from "../model/session/clip-in-tab";
import {
  eventually,
  openTab,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { serverContent, sentToServerInPlain } from "../test/fake-server-text";
import { clipFixture, world } from "../test/fake-world";
import { holdAt, holdNextAppend } from "../test/held-requests";
import { hidePage } from "../test/page-visibility";
import { inStorage, setupDraftTests } from "../test/tab-drafts";
import { flushPending } from "../test/waits";

setupClipEditorTests();
setupDraftTests();

/** Opens a free name, encrypts it before anything is saved, then shows it as a new page would. */
async function newPageAfterEncrypting() {
  world.clip = null;
  const a = openTab();
  await a.findText(/not saved yet/i);
  await a.encrypt("correct horse");
  await flushPending();
  // A language switch mounts the page again.
  a.close();
  const b = openTab();
  await b.findText(/not saved yet/i);
  return b;
}

describe("ClipEditor opened or left after another editor of the tab encrypted the clip", () => {
  it("saves a new clip under the key the tab encrypted the name under", async () => {
    const b = await newPageAfterEncrypting();
    b.type("my secret words");
    await eventually(() => expect(serverContent()).toBe("enc:my secret words"));
    expect(world.clip?.encrypted).toBe(true);
    hidePage();
    expect(inStorage("secret")).toBe(false);
  });

  it("makes a clip made again under the name, unseen, in plain, though the one before took the key", async () => {
    const b = await newPageAfterEncrypting();
    b.type("my secret words");
    await eventually(() => expect(serverContent()).toBe("enc:my secret words"));
    // Deleted elsewhere while no page of the tab watched.
    b.close();
    world.clip = null;
    const c = openTab();
    await c.findText(/not saved yet/i);
    c.type("new words");
    // Unencrypted: fakeCrypto seals text as "enc:" followed by the text.
    await eventually(() => expect(serverContent()).toBe("new words"));
  });

  it("attaches a file to a new clip under the key the tab encrypted the name under", async () => {
    const b = await newPageAfterEncrypting();
    world.storageAnswers = true;
    const uploads = vi.spyOn(api, "uploadFile");
    b.paste(new File(["secret bytes"], "secret-name.txt", { type: "text/plain" }));
    await eventually(() => expect(uploads).toHaveBeenCalledOnce());
    expect(world.clip?.encrypted).toBe(true);
    const [, meta] = uploads.mock.calls[0] ?? [];
    expect(meta?.keyId).toBe(world.clip?.keyId);
    // Sealed, as fakeCrypto seals text under the key it names.
    expect(meta?.name).toMatch(/^enc#\d+:/);
  });

  it("saves a closed editor's words under the key once the tab's encryption refused its save", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));
    const release = holdNextAppend();
    b.type("hello, held words");
    await pastSaveDebounce();
    b.type("hello, held words and more");
    b.close();
    await a.encrypt("correct horse");
    await eventually(() => expect(world.clip?.encrypted).toBe(true));
    await eventually(() => expect(clipInTab("my-clip").turningEncryptionOn).toBe(false));
    await release();
    await eventually(() => expect(serverContent()).toBe("enc:hello, held words and more"));
    expect(a.hasRescueBanner()).toBe(false);
  });

  it("sends a waiting editor's words once the tab forgets the key it was waiting to take", async () => {
    const b = openTab();
    await eventually(() => expect(b.text()).toBe("hello"));
    // Deleted and made again under the name, unseen by this editor.
    world.clip = clipFixture({ createdAt: "2026-02-01T00:00:00.000Z" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    // Held loads keep the waiting editor's own state as it is: only the tab's news can wake it.
    const letLoadsThrough = holdAt("getGate");
    try {
      await a.encrypt("correct horse");
      await eventually(() => expect(world.clip?.encrypted).toBe(true));
      b.type("hello, my words");
      await pastSaveDebounce();
      const sentBefore = world.bodies.length;
      await a.turnEncryptionOff();
      await eventually(() => expect(world.clip?.encrypted).toBe(false));
      await eventually(() => expect(sentToServerInPlain(sentBefore, "my words")).toHaveLength(1));
    } finally {
      await letLoadsThrough();
    }
  });
});
