import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_VERSION_PATH,
  fetchAppVersion,
  noteServerMayBeNewer,
  onServerMayBeNewer,
} from "./app-version";
import { appVersionResponse } from "../../../test/app-version-response";

const answer = (response: Response | Error) => {
  const fetchMock = vi.fn(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("fetchAppVersion", () => {
  it("asks past the browser's cache and returns the deployment named", async () => {
    const fetchMock = answer(appVersionResponse("dpl_new"));
    await expect(fetchAppVersion()).resolves.toBe("dpl_new");
    expect(fetchMock).toHaveBeenCalledWith(APP_VERSION_PATH, { cache: "no-store" });
  });

  it("reads the deployment of a server that names no release, as one rolled back does", async () => {
    answer(Response.json({ version: "dpl_old" }));
    await expect(fetchAppVersion()).resolves.toBe("dpl_old");
  });

  it.each([
    ["the server names none", appVersionResponse(null)],
    ["the site is locked", new Response("locked", { status: 401 })],
    ["the body is malformed", Response.json({ version: 7 })],
    ["the body isn't JSON", new Response("<html>")],
    ["no answer arrives", new TypeError("Failed to fetch")],
  ])("can't tell when %s", async (_, response) => {
    answer(response);
    await expect(fetchAppVersion()).resolves.toBeNull();
  });
});

describe("onServerMayBeNewer", () => {
  /** Listeners these cases joined, each stopped after its case, failed or not. */
  const joined: (() => void)[] = [];
  const listen = (listener: () => void) => {
    const stop = onServerMayBeNewer(listener);
    joined.push(stop);
    return stop;
  };
  afterEach(() => {
    for (const stop of joined.splice(0)) stop();
  });

  it("tells each listener of each note until it is stopped", () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = listen(first);
    const stopSecond = listen(second);
    noteServerMayBeNewer();
    stopFirst();
    noteServerMayBeNewer();
    stopSecond();
    noteServerMayBeNewer();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });
});
