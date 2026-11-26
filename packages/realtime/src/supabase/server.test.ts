import { defined, recordTimeouts } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BROADCAST_TIMEOUT_MS } from "../broadcast-timeout.ts";
import { supabaseRealtimeServer } from "./server.ts";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

const driver = supabaseRealtimeServer({
  url: "https://example.supabase.co",
  secretKey: "sb_secret_key",
});

describe("supabaseRealtimeServer", () => {
  it("posts the payload to the private topic's event, as the service role", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 202 }));
    await driver.broadcast("clip-events-abc", "saved", { version: 2 });
    const [url, init] = defined(fetchMock.mock.calls[0]);
    expect(String(url)).toBe(
      "https://example.supabase.co/realtime/v1/api/broadcast/clip-events-abc/events/saved?private=true",
    );
    expect(init?.method).toBe("POST");
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      apikey: "sb_secret_key",
      "content-type": "application/json",
    });
    expect(init?.body).toBe(JSON.stringify({ version: 2 }));
  });

  it.each([401, 500])("throws when Realtime answers %i", async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    await expect(driver.broadcast("clip-events-abc", "saved", {})).rejects.toThrow(
      `Realtime broadcast failed (${status})`,
    );
  });

  it("gives up on an answer after BROADCAST_TIMEOUT_MS", async () => {
    const timeouts = recordTimeouts();
    fetchMock.mockResolvedValue(new Response(null, { status: 202 }));
    await driver.broadcast("clip-events-abc", "saved", {});
    const [, init] = defined(fetchMock.mock.calls[0]);
    expect(timeouts.map(({ ms }) => ms)).toEqual([BROADCAST_TIMEOUT_MS]);
    expect(init?.signal).toBe(timeouts[0]?.signal);
  });
});
