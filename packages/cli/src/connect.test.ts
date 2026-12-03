import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { API_TIMEOUT_MS, ApiError } from "@copypaste/client/api";
import { DEFAULT_SITE_LIMITS } from "@copypaste/core/limits";
import {
  CLIP_KEY_PROOF_HEADER,
  CLIP_NAME_HEADER,
  OWNER_TOKEN_HEADER,
  SITE_PASS_HEADER,
  SITE_UNLOCK_PATH,
} from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import { holdKey } from "./clips.ts";
import { connectCli, liveSyncOf } from "./connect.ts";
import { SITE_PASSWORD_ENV } from "./site-pass-file.ts";
import { ioDouble } from "./test/io-double.ts";
import { liveSyncUnavailable } from "./watch.ts";

describe("liveSyncOf", () => {
  /** The CLI on a site answering every request with `res`, and what it wrote. */
  function onSite(res: (init?: RequestInit) => Promise<Response>) {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => res(init));
    vi.stubGlobal("fetch", fetchMock);
    const home = mkdtempSync(path.join(tmpdir(), "copypaste-home-"));
    const { io, written } = ioDouble({ env: { XDG_CONFIG_HOME: home } });
    return { cli: connectCli("https://copy.example", io), fetchMock, written };
  }

  it("asks the site's live-sync route", async () => {
    const settings = { driver: "copypaste", url: "wss://rt.example" };
    const { cli, fetchMock, written } = onSite(async () => Response.json({ liveSync: settings }));
    expect(await liveSyncOf(cli)).toEqual(settings);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://copy.example/api/live-sync");
    expect(written.stderr).toBe("");
  });

  it("says none, and nothing more, for none set up", async () => {
    const { cli, written } = onSite(async () => Response.json({ liveSync: null }));
    expect(await liveSyncOf(cli)).toBeNull();
    expect(written.stderr).toBe("");
  });

  it.each([
    [
      "a refusal",
      async () => Response.json({ error: "Not found" }, { status: 404 }),
      new ApiError(404, "refused"),
    ],
    [
      "an answer it can't read",
      async () => Response.json({ liveSync: { driver: "pusher" } }),
      new ApiError(200, "unreadable"),
    ],
    ["no answer", () => Promise.reject(new TypeError("fetch failed")), new ApiError(0, "offline")],
  ])("says none for %s, saying so, and that the watch polls", async (_, answer, failure) => {
    const { cli, written } = onSite(answer);
    expect(await liveSyncOf(cli)).toBeNull();
    expect(written.stderr).toBe(liveSyncUnavailable(failure));
  });

  it("gives up waiting for an answer after the API's timeout", async () => {
    vi.useFakeTimers();
    // As fetch does, it doesn't resolve until its signal aborts it.
    const { cli, written } = onSite(
      (init) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted"))),
        ),
    );
    const asked = liveSyncOf(cli);
    const settled = vi.fn();
    asked.then(settled, settled);
    await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await asked).toBeNull();
    expect(written.stderr).toBe(liveSyncUnavailable(new ApiError(408, "timedOut")));
  });
});

describe("connectCli", () => {
  it("calls the site's API, sending the owner token kept in the config folder", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "copypaste-home-"));
    const { io } = ioDouble({ env: { XDG_CONFIG_HOME: home } });
    const created = { created: true, ownerToken: "o".repeat(32), clip: {} };
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(created));
    vi.stubGlobal("fetch", fetchMock);
    const cli = connectCli("https://copy.example", io);
    await cli.api
      .save("my-clip", { content: "a" }, { idempotencyKey: "k" as never })
      .catch(() => {});
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://copy.example/api/clip");
    expect(new Headers(init?.headers).get(CLIP_NAME_HEADER)).toBe("my-clip");
    const sent = new Headers(init?.headers).get(OWNER_TOKEN_HEADER);
    expect(sent).toMatch(/^[\w-]{32}$/);
    const again = connectCli("https://copy.example", io);
    await again.api.get("my-clip").catch(() => {});
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get(OWNER_TOKEN_HEADER)).toBe(sent);
  });

  it("sends the proof of the key it holds for a clip with requests about that clip alone", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "copypaste-home-"));
    const { io } = ioDouble({ env: { XDG_CONFIG_HOME: home } });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ error: "Not found", code: "notFound" }, { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const cli = connectCli("https://copy.example", io);
    await expect(cli.api.get("other")).rejects.toMatchObject({ code: "notFound" });
    const key = await cli.clipKeys.newClipKey();
    const { slot, opener } = await cli.clipKeys.newLinkSlot("my-clip", key);
    holdKey(cli, "my-clip", { ...key, opener, slots: [slot] });
    await expect(cli.api.get("my-clip")).rejects.toMatchObject({ code: "notFound" });
    await expect(cli.api.get("other")).rejects.toMatchObject({ code: "notFound" });
    const proofs = fetchMock.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get(CLIP_KEY_PROOF_HEADER),
    );
    expect(proofs).toEqual([null, key.proof, null]);
  });
});

describe("connectCli on a locked site", () => {
  const SITE = "https://copy.example/paste";
  const PASS = "1800000000000.c2lnbmF0dXJl";
  const settings = { limits: DEFAULT_SITE_LIMITS };

  it("unlocks it once with the password, then sends the pass it keeps on every run", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "copypaste-home-"));
    const { io } = ioDouble({
      env: { XDG_CONFIG_HOME: home, COPYPASTE_URL: SITE, [SITE_PASSWORD_ENV]: "pw" },
    });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `${SITE}${SITE_UNLOCK_PATH}`) return Response.json({ locked: true, pass: PASS });
      if (new Headers(init?.headers).get(SITE_PASS_HEADER) !== PASS) {
        return Response.json({ error: "Site locked", code: "siteLocked" }, { status: 401 });
      }
      return Response.json(settings);
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(await connectCli(SITE, io).api.siteSettings()).toEqual(settings);
    expect(await connectCli(SITE, io).api.siteSettings()).toEqual(settings);
    const asked = fetchMock.mock.calls.map(([url, init]) => [
      url,
      new Headers(init?.headers).get(SITE_PASS_HEADER),
    ]);
    expect(asked).toEqual([
      [`${SITE}/api/settings`, null],
      [`${SITE}${SITE_UNLOCK_PATH}`, null],
      [`${SITE}/api/settings`, PASS],
      [`${SITE}/api/settings`, PASS],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ password: "pw" });
  });
});
