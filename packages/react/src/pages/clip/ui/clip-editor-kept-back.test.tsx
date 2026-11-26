// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError, RESEND_MAX_MS } from "#/shared/api";
import { MESSAGES } from "#/shared/i18n";
import { UPLOADS_AT_ONCE } from "../model/files/use-uploads";
import { clipInTab } from "../model/session/clip-in-tab";
import {
  broadcast,
  eventually,
  openTab,
  openTwoTabs,
  sentInPlain,
  setupClipEditorTests,
  pastSaveDebounce,
} from "../test/clip-editor-tabs";
import { siteTells } from "../test/fake-api";
import { serverContent, sentToServerInPlain } from "../test/fake-server-text";
import { PASSPHRASE_KEY, world, storedClip } from "../test/fake-world";
import { holdUploads } from "../test/held-requests";
import { flushPending, pastLongestSaveRetry, pastResend } from "../test/waits";

setupClipEditorTests();

/**
 * Seals the clip to this device, which encrypted it as its creator: burn-after-read on, and the
 * server no longer takes the device for its creator.
 */
function sealFromThisDevice() {
  if (!world.clip) throw new Error("No clip");
  world.clip = { ...world.clip, burnAfterRead: true, isOwner: false };
}

/**
 * Encrypts from `a`: the change lands, its answer is lost, and every copy sent again fails
 * until `answer`, which lets the server answer again and waits for the change to end.
 */
async function encryptUnanswered(a: ReturnType<typeof openTab>) {
  world.loseNextAnswer = true;
  const encrypting = a.encrypt("s3cret");
  await eventually(() => expect(world.clip?.encrypted).toBe(true));
  world.failSave = 503;
  return {
    answer: async () => {
      world.failSave = null;
      // Each copy sent again waits up to RESEND_MAX_MS: the next lands within it.
      await eventually(() => expect(clipInTab("my-clip").turningEncryptionOn).toBe(false), {
        withinMs: RESEND_MAX_MS,
      });
      await encrypting;
    },
  };
}

describe("ClipEditor words and files kept back from a clip encrypted meanwhile", () => {
  it("sends nothing in plain while encrypting goes unanswered, then the words under its key", async () => {
    const { a } = await openTwoTabs();
    const { answer } = await encryptUnanswered(a);
    const sentBefore = world.bodies.length;

    a.type("hello, my secret words");
    await pastLongestSaveRetry();
    expect(sentToServerInPlain(sentBefore, "secret")).toEqual([]);
    expect(sentInPlain("secret")).toBe(false);
    await a.findText(/trying again/i);

    await answer();
    await eventually(() => expect(serverContent()).toBe("enc:hello, my secret words"));
    expect(sentToServerInPlain(sentBefore, "secret")).toEqual([]);
  });

  it("sends nothing in plain while a copy of encrypting that timed out may still land", async () => {
    const { a } = await openTwoTabs();
    const save = api.save.bind(api);
    let land = () => {};
    const landing = new Promise<void>((resolve) => (land = resolve));
    // Given up on by the page, then taken by the server after the page sent it again.
    vi.spyOn(api, "save").mockImplementationOnce(async (...args) => {
      void landing.then(() => save(...args)).catch(() => {});
      throw new ApiError(408, "timedOut");
    });
    await a.encrypt("s3cret");
    const sentBefore = world.bodies.length;
    a.type("hello, my secret words");
    await pastSaveDebounce();
    expect(sentToServerInPlain(sentBefore, "secret")).toEqual([]);

    act(() => land());
    await pastResend(0);
    await eventually(() => expect(serverContent()).toBe("enc:hello, my secret words"));
    expect(sentToServerInPlain(sentBefore, "secret")).toEqual([]);
    expect(sentInPlain("secret")).toBe(false);
    // Taken once, though two copies reached the server.
    expect(world.bodies.filter((b) => b.encrypted === true)).toHaveLength(2);
    expect(world.clip?.version).toBe(3);
  });

  it("attaches no file while encrypting goes unanswered, then under its key once it is", async () => {
    const { a } = await openTwoTabs();
    world.storageAnswers = true;
    const { answer } = await encryptUnanswered(a);
    const uploads = vi.spyOn(api, "uploadFile");
    a.paste(new File(["x"], "notes.txt", { type: "text/plain" }));
    await a.findText(/until encryption is on/i);
    expect(uploads).not.toHaveBeenCalled();

    await answer();
    a.paste(new File(["y"], "later.txt", { type: "text/plain" }));
    await eventually(() => expect(uploads).toHaveBeenCalledOnce());
    expect(uploads.mock.calls[0]?.[1].salt).toBe(world.clip?.salt);
    expect(uploads.mock.calls[0]?.[1].name).toMatch(/^enc/);
  });

  it("says a file left waiting while another device encrypted the clip went nowhere", async () => {
    // Room for one more than upload at once, so the last starts after the clip changed.
    siteTells({ ...world.siteLimits, maxFiles: UPLOADS_AT_ONCE + 1 });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const { uploads, release } = holdUploads();
    const files = Array.from(
      { length: UPLOADS_AT_ONCE + 1 },
      (_, at) => new File([`${at}`], `file-${at}.txt`, { type: "text/plain" }),
    );
    fireEvent.paste(a.field(), { clipboardData: { files, types: ["Files"] } });
    await eventually(() => expect(uploads).toHaveBeenCalledTimes(UPLOADS_AT_ONCE));
    const before = storedClip();
    world.clip = {
      ...before,
      encrypted: true,
      ...PASSPHRASE_KEY,
      salt: "theirsalttheirsa",
      content: "enc:hello",
      version: before.version + 1,
    };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);

    await release();
    await a.unlock("s3cret");
    await eventually(() => expect(a.text()).toBe("hello"));
    const said = MESSAGES.en.clip.files.uploadFailed(MESSAGES.en.api.refusals.encryption);
    await a.findText(said);
    expect(a.queryAllText(new RegExp(`^${said}$`))).toHaveLength(1);
    expect(uploads).toHaveBeenCalledTimes(UPLOADS_AT_ONCE);
    expect(world.clip?.files).toEqual([]);
  });

  it("sends words in plain once encrypting is refused", async () => {
    const { a } = await openTwoTabs();
    world.failSave = 409;
    await a.encrypt("s3cret");
    await a.findText(MESSAGES.en.api.failed(409));
    expect(world.clip?.encrypted).toBe(false);
    world.failSave = null;

    a.type("hello, plain words");
    await eventually(() => expect(serverContent()).toBe("hello, plain words"));
  });

  it("opens unlocked in a page shown again once encrypting, unanswered meanwhile, is answered", async () => {
    const { a } = await openTwoTabs();
    const { answer } = await encryptUnanswered(a);
    // A language switch mounts the page again, while the old one's change still goes.
    a.close();
    world.liveSyncUnavailable = true;
    const b = openTab();
    await answer();
    await eventually(() => expect(b.text()).toBe("hello"));
    expect(b.queryText(/this clip is encrypted/i)).toBeNull();
  });

  it("saves a new clip in plain once the clip encrypting went unanswered for is gone", async () => {
    const { a } = await openTwoTabs();
    const { answer } = await encryptUnanswered(a);
    a.close();
    // Deleted elsewhere: sent again, the change is refused for good.
    world.clip = null;
    const b = openTab();
    await b.findText(/not saved yet/i);
    b.type("new words");
    await pastSaveDebounce();
    expect(sentInPlain("new words")).toBe(false);
    await answer();
    await eventually(() => expect(serverContent()).toBe("new words"));
  });

  it("sends nothing once the clip is sealed while encrypting goes unanswered, offering the words", async () => {
    const { a } = await openTwoTabs();
    const { answer } = await encryptUnanswered(a);
    const sentBefore = world.bodies.length;
    a.type("hello secretword");
    await pastSaveDebounce();
    sealFromThisDevice();
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip will self-destruct/i);
    await answer();
    const loadsBefore = world.gets;
    await pastLongestSaveRetry();
    await pastLongestSaveRetry();
    // The answer seals nothing new: the page, sealed already, loads no more.
    expect(world.gets).toBe(loadsBefore);
    expect(sentToServerInPlain(sentBefore, "secretword")).toEqual([]);
    expect(await a.copyRescued()).toBe("hello secretword");
  });

  it("sends nothing once a load shows the clip sealed, though its save failed before", async () => {
    world.clip = { ...storedClip(), isOwner: false };
    const { a } = await openTwoTabs();
    world.failSave = 503;
    const attempts = world.saveAttempts;
    a.type("hello secretword");
    await eventually(() => expect(world.saveAttempts).toBe(attempts + 1));
    const clip = world.clip;
    if (!clip) throw new Error("No clip");
    // Encrypted and made burn-after-read by its creator.
    world.clip = {
      ...clip,
      encrypted: true,
      ...PASSPHRASE_KEY,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      burnAfterRead: true,
      version: clip.version + 1,
    };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip will self-destruct/i);
    const sentBefore = world.bodies.length;
    world.failSave = null;
    await pastLongestSaveRetry();
    await pastLongestSaveRetry();
    expect(sentToServerInPlain(sentBefore, "secretword")).toEqual([]);
    expect(await a.copyRescued()).toBe("hello secretword");
  });

  it("saves a page's words on the unused name once the clip encrypting went unanswered for is gone", async () => {
    const made = world.clip;
    world.clip = null;
    const b = openTab();
    await b.findText(/not saved yet/i);
    world.failSave = 503;
    // Asked to wait: a retry at a jittered backoff could reach the clip made below while it is
    // there, and offer the words to copy instead of saving them on the unused name.
    world.failSaveRetryAfterMs = 60_000;
    b.type("words on b");
    await pastSaveDebounce();
    // Made elsewhere, then encrypted from another page of the tab with its answer lost.
    world.clip = made;
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.failSave = null;
    const { answer } = await encryptUnanswered(a);
    // Deleted elsewhere: sent again, the change is refused for good.
    world.clip = null;
    await answer();
    await eventually(() => expect(serverContent()).toBe("words on b"));
  });

  it("sends no words under the old key once a setting's answer shows the clip re-keyed elsewhere", async () => {
    const { a } = await openTwoTabs();
    await a.encrypt("s3cret");
    await eventually(() => expect(serverContent()).toBe("enc:hello"));
    // Its own change answered and shown, so the next action is A's, not its encrypting's.
    await eventually(() => expect(a.encryptionSettled()).toBe(true));
    const clip = world.clip;
    if (!clip) throw new Error("No clip");
    // Re-keyed elsewhere; the answer to a change of expiry is the first to name the new salt,
    // the server's announcement of it lost.
    world.clip = { ...clip, salt: "BBBBBBBBBBBBBBBBBBBBBB==", version: clip.version + 1 };
    world.announcementsLost = true;
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => world.expiryRequests.shift()?.answer("2026-01-01T02:00:00.000Z"));
    await flushPending();
    const sentBefore = world.sent.length;
    const bodiesBefore = world.bodies.length;
    a.type("hello secretword");
    await pastSaveDebounce();
    expect(world.sent.slice(sentBefore).filter((m) => m.event === "update")).toEqual([]);
    expect(world.bodies.slice(bodiesBefore).filter((b) => b.expectSalt === clip.salt)).toEqual([]);
  });

  it("names no file in plain once the clip shows encrypted elsewhere, though it was queued before", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    world.storageAnswers = true;
    const upload = api.uploadFile.bind(api);
    const names: string[] = [];
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let heldAnswered = 0;
    vi.spyOn(api, "uploadFile").mockImplementation(async (...args) => {
      names.push(args[1].name);
      if (names.length > 3) return upload(...args);
      await gate;
      try {
        return await upload(...args);
      } finally {
        heldAnswered++;
      }
    });
    const files = ["a.txt", "b.txt", "c.txt", "secret-name.txt"].map(
      (name) => new File([name], name, { type: "text/plain" }),
    );
    fireEvent.paste(a.field(), { clipboardData: { files, types: ["Files"] } });
    await eventually(() => expect(names).toHaveLength(3));

    const clip = world.clip;
    if (!clip) throw new Error("No clip");
    world.clip = {
      ...clip,
      encrypted: true,
      ...PASSPHRASE_KEY,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      content: "enc:hello",
      version: clip.version + 1,
    };
    broadcast({ event: "changed", payload: {} });
    await a.findText(/this clip is encrypted/i);
    await act(async () => release());
    // The queue's last file goes once a held one ends.
    await eventually(() => expect(heldAnswered).toBe(3));
    await flushPending();
    expect(names).not.toContain("secret-name.txt");
  });
});
