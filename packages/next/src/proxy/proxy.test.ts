import { UNLOCKED_ENDPOINTS } from "@copypaste/host/proxy";
import { describeProxy, FILES, PASSWORD, shellConfig, siteRequest } from "@copypaste/host/testing";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { createProxy } from "./proxy";

describeProxy({
  name: "Next.js",
  make: (config) => {
    const proxy = createProxy(config);
    return (request) => proxy(new NextRequest(request));
  },
  // Next.js's own marks of a request let through, and of the headers it forwards to the app.
  passedThrough: (response) => response.headers.get("x-middleware-next") === "1",
  forwardedId: (response) => response.headers.get("x-middleware-request-x-request-id"),
});

const request = (path: string) => new NextRequest(siteRequest(path));

describe("the proxy combined with the host's own", () => {
  const hostProxy = vi.fn(async (asked: NextRequest) =>
    Response.json({ host: asked.nextUrl.pathname }, { status: 299 }),
  );
  const combined = createProxy(
    shellConfig({ files: [FILES], password: PASSWORD, client: { basePath: "/paste" } }),
    { host: hostProxy },
  );

  it.each(["/about", "/api/auth", "/_next/static/chunks/app.js"])(
    "hands the host's %s to the host's proxy, whose answer is the request's",
    async (path) => {
      const response = await combined(request(path));
      expect(response.status).toBe(299);
      expect(await response.json()).toEqual({ host: path });
      expect(hostProxy).toHaveBeenCalledOnce();
    },
  );

  it.each(["/paste/clip", "/copypaste-app/en", ...UNLOCKED_ENDPOINTS])(
    "keeps %s, the app's, from the host's proxy",
    async (path) => {
      const response = await combined(request(path));
      expect(response.status).not.toBe(299);
      expect(hostProxy).not.toHaveBeenCalled();
    },
  );
});
