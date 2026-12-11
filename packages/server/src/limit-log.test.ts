import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { budgetOf, readBudgetOf, uploadBudgetOf, wholeSaveBudgetOf } from "./address-budget.ts";
import { handle, refused } from "./http.ts";
import { LIMIT_LOG_EVERY_MS } from "./limit-log.ts";
import type { ServerDeps } from "./server-deps.ts";
import { testDeps } from "./test/test-deps.ts";

const HEADER = "x-forwarded-for";
const ADDRESS = "203.0.113.7";

let warned: MockInstance<Console["warn"]>;
beforeEach(() => {
  vi.useFakeTimers();
  warned = vi.spyOn(console, "warn").mockImplementation(() => {});
});

const lines = () => warned.mock.calls.map(([line]) => JSON.parse(String(line)));

/** Runs a route on `deps` that refuses a save of `secret-name` from `ADDRESS` as `code`. */
const refuse = (deps: ServerDeps, code: Parameters<typeof refused>[0]) =>
  handle(async () => {
    throw refused(code);
  })(deps)(
    new Request("http://x/api/clip", {
      method: "PUT",
      headers: { [CLIP_NAME_HEADER]: "secret-name", [HEADER]: ADDRESS, "x-request-id": "req-1" },
    }),
    { params: Promise.resolve({}), route: "/api/clip" },
  );

describe("a refusal at a limit", () => {
  it.each([
    "siteFull",
    "storageFull",
    "addressBudgetSpent",
    "addressReadsSpent",
    "siteReadsSpent",
  ] as const)("logs %s, without the clip's name or the address", async (code) => {
    expect((await refuse(testDeps(), code)).status).toBe(409);
    expect(lines()).toEqual([
      {
        timestamp: expect.any(String),
        level: "warn",
        message: "A limit on an address or on the site refused a request",
        "event.name": "limit_refused",
        "service.name": "copypaste-test",
        "http.request.method": "PUT",
        "http.route": "/api/clip",
        "request.id": "req-1",
        "error.type": code,
        "limits.refused_requests": 1,
      },
    ]);
  });

  it("logs no refusal that only one clip's own state or limits give", async () => {
    const deps = testDeps();
    for (const code of ["stale", "filesFull", "notFound"] as const) await refuse(deps, code);
    expect(warned).not.toHaveBeenCalled();
  });

  it("logs each code at most once a minute, with how many it stands for", async () => {
    const deps = testDeps();
    for (let i = 0; i < 3; i++) await refuse(deps, "addressBudgetSpent");
    await refuse(deps, "siteFull");
    vi.advanceTimersByTime(LIMIT_LOG_EVERY_MS - 1);
    await refuse(deps, "addressBudgetSpent");
    vi.advanceTimersByTime(1);
    await refuse(deps, "addressBudgetSpent");
    vi.advanceTimersByTime(LIMIT_LOG_EVERY_MS);
    await refuse(deps, "addressBudgetSpent");
    expect(lines().map((line) => [line["error.type"], line["limits.refused_requests"]])).toEqual([
      ["addressBudgetSpent", 1],
      ["siteFull", 1],
      ["addressBudgetSpent", 4],
      ["addressBudgetSpent", 1],
    ]);
  });
});

describe("a request with no address in the header the host names", () => {
  const holding = () =>
    testDeps({
      addressBudgets: () => ({
        header: HEADER,
        dailyFileBytes: 1,
        dailyClipBytes: 1,
        dailyRewriteBytes: 1,
        dailyReadBytes: 1,
        siteDailyReadBytes: null,
      }),
    });
  const from = (headers: Record<string, string>) => new Request("http://x/api/clip", { headers });

  it.each([
    ["a write", budgetOf],
    ["a save of the whole text", wholeSaveBudgetOf],
    ["an upload", uploadBudgetOf],
    ["a read", readBudgetOf],
  ])("is logged for %s at most once a minute, by the header's name", (_case, budget) => {
    const deps = holding();
    budget(deps, from({}));
    budget(deps, from({ [HEADER]: "unknown" }));
    vi.advanceTimersByTime(LIMIT_LOG_EVERY_MS);
    budget(deps, from({}));
    const line = {
      level: "warn",
      "event.name": "client_address_unknown",
      message: "A request held no client address in the header CLIENT_ADDRESS_HEADER names",
      "limits.address_header": HEADER,
    };
    expect(lines()).toEqual([expect.objectContaining(line), expect.objectContaining(line)]);
  });

  it("is not logged once it holds one, nor on a host that names no header", () => {
    budgetOf(holding(), from({ [HEADER]: ADDRESS }));
    budgetOf(testDeps(), from({}));
    expect(warned).not.toHaveBeenCalled();
  });

  it("is not logged for a request no amount set holds its address to", () => {
    const filesAlone = testDeps({
      addressBudgets: () => ({
        header: HEADER,
        dailyFileBytes: 1,
        dailyClipBytes: null,
        dailyRewriteBytes: null,
        dailyReadBytes: null,
        siteDailyReadBytes: null,
      }),
    });
    for (const budget of [budgetOf, wholeSaveBudgetOf, readBudgetOf]) {
      expect(budget(filesAlone, from({}))).toBeNull();
    }
    expect(warned).not.toHaveBeenCalled();
    uploadBudgetOf(filesAlone, from({}));
    expect(warned).toHaveBeenCalledTimes(1);
  });
});
