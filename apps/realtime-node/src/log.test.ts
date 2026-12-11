import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { log } from "./log.ts";

describe("the realtime server's log", () => {
  it("writes an info line to stdout, as JSON in the app's shape", () => {
    vi.stubEnv("OTEL_SERVICE_NAME", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    log("realtime_server_started", { port: 27101 });
    expect(error).not.toHaveBeenCalled();
    expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toEqual({
      timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      level: "info",
      message: "Realtime server listening",
      "event.name": "realtime_server_started",
      "service.name": "copypaste-realtime-node",
      "server.port": 27101,
    });
  });

  it("writes an error line to stderr, with the error's type and never its message", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    log("realtime_server_error", { error: new TypeError("broken on clip-a") });
    expect(info).not.toHaveBeenCalled();
    const line = String(error.mock.calls[0]?.[0]);
    expect(line).not.toContain("clip-a");
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      message: "The realtime server failed to handle a request",
      "event.name": "realtime_server_error",
      "exception.type": "TypeError",
    });
  });

  it("reads LOG_LEVEL as the app's server does", () => {
    vi.stubEnv("LOG_LEVEL", "error");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    log("realtime_server_started", { port: 27101 });
    expect(info).not.toHaveBeenCalled();
  });

  it("writes what the hub holds as counts, never a topic", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    log("realtime_stats", {
      connections: 12,
      channels: 5,
      largestChannel: 4,
      closedOverBudget: 3,
      refusedJoins: 2,
      refusedConnections: 1,
    });
    expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toMatchObject({
      level: "info",
      "event.name": "realtime_stats",
      "realtime.connections": 12,
      "realtime.channels": 5,
      "realtime.largest_channel_members": 4,
      "realtime.connections_closed_over_budget": 3,
      "realtime.joins_refused": 2,
      "realtime.connections_refused": 1,
    });
  });

  it("names its events in snake_case, as log events are", () => {
    for (const event of ["realtime_server_started", "realtime_server_error", "realtime_stats"]) {
      expect(event).toMatch(NAME_CASE.snake);
    }
  });
});
