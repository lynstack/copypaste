import { consoleSpies, expectOneLine } from "@copypaste/logger/testing";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadLogger = async () => {
  vi.resetModules();
  return import("./logger");
};

const request = { method: "POST", route: "/api/clip", id: "req-1" };

beforeEach(() => {
  vi.stubEnv("LOG_LEVEL", "");
  vi.stubEnv("LOG_FORMAT", "");
  vi.stubEnv("OTEL_SERVICE_NAME", "");
});

// The logger itself (levels, formats, settings, errors) is tested in @copypaste/logger; these
// test the app's events and its environment.
describe("log", () => {
  it("writes an error as one JSON line to stderr, named as OpenTelemetry names it", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-20T08:00:00.000Z") });
    const spies = consoleSpies();
    const { log } = await loadLogger();
    const error = new TypeError("Failed on secret-name");
    log("api_error", { error, request });

    const line = expectOneLine(spies.error);
    expect(line).not.toContain("\n");
    expect(line).not.toContain("secret-name");
    expect(JSON.parse(line)).toEqual({
      timestamp: "2026-11-20T08:00:00.000Z",
      level: "error",
      message: "An API route failed unexpectedly",
      "event.name": "api_error",
      "service.name": "copypaste",
      "http.request.method": "POST",
      "http.route": "/api/clip",
      "request.id": "req-1",
      "exception.type": "TypeError",
      "error.type": "TypeError",
      "exception.stacktrace": defined(error.stack).split("\n").slice(1).join("\n"),
    });
  });

  it("names the service OTEL_SERVICE_NAME gives", async () => {
    vi.stubEnv("OTEL_SERVICE_NAME", "copypaste-docker");
    const spies = consoleSpies();
    const { log } = await loadLogger();
    log("api_error", { error: new Error("boom"), request });
    expect(JSON.parse(expectOneLine(spies.error))).toMatchObject({
      "service.name": "copypaste-docker",
    });
  });

  it("leaves out a request ID the request didn't have", async () => {
    const spies = consoleSpies();
    const { log } = await loadLogger();
    log("api_error", { error: new Error("x"), request: { ...request, id: null } });
    expect(JSON.parse(expectOneLine(spies.error))).not.toHaveProperty("request.id");
  });

  it("writes info to stdout, with the event's own attributes", async () => {
    const spies = consoleSpies();
    const { log } = await loadLogger();
    log("cleanup", {
      expiredClips: 3,
      forgottenObjects: 5,
      failedObjects: 2,
      pendingObjects: 9,
      durationMs: 120,
      databaseBytes: 7,
      fileStorageBytes: 8,
    });
    expect(spies.error).not.toHaveBeenCalled();
    expect(JSON.parse(expectOneLine(spies.info))).toMatchObject({
      level: "info",
      "event.name": "cleanup",
      "cleanup.expired_clips": 3,
      "cleanup.forgotten_objects": 5,
      "cleanup.failed_objects": 2,
      "cleanup.pending_objects": 9,
      "cleanup.duration_ms": 120,
      "cleanup.database_bytes": 7,
      message: "Cleaned up expired clips and their files",
    });
  });
});
