import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { clipLink } from "@copypaste/e2e/clip-page";
import {
  BASE_PATH,
  e2eSite,
  LOCKED_SITE_PASSWORD,
  sitePath,
  HOST_DIR,
} from "@copypaste/e2e/servers";
import { expect, test } from "@copypaste/e2e/test";
import { type Page } from "@playwright/test";
import { LOCKED_PORT } from "./locked-site";

// The same build as the other tests, served with SITE_PASSWORD set.
const LOCKED = `http://localhost:${LOCKED_PORT}`;
// The output of the build under test that Next.js serves below `/_next/static/`.
const STATIC_FILES = path.join(HOST_DIR, ".next/static");
// The settings read at build whose values no script file may hold, each set on one stack or both.
const BUILT_SETTINGS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_REALTIME_URL",
];
const passwordField = (page: Page) => page.getByLabel("Password", { exact: true });

test("shows only the password page, which loads nothing of the app", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(new URL(request.url()).pathname));
  const response = await page.goto(`${LOCKED}${sitePath("/")}`);

  expect(response?.status()).toBe(401);
  await expect(page).toHaveTitle("Password required");
  await expect(passwordField(page)).toBeFocused();
  expect(loaded).toEqual([sitePath("/")]);
  const source = (await response?.text()) ?? "";
  expect(source).not.toMatch(/<script|_next|CopyPaste/i);

  const api = await page.request.get(`${LOCKED}${sitePath("/api/clip")}`);
  expect(api.status()).toBe(401);
});

test("says a wrong password was wrong, then opens the clip address asked for, its fragment kept", async ({
  page,
}) => {
  const name = `lock-${crypto.randomUUID().slice(0, 13)}`;
  await page.goto(`${LOCKED}${clipLink(name)}`);

  await passwordField(page).fill("not the password");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong password. Check it and try again.");

  await passwordField(page).fill(LOCKED_SITE_PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page).toHaveURL(`${LOCKED}${clipLink(name)}`);
  await expect(page.getByRole("textbox", { name: "Clip content" })).toBeVisible();
});

// Next.js's files are below the base path (`assetPrefix`), where the unlock cookie reaches them.
test("locks the app's script and style files, which the open server serves", async ({
  request,
}) => {
  const html = await (await request.get(sitePath("/"))).text();
  const assets = [...html.matchAll(/[^"'\s]*\/_next\/static\/[^"'\s]+\.(?:js|css)/g)].map(
    ([asset]) => asset,
  );
  expect(assets).not.toEqual([]);
  for (const asset of new Set(assets)) {
    expect(asset.startsWith(`${BASE_PATH}/_next/static/`), asset).toBe(true);
    expect((await request.get(asset)).status()).toBe(200);
    expect((await request.get(`${LOCKED}${asset}`)).status()).toBe(401);
  }
});

// Next.js serves its files at the host's root too, where the lock doesn't reach: they hold no
// setting but the base path, which the server's code holds alone (`writtenAtBuild`).
test("writes none of the build's settings but its base path into the script files", () => {
  const env: Record<string, string> = e2eSite(LOCKED_PORT).env;
  const settings = BUILT_SETTINGS.flatMap((name): [string, string][] => {
    const value = env[name];
    return value ? [[name, value]] : [];
  });
  expect(settings).not.toEqual([]);
  const scripts = readdirSync(STATIC_FILES, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".js"),
  );
  expect(scripts).not.toEqual([]);
  for (const file of scripts) {
    const code = readFileSync(path.join(STATIC_FILES, file), "utf8");
    for (const [name, value] of settings) {
      expect(code.includes(value), `${file} holds ${name}`).toBe(false);
    }
  }
});
