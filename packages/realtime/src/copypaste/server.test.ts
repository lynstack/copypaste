import { BROADCAST_PATH } from "@copypaste/protocol/wire";
import { defined, recordTimeouts } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BROADCAST_TIMEOUT_MS } from "../broadcast-timeout.ts";
import { copypasteRealtimeServer } from "./server.ts";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

const driver = copypasteRealtimeServer({
  httpOrigin: "http://localhost:27101",
  serverSecret: "server-secret",
});

describe("copypasteRealtimeServer", () => {
  it("posts the topic, event and payload with the server secret", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await driver.broadcast("clip-events-abc", "saved", { version: 2 });
    const [url, init] = defined(fetchMock.mock.calls[0]);
    expect(String(url)).toBe(`http://localhost:27101${BROADCAST_PATH}`);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer server-secret");
    expect(JSON.parse(String(init?.body))).toEqual({
      topic: "clip-events-abc",
      event: "saved",
      payload: { version: 2 },
    });
  });

  it("throws, with the status, when the realtime server refuses it", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(driver.broadcast("clip-events-abc", "saved", {})).rejects.toThrow(
      "Realtime broadcast failed (401)",
    );
  });

  it("gives up on an answer after BROADCAST_TIMEOUT_MS", async () => {
    const timeouts = recordTimeouts();
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await driver.broadcast("clip-events-abc", "saved", {});
    const [, init] = defined(fetchMock.mock.calls[0]);
    expect(timeouts.map(({ ms }) => ms)).toEqual([BROADCAST_TIMEOUT_MS]);
    expect(init?.signal).toBe(timeouts[0]?.signal);
  });
});
