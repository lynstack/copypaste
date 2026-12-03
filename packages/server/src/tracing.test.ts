import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { defined } from "@copypaste/vitest-config";
import { recordSpans } from "@copypaste/vitest-config/tracing";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { describe, expect, it } from "vitest";
import { createApiHandler } from "./api-handler.ts";
import type { createApiRoutes } from "./api-routes.ts";
import { json } from "./http.ts";

type ApiRoutes = ReturnType<typeof createApiRoutes>;

const SECRET = "secret-clip-name";

/** Routes that each respond with `status`, or throw `thrown` when it is null. */
const routesAnswering = (status: number | null, thrown: unknown = new TypeError("crashed")) =>
  new Proxy({} as ApiRoutes, {
    get: () => async () => {
      if (status === null) throw thrown;
      return json({}, status);
    },
  });

/** Sends `method` to `path` as the page does, about the clip `SECRET`. */
const send = (routes: ApiRoutes, path: string, method = "GET") =>
  createApiHandler(routes)(
    new Request(`http://test${path}`, { method, headers: { [CLIP_NAME_HEADER]: SECRET } }),
  );

describe("a route's span", () => {
  it.each([
    { status: 200, method: "GET", error: undefined },
    { status: 409, method: "PUT", error: undefined },
    { status: 503, method: "DELETE", error: "503" },
  ])("names the route by its template, answering $status", async ({ status, method, error }) => {
    const { spans } = await recordSpans(() => send(routesAnswering(status), "/api/clip", method));
    expect(spans).toHaveLength(1);
    const span = defined(spans[0]);
    expect(span.name).toBe(`${method} /api/clip`);
    expect(span.kind).toBe(SpanKind.INTERNAL);
    expect(span.instrumentationScope.name).toBe("@lynstack/copypaste/server");
    expect(span.attributes).toEqual({
      "http.request.method": method,
      "http.route": "/api/clip",
      "http.response.status_code": status,
      ...(error === undefined ? {} : { "error.type": error }),
    });
    expect(span.status.code).toBe(
      error === undefined ? SpanStatusCode.UNSET : SpanStatusCode.ERROR,
    );
  });

  it.each([
    { thrown: new TypeError("crashed"), type: "TypeError" },
    { thrown: "crashed", type: "_OTHER" },
  ])("is an error, of type $type, when the route throws", async ({ thrown, type }) => {
    const { result, spans } = await recordSpans(() =>
      send(routesAnswering(null, thrown), "/api/clip").catch((error: unknown) => error),
    );
    expect(result).toBe(thrown);
    const span = defined(spans[0]);
    expect(span.attributes["error.type"]).toBe(type);
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
  });

  it.each([
    { case: "a path no route has", path: "/api/nothing", method: "GET", status: 404 },
    {
      case: "a method the route doesn't take",
      path: "/api/settings",
      method: "DELETE",
      status: 405,
    },
    { case: "OPTIONS", path: "/api/settings", method: "OPTIONS", status: 204 },
  ])("isn't made for $case", async ({ path, method, status }) => {
    const { result, spans } = await recordSpans(() => send(routesAnswering(200), path, method));
    expect(result.status).toBe(status);
    expect(spans).toEqual([]);
  });
});
