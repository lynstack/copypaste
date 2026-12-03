// @vitest-environment jsdom
import { MAX_ENTRY_BYTES } from "@copypaste/core/limits";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clipKeys, entryKeys, holderLinkPath, linkKeys } from "#/entities/clip";
import { ApiError, type ClipInbox, type SendEntryRequest } from "#/shared/api";
import type * as SharedApi from "#/shared/api";
import { linkAuthToken } from "#/shared/crypto";
import { SenderView } from "./sender-view";
import { forgetUnsentTexts } from "../model/sender/unsent-text";
import { FORMAT, storageKeyFor, type Stored } from "../model/text/unsaved-draft";
import { hidePage, restoreVisibility, showPage } from "../test/page-visibility";
import { inStorage } from "../test/tab-drafts";

const SECRET = "AbC_-9xyzXYZ0123456789";
const PLAIN: ClipInbox = { keyId: null, entryPublicKey: null, entryKeyMac: null };

/** What the site answers each ask for the inbox with, in order, the last one again after. */
let inboxes: (ClipInbox | Error)[] = [PLAIN];
let inboxesAsked = 0;
/** What it answers each entry sent with, in order; none left: sent. */
let sendAnswers: Error[] = [];
const sentEntries: { link: SharedApi.HolderLink; body: SendEntryRequest; key: string }[] = [];

vi.mock("#/shared/api", async (importOriginal) => {
  const actual = await importOriginal<typeof SharedApi>();
  return {
    ...actual,
    api: {
      ...actual.api,
      byLink: {
        ...actual.api.byLink,
        inbox: async () => {
          const next = inboxes[Math.min(inboxesAsked++, inboxes.length - 1)];
          if (next instanceof Error) throw next;
          return { inbox: defined(next) };
        },
        sendEntry: async (
          link: SharedApi.HolderLink,
          body: SendEntryRequest,
          { idempotencyKey }: { idempotencyKey: string },
        ) => {
          sentEntries.push({ link, body, key: idempotencyKey });
          const refusal = sendAnswers.shift();
          if (refusal) throw refusal;
          return { sent: true as const };
        },
      },
    },
  };
});

afterEach(() => {
  inboxes = [PLAIN];
  inboxesAsked = 0;
  sendAnswers = [];
  sentEntries.length = 0;
  restoreVisibility();
  forgetUnsentTexts();
  sessionStorage.clear();
});

/**
 * Loads the tab again, as a browser does one it discarded: its memory gone, and what it kept for
 * the unencrypted clip's link `secret` an earlier load's.
 */
function loadTabAgain(secret = SECRET) {
  forgetUnsentTexts();
  const key = storageKeyFor(holderLinkPath("write", { secret, encrypted: false }));
  const raw = sessionStorage.getItem(key);
  if (raw === null) return;
  const stored = JSON.parse(raw) as Stored;
  for (const kept of Object.values(stored.kept)) kept.page = "an-earlier-load";
  sessionStorage.setItem(key, JSON.stringify({ ...stored, v: FORMAT }));
}

const refusal = (status: number, code: SharedApi.RefusalCode) =>
  new ApiError(status, "refused", { code });
const field = () => screen.getByLabelText<HTMLTextAreaElement>("Text to send");
const sendButton = () => screen.getByRole("button", { name: "Send" });

/** Opens the write-only link's page and waits for its field. */
async function openSender(secret = SECRET, encrypted = false) {
  const view = render(<SenderView secret={secret} encrypted={encrypted} />);
  await waitFor(() => field());
  return view;
}

/** Types `text` into the field and sends it. */
function sendText(text: string) {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.click(sendButton());
}

/**
 * Waits for an entry sent: listed, then the field emptied, which the page does once the send
 * resolved, a render after the list shows it.
 */
async function sentAndCleared() {
  await screen.findByRole("region", { name: "Sent from this tab" });
  await waitFor(() => expect(field().value).toBe(""));
}

/** Whether the tab asks before it is left, as it does while it holds unsent text. */
function asksBeforeLeaving() {
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

describe("SenderView", () => {
  it("sends what is typed into an unencrypted clip as written, by the link alone, and lists it", async () => {
    await openSender();
    expect(document.title).toContain("Send to a clip");
    sendText("first thing");
    await sentAndCleared();
    expect(sentEntries).toEqual([
      {
        link: { kind: "write", token: await linkAuthToken(SECRET) },
        body: { keyId: null, entry: "first thing" },
        key: expect.any(String),
      },
    ]);
    expect(field().value).toBe("");
    expect(screen.getByRole("listitem").textContent).toBe("first thing");
    expect(screen.getByRole("status").textContent).toBe("");
    sendText("second thing");
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
    expect(sentEntries.map((sent) => sent.key)).toHaveLength(new Set(sentEntries).size);
  });

  it("seals what is typed to an encrypted clip's entry key, which only the clip's key opens", async () => {
    const clipKey = await clipKeys.newClipKey();
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const under = { clipKey, entryPublicKey: entryKey.publicKey };
    const { secret, link } = await linkKeys.newLink("write", under);
    const { keyId } = clipKey;
    inboxes = [{ keyId, entryPublicKey: entryKey.publicKey, entryKeyMac: link.entryKeyMac }];
    await openSender(secret, true);
    sendText("a secret");
    await screen.findByRole("region", { name: "Sent from this tab" });
    const { body } = defined(sentEntries[0]);
    expect(body.keyId).toBe(keyId);
    expect(body.entry).not.toContain("a secret");
    const sealed = { seq: 1, ...body };
    const open = entryKeys.openerOf(clipKey, { keyId, ...entryKey }, [secret]);
    expect(await open(sealed)).toBe("a secret");
    // Sealed with its link's secret: it opens as no other link's holder's, nor as a server's.
    const asAnother = entryKeys.openerOf(clipKey, { keyId, ...entryKey }, [SECRET]);
    expect(await asAnother(sealed)).toBeNull();
  });

  it("says as it opens that nothing can be sent to an entry key the link was never given for", async () => {
    const clipKey = await clipKeys.newClipKey();
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const swapped = await clipKeys.newEntryKey(clipKey);
    const under = { clipKey, entryPublicKey: entryKey.publicKey };
    const { secret, link } = await linkKeys.newLink("write", under);
    // The site hands out another public key than the one the link's code was made of.
    inboxes = [
      { keyId: clipKey.keyId, entryPublicKey: swapped.publicKey, entryKeyMac: link.entryKeyMac },
    ];
    render(<SenderView secret={secret} encrypted />);
    await screen.findByRole("heading", { name: "This link can't be used to send" });
    expect(document.title).toContain("Link can't be used");
    expect(screen.queryByLabelText("Text to send")).toBeNull();
    expect(sentEntries).toEqual([]);
  });

  // A site saying an encrypted clip is not would be sent the text as written; so would a link
  // copied without its last part be, of an encrypted clip.
  it.each([
    ["a link that says its clip is encrypted, of a clip said not to be", true, PLAIN],
    [
      "a link that says its clip isn't encrypted, of a clip said to be",
      false,
      { keyId: "key-1", entryPublicKey: "P", entryKeyMac: "M" },
    ],
  ])("says as it opens that nothing can be sent by %s", async (_name, encrypted, inbox) => {
    inboxes = [inbox];
    render(<SenderView secret={SECRET} encrypted={encrypted} />);
    await screen.findByRole("heading", { name: "This link can't be used to send" });
    expect(screen.queryByLabelText("Text to send")).toBeNull();
  });

  it("sends nothing to an entry key swapped in since the page opened, and keeps the text", async () => {
    const clipKey = await clipKeys.newClipKey();
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const swapped = await clipKeys.newEntryKey(clipKey);
    const under = { clipKey, entryPublicKey: entryKey.publicKey };
    const { secret, link } = await linkKeys.newLink("write", under);
    const inbox = { keyId: clipKey.keyId, entryKeyMac: link.entryKeyMac };
    inboxes = [
      { ...inbox, entryPublicKey: entryKey.publicKey },
      { ...inbox, entryPublicKey: swapped.publicKey },
    ];
    await openSender(secret, true);
    sendText("a secret");
    await screen.findByText(/this link couldn't check where your text would go/);
    expect(sentEntries).toEqual([]);
    expect(field().value).toBe("a secret");
    expect(screen.queryByRole("region", { name: "Sent from this tab" })).toBeNull();
  });

  // A site that says an encrypted clip is not, once the page is open.
  it("sends nothing as written by a link that says its clip is encrypted, and keeps the text", async () => {
    const clipKey = await clipKeys.newClipKey();
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const under = { clipKey, entryPublicKey: entryKey.publicKey };
    const { secret, link } = await linkKeys.newLink("write", under);
    const { keyId } = clipKey;
    inboxes = [{ keyId, entryPublicKey: entryKey.publicKey, entryKeyMac: link.entryKeyMac }, PLAIN];
    await openSender(secret, true);
    sendText("a secret");
    await screen.findByText(/this link couldn't check where your text would go/);
    expect(sentEntries).toEqual([]);
    expect(field().value).toBe("a secret");
  });

  it("says the clip can't take more, keeps the text, and sends it when asked again", async () => {
    await openSender();
    sendAnswers = [refusal(409, "entriesFull")];
    sendText("kept");
    await screen.findByText(
      "This clip can't take more for now. Try again once it has been opened.",
    );
    expect(field().value).toBe("kept");
    fireEvent.click(sendButton());
    await sentAndCleared();
    // A send asked again is another write: under a key of its own.
    expect(new Set(sentEntries.map((sent) => sent.key)).size).toBe(2);
  });

  it("says it couldn't send for any other refusal, keeping the text", async () => {
    await openSender();
    sendAnswers = [refusal(403, "deniedByLink")];
    sendText("kept");
    await screen.findByText("Couldn't send. Check your connection, then try again.");
    expect(field().value).toBe("kept");
  });

  it("asks how to seal again, once, when the clip was given another key as it sent", async () => {
    await openSender();
    sendAnswers = [refusal(409, "encryption")];
    sendText("sent after all");
    await screen.findByRole("region", { name: "Sent from this tab" });
    expect(sentEntries).toHaveLength(2);
    // Once to open the page, then once for each try.
    expect(inboxesAsked).toBe(3);
  });

  it("gives up a send refused for the clip's key twice running", async () => {
    await openSender();
    sendAnswers = [refusal(409, "encryption"), refusal(409, "encryption")];
    sendText("kept");
    await screen.findByText("Couldn't send. Check your connection, then try again.");
    expect(sentEntries).toHaveLength(2);
  });

  it("says a link that leads to no clip no longer works", async () => {
    inboxes = [refusal(404, "linkGone")];
    render(<SenderView secret={SECRET} encrypted={false} />);
    await screen.findByRole("heading", { name: "This link no longer works" });
    expect(screen.queryByLabelText("Text to send")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy your text" })).toBeNull();
  });

  it("offers the text to copy when its link stopped working as it was sent", async () => {
    await openSender();
    sendAnswers = [refusal(404, "linkGone")];
    sendText("not lost");
    await screen.findByRole("heading", { name: "This link no longer works" });
    screen.getByText(/Your text wasn't sent: copy it to keep it/);
    screen.getByRole("button", { name: "Copy your text" });
  });

  it("says it couldn't reach the clip, and opens once asked again", async () => {
    inboxes = [new ApiError(0, "offline"), PLAIN];
    render(<SenderView secret={SECRET} encrypted={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => field());
  });

  it("sends neither nothing nor more than one entry holds", async () => {
    await openSender();
    fireEvent.click(sendButton());
    sendText("   \n ");
    sendText("a".repeat(MAX_ENTRY_BYTES + 1));
    screen.getByText("Too long to send at once. Send it in smaller parts.");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    sendText("✓".repeat(MAX_ENTRY_BYTES / 3 + 1));
    sendText("a".repeat(MAX_ENTRY_BYTES));
    await screen.findByRole("region", { name: "Sent from this tab" });
    // The one entry that fits, and nothing asked of the site for the others.
    expect(sentEntries.map((sent) => sent.body.entry.length)).toEqual([MAX_ENTRY_BYTES]);
    expect(inboxesAsked).toBe(2);
  });

  it("asks before the tab is left while it holds text that wasn't sent", async () => {
    await openSender();
    expect(asksBeforeLeaving()).toBe(false);
    fireEvent.change(field(), { target: { value: "typed" } });
    expect(asksBeforeLeaving()).toBe(true);
    fireEvent.click(sendButton());
    await sentAndCleared();
    expect(asksBeforeLeaving()).toBe(false);
  });
});
describe("SenderView, the text typed and not sent", () => {
  it("is kept while the page is hidden, and shown again by a later load of the tab", async () => {
    const first = await openSender();
    fireEvent.change(field(), { target: { value: "typed, not sent" } });
    expect(inStorage("typed, not sent")).toBe(false);
    hidePage();
    expect(inStorage("typed, not sent")).toBe(true);
    first.unmount();
    showPage();
    loadTabAgain();
    await openSender();
    await waitFor(() => expect(field().value).toBe("typed, not sent"));
    expect(asksBeforeLeaving()).toBe(true);
  });

  it("is kept as the tab is left, whether or not it was hidden first", async () => {
    await openSender();
    fireEvent.change(field(), { target: { value: "typed, not sent" } });
    window.dispatchEvent(new Event("pagehide"));
    expect(inStorage("typed, not sent")).toBe(true);
  });

  it("is kept no longer once it is sent", async () => {
    await openSender();
    fireEvent.change(field(), { target: { value: "sent after all" } });
    hidePage();
    showPage();
    expect(inStorage("sent after all")).toBe(true);
    fireEvent.click(sendButton());
    await sentAndCleared();
    expect(inStorage("sent after all")).toBe(false);
    loadTabAgain();
    expect(field().value).toBe("");
  });

  it("never goes to storage for a link that says its clip is encrypted", async () => {
    const clipKey = await clipKeys.newClipKey();
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const under = { clipKey, entryPublicKey: entryKey.publicKey };
    const { secret, link } = await linkKeys.newLink("write", under);
    const { keyId } = clipKey;
    inboxes = [{ keyId, entryPublicKey: entryKey.publicKey, entryKeyMac: link.entryKeyMac }];
    await openSender(secret, true);
    fireEvent.change(field(), { target: { value: "a secret" } });
    hidePage();
    window.dispatchEvent(new Event("pagehide"));
    expect(inStorage("a secret")).toBe(false);
    expect(sessionStorage).toHaveLength(0);
  });

  // A language switch mounts a new page of the link while the tab stays.
  it("is the tab's: a page of the link mounted after shows it, and both change it", async () => {
    const first = await openSender();
    fireEvent.change(field(), { target: { value: "typed before the switch" } });
    first.unmount();
    await openSender();
    expect(field().value).toBe("typed before the switch");
    render(<SenderView secret={SECRET} encrypted={false} />);
    await waitFor(() => expect(screen.getAllByLabelText("Text to send")).toHaveLength(2));
    const [one, other] = screen.getAllByLabelText<HTMLTextAreaElement>("Text to send");
    fireEvent.change(defined(other), { target: { value: "changed on the other page" } });
    expect(defined(one).value).toBe("changed on the other page");
  });

  it("is offered to copy by a later load that finds nothing can be sent by the link", async () => {
    const first = await openSender();
    fireEvent.change(field(), { target: { value: "typed, not sent" } });
    hidePage();
    first.unmount();
    showPage();
    loadTabAgain();
    inboxes = [{ keyId: "key-1", entryPublicKey: "P", entryKeyMac: "M" }];
    render(<SenderView secret={SECRET} encrypted={false} />);
    await screen.findByRole("heading", { name: "This link can't be used to send" });
    await screen.findByRole("button", { name: "Copy your text" });
  });
});
