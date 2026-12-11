import type { AppConfig } from "@copypaste/host/config";
import { testLog } from "@copypaste/host/testing";
import { describe, expect, it, vi } from "vitest";
import { apiDeps, createNextApi } from "./next-api";

const nextServer = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/server", async (actual) => ({
  ...(await actual<object>()),
  connection: nextServer.connection,
}));

const config = {
  client: () => ({ basePath: "" }),
  log: testLog,
  api: { db: () => ({}), storage: () => ({}), liveSync: () => null, cronSecret: () => "s3cret" },
} as unknown as AppConfig;

describe("the API's dependencies on the app's config", () => {
  it("logs the API's events through the app's log", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const done = {
      expiredClips: 1,
      forgottenObjects: 2,
      failedObjects: 0,
      pendingObjects: 0,
      durationMs: 3,
      databaseBytes: 4,
      fileStorageBytes: 5,
    };
    apiDeps(config).log("cleanup", done);
    expect(JSON.parse(String(info.mock.calls[0]?.[0]))).toMatchObject({
      "event.name": "cleanup",
      "cleanup.forgotten_objects": 2,
    });
  });

  it("takes the rest from the config as it is", () => {
    const deps = apiDeps(config);
    expect(deps.cronSecret).toBe(config.api.cronSecret);
    expect(deps.liveSync).toBe(config.api.liveSync);
    expect(deps.storage).toBe(config.api.storage);
  });
});

describe("createNextApi", () => {
  it("serves the API's routes once Next.js has a request to answer", async () => {
    const handle = createNextApi(config);
    const response = await handle(
      new Request("https://copy.example/api/clip", { method: "OPTIONS" }),
    );
    expect(nextServer.connection).toHaveBeenCalledOnce();
    expect(response.status).toBe(204);
    expect(response.headers.get("allow")).toBe("GET, PUT, DELETE, HEAD, OPTIONS");
  });

  it("lets Next.js's stop of a prerender through, rather than answering it as an error", async () => {
    const stop = new Error("prerender stopped");
    nextServer.connection.mockRejectedValueOnce(stop);
    const handle = createNextApi(config);
    await expect(handle(new Request("https://copy.example/api/clip"))).rejects.toBe(stop);
  });

  it("serves the API below the path the app is mounted under, and nowhere else", async () => {
    const mounted = createNextApi({ ...config, client: () => ({ basePath: "/paste" }) });
    const options = (path: string) =>
      mounted(new Request(`https://copy.example${path}`, { method: "OPTIONS" }));
    expect((await options("/paste/api/clip")).status).toBe(204);
    expect((await options("/api/clip")).status).toBe(404);
  });
});
