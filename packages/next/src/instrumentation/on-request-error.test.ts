import { testLog as log } from "@copypaste/host/testing";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { createOnRequestError } from "./on-request-error";

const onRequestError = createOnRequestError({ log });

const context = {
  routerKind: "App Router",
  routePath: "/copypaste-app/[lang]/[...rest]/page",
  routeType: "render",
  revalidateReason: undefined,
} as const;

describe("onRequestError", () => {
  it("logs the route by its file and the request's ID, never the path", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await onRequestError(
      new Error("render of secret-name failed"),
      { path: "/vi/secret-name", method: "GET", headers: { "x-request-id": "req-9" } },
      context,
    );
    const line = String(defined(logged.mock.calls[0])[0]);
    expect(line).not.toContain("secret-name");
    expect(JSON.parse(line)).toMatchObject({
      "event.name": "request_error",
      message: "The framework caught a server error",
      "http.request.method": "GET",
      "http.route": "/copypaste-app/[lang]/[...rest]/page",
      "request.handler": "page",
      "request.id": "req-9",
    });
  });

  it.each([
    [{ "x-request-id": ["req-a", "req-b"] }, "req-a"],
    [{ "x-request-id": '"}{"level":"info' }, undefined],
    [{}, undefined],
  ])("logs the request ID of %j as %j", async (headers, id) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await onRequestError(new Error("x"), { path: "/", method: "GET", headers }, context);
    expect(JSON.parse(String(defined(logged.mock.calls[0])[0]))["request.id"]).toBe(id);
  });

  it.each([
    ["render", "page"],
    ["route", "route"],
    ["action", "action"],
    ["proxy", "proxy"],
  ] as const)("logs a %s error as failed in the %s", async (routeType, handler) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await onRequestError(
      new Error("x"),
      { path: "/", method: "GET", headers: {} },
      {
        ...context,
        routeType,
      },
    );
    expect(JSON.parse(String(defined(logged.mock.calls[0])[0]))["request.handler"]).toBe(handler);
  });

  it("logs the digest React gave the error, which an error page can show", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("x"), { digest: "123456" });
    await onRequestError(error, { path: "/", method: "GET", headers: {} }, context);
    expect(JSON.parse(String(defined(logged.mock.calls[0])[0]))).toMatchObject({
      "react.error.digest": "123456",
    });
  });
});
