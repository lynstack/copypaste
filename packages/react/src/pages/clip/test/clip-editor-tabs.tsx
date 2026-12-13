import { EditorView } from "@codemirror/view";
import { defined } from "@copypaste/vitest-config";
import { act, cleanup, fireEvent, type Matcher, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, vi } from "vitest";
import * as Y from "yjs";
import type { ClipMessage } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { changeBetween } from "#/shared/lib";
import { fakeOpen, inAnotherTab, inEveryTab, isFakeSealed } from "./fake-crypto";
import { serverContent } from "./fake-server-text";
import { resetWorld, world } from "./fake-world";
import { restoreVisibility } from "./page-visibility";
import { advance } from "./timers";
import { clipInTab } from "../model/session/clip-in-tab";
import { SAVE_DEBOUNCE_MS } from "../model/text/autosave";
import { BROADCAST_INTERVAL_MS } from "../model/text/live-text";
import type { Rescued } from "../model/text/rescued";
import { ClipEditor } from "../ui/clip-editor";

/** Test helpers that open ClipEditor tabs against the fake world, on a fake clock. */

const LIMIT_MS = 10_000;
/** How far time moves while no timer is pending, letting promises settle. */
const IDLE_STEP_MS = 20;

export { advance };

/**
 * Lets the text just typed reach the channel, if it may: the latest typing is broadcast,
 * yet before the debounced save sends it (`clip-editor-tabs.test.ts` pins that order).
 */
export const pastTypingBroadcast = () => advance(BROADCAST_INTERVAL_MS);

/** Lets the debounced save of the text just typed go out, if it may. */
export const pastSaveDebounce = () => advance(SAVE_DEBOUNCE_MS);

/**
 * Lets fake time pass, one timer at a time, until `assertion` holds: debounces and retries
 * elapse at once, in the order they would in real time, and the assertion is checked after
 * each. Fails after `withinMs` of fake time (10 s unless given).
 */
export async function eventually<T>(
  assertion: () => T | Promise<T>,
  { withinMs = LIMIT_MS }: { withinMs?: number } = {},
): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return await assertion();
    } catch (err) {
      if (Date.now() - start >= withinMs) throw err;
    }
    await act(() =>
      vi.getTimerCount() > 0
        ? vi.advanceTimersToNextTimerAsync()
        : vi.advanceTimersByTimeAsync(IDLE_STEP_MS),
    );
  }
}

/**
 * Lets fake time pass until `promise` settles, for work that runs on timers (jsdom's
 * FileReader).
 */
export async function settle<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  void promise.finally(() => (settled = true)).catch(() => {});
  await eventually(() => expect(settled).toBe(true));
  return promise;
}

/** Has a closed editor fail to save `words`, retrying in a minute. */
export async function closeWhileSaveFails(tab: Tab, words: string) {
  const before = world.saveAttempts;
  world.failSave = 503;
  world.failSaveRetryAfterMs = 60_000;
  tab.type(words);
  tab.close();
  await eventually(() => expect(world.saveAttempts).toBe(before + 1));
  world.failSave = null;
}

export const setupUser = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

/** Every test starts with the default clip on a fake clock, and ends with no save running. */
export function setupClipEditorTests() {
  // Logic waits on the fake clock; real time goes to rendering, which a busy machine slows.
  vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });
  beforeEach(() => {
    vi.useFakeTimers();
    // Testing Library advances fake timers after each event only when it sees Jest's; without
    // this its wait for a 0 ms timeout never ends (testing-library/react-testing-library#1197).
    vi.stubGlobal("jest", { advanceTimersByTime: vi.advanceTimersByTime.bind(vi) });
    resetWorld();
    // A host that runs live sync, on the fake channels (`fake-realtime.ts`); one that names no
    // driver runs without, and joins none.
    setClientConfig({ basePath: "", realtimeDriver: "supabase" });
  });
  // A save still running here would commit to the next test's clip. Unmounting flushes edits
  // through steps that haven't reached the server yet, and retries them until they commit, so
  // let the server take them, run everything left, then check.
  afterEach(async () => {
    world.failSave = null;
    restoreVisibility();
    cleanup();
    await act(() => vi.runAllTimersAsync());
    await eventually(() => expect(world.savesInFlight).toBe(0));
    // Rescued text a closed editor left would otherwise reach the next test's editor.
    inEveryTab(() => clipInTab("my-clip").claimWords(() => {})());
  });
}

/** The clip editor's text field in `container`. */
export const editorField = (container: HTMLElement) =>
  within(container).getByRole("textbox", { name: "Clip content" });

function editorView(field: HTMLElement): EditorView {
  const view = EditorView.findFromDOM(field);
  if (!view) throw new Error("No editor at this element");
  return view;
}

export const editorText = (field: HTMLElement) => editorView(field).state.doc.toString();

/** Turns the editor's text into `value` by the one change between them, as typing does. */
export function typeInto(field: HTMLElement, value: string) {
  act(() => {
    const view = editorView(field);
    view.dispatch({
      changes: changeBetween(view.state.doc.toString(), value),
      userEvent: "input.type",
    });
  });
}

/** Selects `from` to `to` in the editor's text. */
export function selectIn(field: HTMLElement, from: number, to: number) {
  act(() => editorView(field).dispatch({ selection: { anchor: from, head: to } }));
}

/** The name of the banner for text kept under a passphrase the clip no longer uses. */
const LOCKED_DRAFT = /encrypted with an earlier passphrase/i;

/**
 * Opens the clip panel's row `title` ("Encryption", "Devices") on every page in `where`
 * (the whole document unless given) where it is closed, so its controls show.
 */
export function openPanelRows(title: string, where: HTMLElement = document.body) {
  const lines = within(where).queryAllByRole("button", {
    name: new RegExp(`^${title}`),
    expanded: false,
  });
  for (const line of lines) fireEvent.click(line);
}

/**
 * Opens the page of the clip `slug` names, `my-clip` unless given, in another tab or device, at a
 * link carrying `linkSecret` after the name (null: none).
 */
export function openTab(slug = "my-clip", linkSecret: string | null = null) {
  const inTab = world.tab;
  const { container, unmount, rerender } = render(
    <ClipEditor slug={slug} linkSecret={linkSecret} />,
  );
  const tab = within(container);
  const user = setupUser();
  const field = () => editorField(container);
  /** The line of the panel's row `title` ("Encryption", "Devices"), which opens it. */
  const rowLine = (title: string) =>
    tab.queryByRole("button", { name: new RegExp(`^${title}`), expanded: false }) ??
    tab.getByRole("button", { name: new RegExp(`^${title}`), expanded: true });
  /** The expiry's card, at the top of the clip's panel. */
  const expiryCard = () => tab.getByRole("region", { name: "Expiry" });
  /** Opens the lifetimes to pick in the expiry's card, unless they are open already. */
  const openLifetimes = async () => {
    const change = within(expiryCard()).queryByRole("button", { name: "Change", expanded: false });
    if (change) await user.click(change);
  };
  /** Opens the panel's row `title`, unless it is open already. */
  const openRow = async (title: string) => {
    const line = rowLine(title);
    if (line.getAttribute("aria-expanded") !== "true") await user.click(line);
  };
  return {
    openRow,
    text: () => editorText(field()),
    /** The editor's text field, e.g. to see whether it holds focus. */
    field,
    /** Leaves the editor, as an in-app link does. */
    close: () => unmount(),
    /** The page's link now carries `secret` after the name, as when its address bar is edited. */
    followLink: (secret: string | null) =>
      act(() => rerender(<ClipEditor slug={slug} linkSecret={secret} />)),
    type: (value: string) => typeInto(field(), value),
    /** Puts focus in the editor, so its caret goes to the other devices. */
    focus: () => act(() => field().focus()),
    /** Moves focus out of the editor. */
    blur: () => act(() => field().blur()),
    /** Selects `from` to `to` in the editor's text. */
    select: (from: number, to: number) => selectIn(field(), from, to),
    /** The other devices' carets shown: each one's name and where it sits in the text. */
    carets: () =>
      Array.from(container.querySelectorAll<HTMLElement>(".cm-peer-caret"), (caret) => ({
        label: caret.dataset.label,
        at: editorView(field()).posAtDOM(caret),
      })),
    /** The text the other devices have selected, as shown. */
    peerSelection: () =>
      Array.from(container.querySelectorAll(".cm-peer-selection"), (el) => el.textContent).join(""),
    /** Undoes this tab's last edit with the keyboard. */
    undo: () => fireEvent.keyDown(field(), { key: "z", ctrlKey: true }),
    /**
     * Hands `words` to the tab's record (`handOverWords`), as another editor of the tab hands over
     * its rescued text when it closes.
     */
    handWords: (words: Rescued) =>
      act(() => {
        const current = world.tab;
        world.tab = inTab;
        try {
          clipInTab("my-clip").handOverWords(words);
        } finally {
          world.tab = current;
        }
      }),
    hasRescueBanner: () => tab.queryByRole("button", { name: "Copy my changes" }) !== null,
    /** Copies the rescued text the rescue banner offers and returns it. */
    copyRescued: async () => {
      await user.click(tab.getByRole("button", { name: "Copy my changes" }));
      return settle(navigator.clipboard.readText());
    },
    burnSwitch: () => tab.getByRole<HTMLInputElement>("switch", { name: /burn after read/i }),
    toggleBurn: () => fireEvent.click(tab.getByRole("switch", { name: /burn after read/i })),
    findText: (text: Matcher) => eventually(() => tab.getByText(text)),
    queryText: (text: RegExp) => tab.queryByText(text),
    queryAllText: (text: RegExp) => tab.queryAllByText(text),
    /** Copy link and Share, in the link's card and in the bottom bar (CSS shows one set). */
    shareButtons: () => tab.queryAllByRole("button", { name: /^(Copy link|Share)$/ }),
    openDevices: () => openRow("Devices"),
    /** Sends `file` directly to the device named `device`, from its line in the Devices row. */
    sendFileTo: async (device: string, file: File) => {
      await openRow("Devices");
      const send = await eventually(() =>
        tab.getByRole("button", { name: `Send file to ${device}` }),
      );
      await user.click(send);
      const pick = send.closest("ul")?.parentElement?.querySelector<HTMLInputElement>("input");
      await user.upload(defined(pick ?? undefined), file);
    },
    /** Answers the direct transfer's card over the page with its button `name`. */
    answerTransfer: async (name: string) => {
      const card = await eventually(() => tab.getByRole("dialog"));
      await user.click(within(card).getByRole("button", { name }));
    },
    /** Whether the text's footer says the text isn't saved, and offers to save it again. */
    offersSaveRetry: () => tab.queryByRole("button", { name: "Not saved · Retry" }) !== null,
    retrySave: () => user.click(tab.getByRole("button", { name: "Not saved · Retry" })),
    /** Whether the header offers to join live sync again. */
    offersLiveSyncRetry: () => tab.queryByRole("button", { name: "Try again" }) !== null,
    retryLiveSync: () => user.click(tab.getByRole("button", { name: "Try again" })),
    /** The button that fetches the clip again where live sync brings no change, if offered. */
    checkButton: () => tab.queryByRole("button", { name: /^(Check for changes|Checking…)$/ }),
    /** Opens why the page doesn't follow the clip on its own, beside Check for changes. */
    openCheckInfo: () => user.click(tab.getByRole("button", { name: "Live sync off" })),
    /** What the text's footer says of the last load and the last check, beside its button. */
    checkWords: () => tab.queryByText(/^(Loaded at |Nothing new$|Couldn't check$)/)?.textContent,
    checkForChanges: () => user.click(tab.getByRole("button", { name: "Check for changes" })),
    /** Opens what the live sync badge says live sync being down means. */
    openLiveSyncBadge: () => user.click(tab.getByRole("button", { name: /^Live sync/ })),
    encrypt: async (passphrase: string) => {
      await openRow("Encryption");
      await user.type(tab.getByLabelText("Passphrase"), `${passphrase}{Enter}`);
    },
    /**
     * Whether this tab is done encrypting, as a person sees it: its passphrase form closed (and
     * with it, in the same render, its focus handed on), and the control to remove encryption
     * shown in its row.
     */
    encryptionSettled: () =>
      tab.queryByLabelText("Passphrase") === null &&
      tab.queryByRole("button", { name: "Remove encryption" }) !== null,
    /** Whether the banner for text kept under an old passphrase shows. */
    lockedDraftShown: () => tab.queryByRole("region", { name: LOCKED_DRAFT }) !== null,
    /** Opens the text an earlier load kept under an old passphrase with `passphrase`. */
    unlockDraft: async (passphrase: string) => {
      const banner = await eventually(() => tab.getByRole("region", { name: LOCKED_DRAFT }));
      await user.type(within(banner).getByLabelText("Earlier passphrase"), `${passphrase}{Enter}`);
    },
    /** Discards the text an earlier load kept under an old passphrase, confirming it. */
    discardDraft: async () => {
      await user.click(tab.getByRole("button", { name: "Discard" }));
      await user.click(tab.getByRole("button", { name: "Discard for good" }));
    },
    /** Unlocks the clip shown locked with `passphrase`. */
    unlock: async (passphrase: string) => {
      const input = await eventually(() => tab.getByLabelText("Passphrase"));
      await user.clear(input);
      await user.type(input, `${passphrase}{Enter}`);
    },
    /** Turns a secret link on from the clip's panel, agreeing to its confirm. */
    turnOnSecretLink: async () => {
      await openRow("Encryption");
      // Its card's Turn on, then its confirm's.
      await user.click(tab.getByRole("button", { name: "Turn on" }));
      await user.click(tab.getByRole("button", { name: "Turn on" }));
    },
    /** Turns encryption off from the end of the encryption row, agreeing to its confirm. */
    turnEncryptionOff: async () => {
      await openRow("Encryption");
      await user.click(tab.getByRole("button", { name: "Remove encryption" }));
      await user.click(tab.getByRole("button", { name: "Remove" }));
    },
    paste: (file: File) =>
      fireEvent.paste(field(), { clipboardData: { files: [file], types: ["Files"] } }),
    /** Adds time from the expiry's card in the clip's panel, e.g. `addTime("+1h")`. */
    addTime: async (label: string) => {
      const group = tab.getByRole("group", { name: "Add time" });
      return user.click(within(group).getByRole("button", { name: label }));
    },
    /** Whether the expiry's card offers time to add. */
    offersTimeToAdd: async () => tab.queryByRole("group", { name: "Add time" }) !== null,
    /** Picks a lifetime from now in the expiry's card, e.g. `pickLifetime("2 hours")`. */
    pickLifetime: async (label: string) => {
      await openLifetimes();
      const group = tab.getByRole("group", { name: /^(Or delete after|Start over, from now)$/ });
      return user.click(within(group).getByRole("button", { name: label }));
    },
    /** Keeps the clip while in use from the expiry's card, offered while it expires. */
    keepWhileUsed: async () => {
      await openLifetimes();
      return user.click(tab.getByRole("button", { name: "Keep while in use" }));
    },
    /** Whether the expiry's card says the clip is kept while in use. */
    showsKept: () => expiryCard().textContent.includes("Kept while in use"),
    /** The time the expiry's card says the clip is deleted at ("02:32 PM"). */
    expiryShown: async () =>
      /deleted at (.+)$/.exec(within(expiryCard()).getByText(/deleted at /).textContent)?.[1] ??
      null,
    /** Removes the one attached file from the clip's file list. */
    removeFile: async () => {
      await user.click(tab.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
      await user.click(tab.getByRole("button", { name: "Confirm" }));
    },
    deleteClip: async () => {
      await user.click(tab.getByRole("button", { name: /^Delete clip\s*For everyone/ }));
      await user.click(tab.getByRole("button", { name: "Delete clip" }));
    },
  };
}

export type Tab = ReturnType<typeof openTab>;

/** Opens the clip in two browser tabs, each holding keys of its own. */
export async function openTwoTabs() {
  const a = openTab();
  const b = inAnotherTab(openTab);
  await eventually(() => expect(world.members.size).toBe(2));
  await eventually(() => expect(a.text()).toBe("hello"));
  await eventually(() => expect(b.text()).toBe("hello"));
  return { a, b };
}

/** Waits until the server holds `content` and every tab shows it. */
export async function expectConverged(content: string, ...tabs: Tab[]) {
  await eventually(() => expect(serverContent()).toBe(content));
  await eventually(() => {
    for (const tab of tabs) expect(tab.text()).toBe(content);
  });
}

/** Whether any message sent on the channel carries `text`, as plaintext or encrypted. */
export function sentText(text: string) {
  return world.sent.some((m) => {
    if (m.event !== "update") return JSON.stringify(m).includes(text);
    // Opened as its bytes are sealed, whatever the message claims, so a false flag is no throw.
    const { update } = m.payload;
    return readableText(fakeOpen(update, isFakeSealed(update))).includes(text);
  });
}

/** Whether any change sent unencrypted on the channel carries `text`. */
export function sentInPlain(text: string) {
  // Read from the bytes, whatever the message says it is: a flag can claim a seal never made.
  return world.sent.some(
    (m) => m.event === "update" && readableText(fakeOpen(m.payload.update, false)).includes(text),
  );
}

/** The text an update inserts if its bytes are an unencrypted update; "" for sealed bytes. */
function readableText(bytes: Uint8Array) {
  try {
    return typedText(bytes);
  } catch {
    return "";
  }
}

/**
 * The strings a Yjs update inserts, joined in the order they come: a word typed as one change
 * shows whole, while an edit sends only what it changed.
 */
function typedText(update: Uint8Array) {
  return Y.decodeUpdateV2(update)
    .structs.map((s) =>
      s instanceof Y.Item && s.content instanceof Y.ContentString ? s.content.str : "",
    )
    .join("");
}

/** Delivers a message to every open tab at once. */
export function broadcast(...messages: ClipMessage[]) {
  act(() => {
    for (const m of [...world.members, ...world.eventListeners]) {
      for (const message of messages) m.onMessage(message);
    }
  });
}
