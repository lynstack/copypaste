import { describe, expect, it } from "vitest";
import { FILES, PASSWORD, SITE, proxies, type ProxyUnderTest } from "./harness";
import { shellConfig } from "../shell-config";

/** A share the share worker didn't take: sent to the home page, its body never read. */
export function describeShareTarget(adapter: ProxyUnderTest): void {
  const { open, locked } = proxies(adapter);

  /** A share's post to `path`, whose body fails the test if anything reads it. */
  function sharePost(path: string) {
    const body = new ReadableStream({
      pull() {
        throw new Error("The share's body was read");
      },
    });
    return new Request(`${SITE}${path}`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body,
      duplex: "half",
    } as RequestInit);
  }

  describe("the proxy of a share no share worker took", () => {
    it.each([
      ["an open site", () => open],
      ["a locked site", () => locked],
    ])("on %s, sends the browser home saying it failed, unread", async (_, proxy) => {
      for (const path of ["/clip-share/", "/clip-share", "/clip-share/x"]) {
        const response = await proxy()(sharePost(path));
        expect(response.status, path).toBe(303);
        expect(response.headers.get("location"), path).toBe(`${SITE}/?share_error=failed`);
        expect(response.headers.get("x-request-id"), path).not.toBeNull();
      }
    });

    it("sends it to the home page below the base path", async () => {
      const mounted = adapter.make(
        shellConfig({ files: [FILES], password: PASSWORD, client: { basePath: "/paste" } }),
      );
      const response = await mounted(sharePost("/paste/clip-share/"));
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`${SITE}/paste?share_error=failed`);
      expect(adapter.passedThrough(await mounted(sharePost("/clip-share/")))).toBe(true);
    });

    it("leaves a path that only starts like the folder to the app", async () => {
      const response = await open(sharePost("/clip-shared"));
      expect(adapter.passedThrough(response)).toBe(true);
    });
  });
}
