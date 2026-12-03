import {
  CLIP_KEY_PROOF_HEADER,
  CLIP_LINK_HEADER,
  CLIP_NAME_HEADER,
  OWNER_TOKEN_HEADER,
} from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { handle, HttpError, json, refusedByDatabase } from "./http.ts";
import { testDeps } from "./test/test-deps.ts";

const deps = testDeps();
const request = () =>
  new Request("http://x/api/clip", { headers: { [CLIP_NAME_HEADER]: "my-clip" } });
const ctx = { params: Promise.resolve({}), route: "/api/clip" };

describe("json", () => {
  it("never lets clip data be cached or indexed", async () => {
    const res = json({ ok: true }, 201);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("vary")).toBe(`${CLIP_NAME_HEADER}, ${CLIP_LINK_HEADER}`);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("refusedByDatabase", () => {
  it("answers a refusal the database names by its code, as REFUSALS words it", () => {
    const refusal = refusedByDatabase({ reason: "Files block it", code: "filesBlockEncryption" });
    expect([refusal.status, refusal.code, refusal.message]).toEqual([
      409,
      "filesBlockEncryption",
      "Remove attached files before changing encryption",
    ]);
  });

  it("answers one it names no code this server knows a bare 409, in its own words", () => {
    const refusal = refusedByDatabase({ reason: "Something else", code: "unknown" });
    expect([refusal.status, refusal.code, refusal.message]).toEqual([
      409,
      undefined,
      "Something else",
    ]);
  });
});

describe("handle", () => {
  it("turns an HttpError into a JSON error response", async () => {
    const res = await handle(async () => {
      throw new HttpError(404, "Nope");
    })(deps)(request(), ctx);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Nope" });
  });

  it("passes an HttpError's code on, for the client to tell refusals apart", async () => {
    const res = await handle(async () => {
      throw new HttpError(409, "Changed", "stale");
    })(deps)(request(), ctx);
    expect(await res.json()).toEqual({ error: "Changed", code: "stale" });
  });

  it("hides unexpected errors behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handle(async () => {
      throw new Error("database password is hunter2");
    })(deps)(request(), ctx);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
  });

  it("logs unexpected errors as one JSON line without the clip name or the message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = handle(async () => {
      throw new Error("Failed on secret-name");
    })(deps);
    await handler(
      new Request("http://x/api/clip/files", {
        method: "POST",
        headers: { [CLIP_NAME_HEADER]: "secret-name", "x-request-id": "req-1" },
      }),
      { params: Promise.resolve({}), route: "/api/clip/files" },
    );
    const line = JSON.parse(defined(log.mock.calls[0])[0] as string);
    expect(line).toMatchObject({
      "event.name": "api_error",
      "http.request.method": "POST",
      "http.route": "/api/clip/files",
      "request.id": "req-1",
      message: "An API route failed unexpectedly",
      "error.type": "Error",
    });
    expect(defined(log.mock.calls[0])[0]).not.toContain("secret-name");
  });
});

describe("handle's log of a request carrying its secrets", () => {
  it.each([
    ["an unexpected error", new Error("failed")],
    ["a server's refusal", new HttpError(503, "Busy", "busy")],
  ])("never writes the key's proof nor the owner token, on %s", async (_, failure) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await handle(async () => {
      throw failure;
    })(deps)(
      new Request("http://x/api/clip", {
        headers: {
          [CLIP_NAME_HEADER]: "my-clip",
          [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof,
          [OWNER_TOKEN_HEADER]: "owner-token-secret",
        },
      }),
      ctx,
    );
    const written = [...warn.mock.calls, ...error.mock.calls].map((call) => String(call[0]));
    expect(written).toHaveLength(1);
    expect(written[0]).not.toContain(SAVE_CASE.keyProof);
    expect(written[0]).not.toContain("owner-token-secret");
  });
});

describe("handle's log of what it answers", () => {
  it.each([
    [503, "busy", true],
    [500, undefined, true],
    [499, undefined, false],
    [404, "notFound", false],
  ] as const)("logs an HttpError of %i (%s): %s", async (status, code, logged) => {
    const log = vi.fn();
    const res = await handle(async () => {
      throw new HttpError(status, "Said", code);
    })({ ...deps, log })(
      new Request("http://x/api/clip", {
        headers: { [CLIP_NAME_HEADER]: "secret-name", "x-request-id": "req-2" },
      }),
      ctx,
    );
    expect(res.status).toBe(status);
    if (!logged) {
      expect(log).not.toHaveBeenCalled();
      return;
    }
    expect(log).toHaveBeenCalledExactlyOnceWith("request_failed", {
      request: { method: "GET", route: "/api/clip", id: "req-2" },
      status,
      message: "Said",
      code,
    });
  });

  it.each([
    ["busy", 503, "busy"],
    [undefined, 500, "500"],
  ] as const)(
    "writes a server's failure of code %s as a warning, its type %s",
    (code, status, type) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      testDeps().log("request_failed", {
        request: { method: "PUT", route: "/api/clip", id: "req-3" },
        status,
        message: "Busy",
        code,
      });
      const written = [...warn.mock.calls, ...error.mock.calls].map((call) => String(call[0]));
      expect(written).toHaveLength(1);
      expect(JSON.parse(defined(written[0]))).toMatchObject({
        level: "warn",
        "event.name": "request_failed",
        message: "Busy",
        "http.route": "/api/clip",
        "http.response.status_code": status,
        "error.type": type,
        "request.id": "req-3",
      });
    },
  );
});
