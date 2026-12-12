// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION_PATH, noteServerMayBeNewer } from "#/shared/api";
import { MAY_BE_NEWER_GAP_MS, VERSION_CHECK_MS, watchForNewVersion } from "./new-version";
import { appVersionResponse } from "../../../test/app-version-response";

let served: string | null;
let visibility: DocumentVisibilityState;
let online: boolean;
const fetchMock = vi.fn(() => Promise.resolve(appVersionResponse(served)));

beforeEach(() => {
  vi.useFakeTimers();
  served = "dpl_old";
  visibility = "visible";
  online = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockClear();
});

const show = async () => {
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
};

describe("watchForNewVersion", () => {
  it("asks nothing before a check is due", async () => {
    const stop = watchForNewVersion("dpl_old", vi.fn());
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS - 1);
    await show();
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
  });

  it("tells once a shown tab finds another deployment, then stops asking", async () => {
    const onNewer = vi.fn();
    const stop = watchForNewVersion("dpl_old", onNewer);
    served = "dpl_new";
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS);
    expect(fetchMock).toHaveBeenCalledWith(APP_VERSION_PATH, { cache: "no-store" });
    expect(onNewer).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS * 3);
    await show();
    expect(fetchMock).toHaveBeenCalledOnce();
    stop();
  });

  it("keeps quiet while the deployment is the same, asking once per interval", async () => {
    const onNewer = vi.fn();
    const stop = watchForNewVersion("dpl_old", onNewer);
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS * 2);
    await show();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onNewer).not.toHaveBeenCalled();
    stop();
  });

  it("asks nothing while hidden or offline, and asks as soon as the tab is shown", async () => {
    const onNewer = vi.fn();
    const stop = watchForNewVersion("dpl_old", onNewer);
    served = "dpl_new";
    visibility = "hidden";
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS * 2);
    online = false;
    await show();
    expect(fetchMock).not.toHaveBeenCalled();
    online = true;
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onNewer).toHaveBeenCalledOnce();
    stop();
  });

  it("ignores an answer that names no deployment", async () => {
    const onNewer = vi.fn();
    const stop = watchForNewVersion("dpl_old", onNewer);
    served = null;
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onNewer).not.toHaveBeenCalled();
    stop();
  });

  it("drops an answer that arrives after it was stopped", async () => {
    const onNewer = vi.fn();
    const stop = watchForNewVersion("dpl_old", onNewer);
    served = "dpl_new";
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_MS - 1);
    vi.advanceTimersByTime(1);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onNewer).not.toHaveBeenCalled();
  });

  describe("on an answer the tab can't make out", () => {
    /** Watchers these cases started, each stopped after its case, failed or not. */
    const started: (() => void)[] = [];
    const watching = (current: string, onNewer: () => void) => {
      const stop = watchForNewVersion(current, onNewer);
      started.push(stop);
      return stop;
    };
    afterEach(() => {
      for (const stop of started.splice(0)) stop();
    });

    it("asks at once, before a check is due, and tells of another deployment", async () => {
      const onNewer = vi.fn();
      watching("dpl_old", onNewer);
      served = "dpl_new";
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(onNewer).toHaveBeenCalledOnce();
    });

    it(`asks once more ${MAY_BE_NEWER_GAP_MS} ms after it last did, for all met meanwhile`, async () => {
      const onNewer = vi.fn();
      watching("dpl_old", onNewer);
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(MAY_BE_NEWER_GAP_MS / 2);
      noteServerMayBeNewer();
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(MAY_BE_NEWER_GAP_MS / 2 - 1);
      expect(fetchMock).toHaveBeenCalledOnce();
      served = "dpl_new";
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(onNewer).toHaveBeenCalledOnce();
    });

    it("asks at once again past the gap, with nothing waiting", async () => {
      watching("dpl_old", vi.fn());
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(MAY_BE_NEWER_GAP_MS);
      expect(fetchMock).toHaveBeenCalledOnce();
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("drops the check waiting for the gap's end once stopped", async () => {
      const stop = watching("dpl_old", vi.fn());
      noteServerMayBeNewer();
      noteServerMayBeNewer();
      stop();
      await vi.advanceTimersByTimeAsync(MAY_BE_NEWER_GAP_MS);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it("asks nothing once stopped", async () => {
      const stop = watchForNewVersion("dpl_old", vi.fn());
      stop();
      noteServerMayBeNewer();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
