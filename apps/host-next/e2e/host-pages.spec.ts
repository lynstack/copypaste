import { APP_ROUTES } from "@copypaste/core/paths";
import { BASE_PATH, sitePath } from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";

// The host's own pages and API beside the app's (app/(host)), as a host that embeds it has them.

const HOST_PAGE = /<main data-owner="host">/;

test("leaves the host's pages and API to the host, beside the app's", async ({ request }) => {
  test.skip(BASE_PATH === "", "at the root, every page path is a clip's");
  for (const path of ["/about", "/en/about", "/vi"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toMatch(HOST_PAGE);
  }
  // The app's API's paths at the host's root are the host's when the app is mounted elsewhere.
  const api = await request.get("/api/clip");
  expect(api.status()).toBe(404);
  expect(await api.json()).toEqual({ owner: "host" });
});

test("leaves the host's API to the host past the app's own routes", async ({ request }) => {
  const host = await request.get("/api/other");
  expect(host.status()).toBe(404);
  expect(await host.json()).toEqual({ owner: "host" });
  const settings = await request.get(sitePath("/api/settings"));
  expect(settings.status()).toBe(200);
  expect(await settings.json()).toHaveProperty("limits");
});

test("answers a request for the app's routes' folder with a 404", async ({ request }) => {
  for (const path of [`${APP_ROUTES}/en`, `${APP_ROUTES}/api/settings`]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).toBe("Not found");
  }
});
