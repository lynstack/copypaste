import { APP_FILES } from "@copypaste/host/app-files";
import { shellConfig } from "@copypaste/host/testing";
import { describe, expect, it } from "vitest";
import { createAppFiles } from "./create-app-files";

const route = createAppFiles(shellConfig({ client: { basePath: "/paste" } }));

const get = (file: string) =>
  route.GET(new Request("https://copy.example"), { params: Promise.resolve({ file }) });

describe("the app files' route", () => {
  it("prerenders each of the app's files", () => {
    expect(route.generateStaticParams()).toEqual(APP_FILES.map((file) => ({ file })));
    expect(route.generateStaticParams()).toHaveLength(8);
  });

  it("serves the file its params name, on the config given", async () => {
    const manifest = await get("manifest.webmanifest");
    expect(manifest.headers.get("content-type")).toBe("application/manifest+json");
    expect(await manifest.json()).toMatchObject({ start_url: "/paste" });
    expect((await get("icon-192.png")).headers.get("content-type")).toBe("image/png");
    expect((await get("robots.txt")).headers.get("content-type")).toBe("text/plain");
    expect((await get("download-worker.js")).headers.get("content-type")).toBe("text/javascript");
    expect((await get("share-worker.js")).headers.get("content-type")).toBe("text/javascript");
    expect((await get("humans.txt")).status).toBe(404);
  });
});
