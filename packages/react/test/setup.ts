import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { LIVE_ANNOUNCER_ATTRIBUTE } from "@copypaste/ui/live-announcer";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, type MockInstance, vi } from "vitest";
// The real client the tab's record asks, which a test's double of `#/shared/api` leaves in place.
import { siteLimits } from "#/shared/api";
import { setClientConfig } from "#/shared/config";
import { api } from "../src/shared/api/clip-api";

// Every test starts on the config of a host that names no realtime driver, so runs without live
// sync (a suite that joins channels names one: `setupClipEditorTests`), the API at `/api`, and
// a tab that knows no limits yet, whose server tells `TEST_SITE_LIMITS` when asked.
beforeEach(() => {
  setClientConfig({ basePath: "" });
  siteLimits.forget();
  vi.spyOn(api, "siteSettings").mockResolvedValue({ limits: TEST_SITE_LIMITS });
});

/**
 * What React logs when it rendered outside act (an update, or a suspended action resolving):
 * work that runs at a moment of the event loop's choosing, where an effect's focus on a hidden
 * page nests user-event's act inside React's own work ("Should not already be working").
 */
const OUTSIDE_ACT = "not wrapped in act";
let errorsLogged: MockInstance<typeof console.error> | null = null;

// Watched, still printed: a test that mocks console.error itself sees its own calls alone.
beforeEach(() => {
  errorsLogged = vi.spyOn(console, "error");
});

// Unmount rendered components between tests (only does anything in jsdom tests), then fail one
// that let React render outside act.
afterEach(() => {
  cleanup();
  // The live announcer outlives the components that spoke through it; each test starts without.
  if (typeof document !== "undefined") {
    document.querySelectorAll(`[${LIVE_ANNOUNCER_ATTRIBUTE}]`).forEach((el) => el.remove());
  }
  // A page that moved within itself (`pushLocation`) leaves jsdom's URL there.
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/");
  const outsideAct = (errorsLogged?.mock.calls ?? [])
    .map(([message]) => String(message))
    .filter((message) => message.includes(OUTSIDE_ACT));
  errorsLogged = null;
  if (outsideAct.length > 0) {
    throw new Error(
      `React rendered outside act: let held work land inside it.\n${outsideAct.join("\n")}`,
    );
  }
});

// jsdom's Blob has no stream(), by which a file is read as it is sealed: here all of it at once.
if (typeof window !== "undefined") {
  window.Blob.prototype.stream ??= function stream(this: Blob) {
    const whole = () => this.arrayBuffer();
    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        controller.enqueue(new Uint8Array(await whole()));
        controller.close();
      },
    });
  };
}

// jsdom has no ResizeObserver, which Ark's positioning (Floating UI) watches; with no layout,
// nothing would ever resize.
if (typeof window !== "undefined") {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom has no layout, so it leaves out Range's geometry, which CodeMirror measures text with.
if (typeof Range !== "undefined") {
  const range: Partial<Range> = Range.prototype;
  if (!range.getClientRects) {
    Object.assign(Range.prototype, {
      getClientRects: () => Object.assign([], { item: () => null }),
      getBoundingClientRect: () => new DOMRect(),
    });
  }
}
