// @vitest-environment jsdom
import { defined, doc } from "@copypaste/vitest-config";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Autosave,
  RETRY_AFTER_MAX_MS,
  RETRY_BACKOFF,
  SAVE_DEBOUNCE_MS,
  type AutosaveOptions,
  type SaveFailure,
} from "./autosave";
import { leavingAsks } from "../../test/leaving";
import { advance, flushPending, pastLongestSaveRetry } from "../../test/timers";

beforeEach(() => {
  vi.useFakeTimers();
  // Backoff waits at the top of each range, so the exact delays can be checked.
  vi.spyOn(Math, "random").mockReturnValue(1);
});
// Each autosave leaves the page and the leave guard alone once closed and settled; a test's
// leftovers would otherwise answer the next test's page events.
afterEach(() => {
  for (const autosave of opened.splice(0)) {
    autosave.stop();
    autosave.close();
  }
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented, "an autosave still guards the page").toBe(false);
});

const opened: Autosave[] = [];

/** A wait a refused save is asked for (`retryAfterMs`). */
const ASKED_MS = 10_000;

type Save = (opts: { keepalive: boolean; editorClosed: boolean }) => Promise<void>;

/**
 * Opens an autosave as the editor does; `reopened` closes and opens it again first, as Strict
 * Mode and Next.js do when they hide and show a page.
 */
function open(options: AutosaveOptions, { reopened = false } = {}) {
  const autosave = new Autosave(options);
  opened.push(autosave);
  autosave.open();
  if (reopened) {
    autosave.close();
    autosave.open();
  }
  return autosave;
}

function setup(save: Save = vi.fn<Save>(async () => {}), failure: SaveFailure = "retry") {
  const onError = vi.fn(() => failure);
  const autosave = open({ save, onError });
  return { save, onError, autosave };
}

/** Lets pending promise callbacks run. */
const settle = () => act(async () => {});

describe("Autosave", () => {
  it("debounces edits into one save", async () => {
    const { save, autosave } = setup();
    act(() => {
      autosave.markDirty();
      autosave.markDirty();
    });
    expect(autosave.state).toBe("pending");
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledOnce();
    expect(autosave.state).toBe("saved");
  });

  it("reports each finished save attempt once nothing is in flight", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const unsavedWhenSettled: boolean[] = [];
    const autosave = open({
      save,
      onError: () => "retry",
      onSettled: () => unsavedWhenSettled.push(autosave.hasPendingSaves()),
    });

    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    expect(unsavedWhenSettled).toEqual([true]); // the failed edits wait for a retry
    await advance(RETRY_BACKOFF.baseMs);
    expect(save).toHaveBeenCalledTimes(2);
    expect(unsavedWhenSettled).toEqual([true, false]);
  });

  it.each([
    ["the first save", "first"],
    ["a closed editor's last save", "closed"],
  ] as const)("still owes a save as it reports %s running", async (_, when) => {
    const pendingWhenTold: [string, boolean][] = [];
    const autosave = open({
      save: async () => {},
      onError: () => "retry",
      onState: (state) => pendingWhenTold.push([state, autosave.hasPendingSaves()]),
    });
    act(() => autosave.markDirty());
    if (when === "closed") act(() => autosave.close());
    else await advance(SAVE_DEBOUNCE_MS);
    await settle();
    expect(pendingWhenTold.filter(([state]) => state === "saving")).toEqual([["saving", true]]);
  });

  it("saves again after a save that overlapped with new edits", async () => {
    let finish!: () => void;
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledOnce();

    act(() => autosave.markDirty()); // typed while saving
    const second = autosave.flush();
    finish();
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    finish();
    await act(() => second);
    expect(autosave.state).toBe("saved");
  });

  it("holds edits it was told to hold, without retrying, until the next edit or closing", async () => {
    const save = vi.fn<Save>(async () => {
      throw new Error("too large");
    });
    // Like the editor: held while open, given up once closed.
    const autosave: Autosave = open({
      save,
      onError: () => (autosave.isClosed() ? "stop" : "hold"),
    });
    autosave.markDirty();
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave.state).toBe("idle");
    expect(autosave.hasPendingSaves()).toBe(true);

    await pastLongestSaveRetry();
    expect(save).toHaveBeenCalledTimes(1);

    autosave.markDirty();
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(2);

    autosave.close();
    await settle();
    expect(save).toHaveBeenCalledTimes(3);
    expect(save.mock.calls[2]?.[0]).toEqual({ keepalive: true, editorClosed: true });
    expect(autosave.hasPendingSaves()).toBe(false);
  });

  it("saves edits again once what they wait for settles, never showing them as failed", async () => {
    const states: string[] = [];
    let first = true;
    const save = vi.fn<Save>(async () => {
      if (!first) return;
      first = false;
      throw new Error("encryption pending");
    });
    let settle!: () => void;
    const after = new Promise<void>((resolve) => (settle = resolve));
    const autosave = open({
      save,
      onError: () => ({ after }),
      onState: (state) => void states.push(state),
    });
    autosave.markDirty();
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave.state).toBe("pending");
    expect(autosave.hasPendingSaves()).toBe(true);

    // Nothing is sent again until it settles, however long that takes.
    await pastLongestSaveRetry();
    expect(save).toHaveBeenCalledTimes(1);
    settle();
    await flushPending();
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.state).toBe("saved");
    expect(states).not.toContain("error");
  });

  it("retries failed saves with backoff and warns before unload meanwhile", async () => {
    const save = vi
      .fn<(opts: { keepalive: boolean }) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);

    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    expect(autosave.state).toBe("error");
    expect(autosave.hasPendingSaves()).toBe(true);

    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    await advance(RETRY_BACKOFF.baseMs);
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.state).toBe("saved");
    expect(autosave.hasPendingSaves()).toBe(false);
  });

  it("waits as long as the server asks before retrying, and no less than the backoff", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const after = [ASKED_MS, 100];
    const autosave = open({ save, onError: () => ({ retryAfterMs: after.shift() ?? 0 }) });

    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await advance(ASKED_MS - 1);
    expect(save).toHaveBeenCalledOnce();
    await advance(1);
    expect(save).toHaveBeenCalledTimes(2);

    // Asked for 100 ms, but this is the second failure in a row: the backoff is 4 s.
    await advance(2 * RETRY_BACKOFF.baseMs - 1);
    expect(save).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("holds edits typed while the server asked to wait until the wait ends", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const TYPED_AFTER_MS = 1_000;
    const autosave = open({ save, onError: () => ({ retryAfterMs: ASKED_MS }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS); // refused: wait ASKED_MS
    await advance(TYPED_AFTER_MS);
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(save).toHaveBeenCalledOnce();

    // The wait asked for ends, counted from the refusal.
    await advance(ASKED_MS - TYPED_AFTER_MS - SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("still sends the edits when the page is hidden during the wait", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const autosave = open({ save, onError: () => ({ retryAfterMs: 10_000 }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await act(() => autosave.flush(true)); // the page may never run again
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("waits at most five minutes, however long the server asks", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const autosave = open({ save, onError: () => ({ retryAfterMs: 3_000_000_000 }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await advance(RETRY_AFTER_MAX_MS - 1);
    expect(save).toHaveBeenCalledOnce();
    await advance(1);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("keeps retrying the edits sent on unmount until they are saved", async () => {
    // Leaving through an in-app link asks nothing first, so these edits have no other way out.
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    autosave.close();
    // The first two backoffs, the jitter at the top: twice as long the second time.
    await advance(RETRY_BACKOFF.baseMs * (1 + 2));
    expect(save).toHaveBeenCalledTimes(3);
    expect(save.mock.calls.map(([opts]) => opts.editorClosed)).toEqual([true, true, true]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks before the tab closes while a closed editor's last edits retry, and not after", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    autosave.close();
    await settle();
    expect(leavingAsks()).toBe(true);

    await advance(RETRY_BACKOFF.baseMs);
    expect(save).toHaveBeenCalledTimes(2);
    expect(leavingAsks()).toBe(false);
  });

  it("stops asking before the tab closes once a closed editor gives its edits up", async () => {
    const { autosave } = setup(vi.fn<Save>().mockRejectedValue(new Error("refused")), "stop");
    act(() => autosave.markDirty());
    autosave.close();
    await settle();
    expect(leavingAsks()).toBe(false);
  });

  it("sends a closed editor's retried edits at once when the page goes away", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    autosave.close();
    await settle();
    expect(save).toHaveBeenCalledOnce();

    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ keepalive: true, editorClosed: true });
  });

  it("listens to the page once, however often the edits change", async () => {
    let answer!: () => void;
    const save = vi.fn<Save>(() => new Promise<void>((resolve) => (answer = resolve)));
    const saveAlongside = vi.fn(async () => {});
    const autosave = open(
      { save, onError: () => "retry", saveAlongside },
      {
        reopened: true,
      },
    );
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    act(() => autosave.markDirty());
    act(() => autosave.markDirty());

    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(saveAlongside).toHaveBeenCalledOnce();
    // Answer the saves still running: the teardown checks nothing is left guarding the page.
    autosave.close();
    answer();
    await pastLongestSaveRetry();
    answer();
    await settle();
  });

  it("sends a closed editor's newest edits alongside its save when the page is hidden", async () => {
    let answer!: () => void;
    const save = vi.fn<Save>(() => new Promise<void>((resolve) => (answer = resolve)));
    const saveAlongside = vi.fn(async () => {});
    const autosave = open({ save, onError: () => "retry", saveAlongside });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    act(() => autosave.markDirty());
    autosave.close();

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(saveAlongside).toHaveBeenCalledOnce();
    answer();
    await settle();
    answer();
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ keepalive: true, editorClosed: true });
    expect(leavingAsks()).toBe(false);
  });

  it("keeps asking before the tab closes while a closed editor's held work runs", async () => {
    const { autosave } = setup(vi.fn<Save>().mockRejectedValue(new Error("stale")), "stop");
    act(() => autosave.markDirty());
    autosave.close();
    let finish!: () => void;
    autosave.holdWhile(new Promise<void>((resolve) => (finish = resolve)));
    await settle();
    expect(leavingAsks()).toBe(true);
    finish();
    await settle();
    expect(leavingAsks()).toBe(false);
  });

  it("listens to the page again for edits a closed editor sends once more", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("stale"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const onError = vi.fn<() => SaveFailure>().mockReturnValueOnce("stop").mockReturnValue("retry");
    const autosave = open({ save, onError });
    act(() => autosave.markDirty());
    autosave.close();
    await settle();
    expect(leavingAsks()).toBe(false);

    act(() => autosave.markDirty()); // e.g. resent on the clip's current version
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(2);
    expect(leavingAsks()).toBe(true);
    window.dispatchEvent(new Event("pagehide"));
    await settle();
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("counts an editor shown again as open, as Next.js and Strict Mode remount effects", async () => {
    const save = vi.fn<Save>(async () => {});
    const autosave = open(
      { save, onError: () => "retry" },
      {
        reopened: true,
      },
    );
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenLastCalledWith({ keepalive: false, editorClosed: false });
  });

  it("drops the server's wait once a save gets through", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const autosave = open({ save, onError: () => ({ retryAfterMs: 5 * 60_000 }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS); // refused: wait 5 minutes
    await act(() => autosave.flush(true)); // the hidden page's save gets through
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    expect(save).toHaveBeenCalledTimes(3);
    expect(autosave.state).toBe("saved");
  });

  it("sends at once when the user asks, even while the server asked to wait", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const autosave = open({ save, onError: () => ({ retryAfterMs: ASKED_MS }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await act(() => autosave.retryNow());
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.state).toBe("saved");

    await advance(ASKED_MS); // the scheduled retry has nothing left
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("creates the clip at once when asked to, even while the server asked to wait", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(undefined);
    const autosave = open({ save, onError: () => ({ retryAfterMs: 60_000 }) });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await act(() => autosave.saveNow());
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("starts the backoff over after a save succeeds", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);

    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS + RETRY_BACKOFF.baseMs);
    expect(save).toHaveBeenCalledTimes(2);

    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS); // fails again
    await advance(RETRY_BACKOFF.baseMs); // the first step, not the second
    expect(save).toHaveBeenCalledTimes(4);
  });

  it("retries right away when the browser comes back online", async () => {
    const save = vi
      .fn<(opts: { keepalive: boolean }) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);

    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("gives up without retrying when told to stop", async () => {
    const save = vi.fn(async () => {
      throw new Error("gone");
    });
    const { autosave } = setup(save, "stop");
    act(() => autosave.markDirty());
    await pastLongestSaveRetry();
    expect(save).toHaveBeenCalledOnce();
    expect(autosave.state).toBe("idle");
  });

  it("flushes with keepalive when the tab is hidden", async () => {
    const { save, autosave } = setup();
    act(() => autosave.markDirty());
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(save).toHaveBeenCalledWith({ keepalive: true, editorClosed: false });
  });

  it("sends the newest edits at once when hidden mid-save, and in order after it", async () => {
    let finish!: () => void;
    const save = vi.fn<Save>(() => new Promise<void>((resolve) => (finish = resolve)));
    const saveAlongside = vi.fn(async () => {});
    const autosave = open({ save, onError: () => "retry", saveAlongside });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    act(() => autosave.markDirty()); // typed while saving

    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    visibility.mockRestore();
    expect(saveAlongside).toHaveBeenCalledOnce(); // before the running save returns

    finish();
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ keepalive: true, editorClosed: false });
    finish();
    await settle();
  });

  it.each([
    { when: "shown again with edits waiting", hidden: false, saving: false, typed: true },
    {
      when: "hidden with edits waiting and no save running",
      hidden: true,
      saving: false,
      typed: true,
    },
    { when: "hidden mid-save with nothing typed since", hidden: true, saving: true, typed: false },
  ])("sends only what a tab $when owes", async ({ hidden, saving, typed }) => {
    const finishes: (() => void)[] = [];
    const save = vi.fn<Save>(() => new Promise<void>((resolve) => finishes.push(resolve)));
    const saveAlongside = vi.fn(async () => {});
    const autosave = open({ save, onError: () => "retry", saveAlongside });
    if (saving) {
      act(() => autosave.markDirty());
      await advance(SAVE_DEBOUNCE_MS);
    }
    if (typed) act(() => autosave.markDirty());
    const calls = save.mock.calls.length;
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue(hidden ? "hidden" : "visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    visibility.mockRestore();
    await settle();
    // Edits waiting go out at once only from a hidden tab, and never twice.
    expect(save.mock.calls.length - calls).toBe(hidden && typed ? 1 : 0);
    expect(saveAlongside).not.toHaveBeenCalled();
    expect(autosave.state).toBe(hidden || saving ? "saving" : "pending");
    for (const finish of finishes) finish();
    await settle();
  });

  it("drops the retry it scheduled once a retry asked for has saved", async () => {
    const save = vi
      .fn<Save>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { autosave } = setup(save);
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    await act(() => autosave.retryNow());
    expect(save).toHaveBeenCalledTimes(2);
    // Edits typed just before the dropped retry would have gone, which would save them early.
    await advance(RETRY_BACKOFF.baseMs - 1);
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS - 1);
    expect(save).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("holds the next save until the one sent alongside has landed", async () => {
    const finishes: (() => void)[] = [];
    const save = vi.fn<Save>(() => new Promise<void>((resolve) => finishes.push(resolve)));
    let landAlongside!: () => void;
    const saveAlongside = vi.fn(() => new Promise<void>((resolve) => (landAlongside = resolve)));
    const autosave = open({ save, onError: () => "retry", saveAlongside });
    act(() => autosave.markDirty());
    await advance(SAVE_DEBOUNCE_MS);
    act(() => autosave.markDirty());
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    visibility.mockRestore();

    // The save that was running returns; the alongside one is still on its way.
    defined(finishes[0])();
    await settle();
    expect(save).toHaveBeenCalledOnce();
    landAlongside();
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    defined(finishes[1])();
    await settle();
  });

  it("saves pending edits when the editor unmounts", async () => {
    const { save, autosave } = setup();
    act(() => autosave.markDirty());
    autosave.close();
    await settle();
    expect(save).toHaveBeenCalledWith({ keepalive: true, editorClosed: true });
  });

  it("drops pending edits once stopped", async () => {
    const { save, autosave } = setup();
    act(() => {
      autosave.markDirty();
      autosave.stop();
    });
    await pastLongestSaveRetry();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("the saving doc on retries", () => {
  it("states the cap on how long the server can ask a save to wait", () => {
    expect(doc("docs/architecture/saving.md")).toContain(
      `capped at ${RETRY_AFTER_MAX_MS / 60_000} minutes`,
    );
  });
});
