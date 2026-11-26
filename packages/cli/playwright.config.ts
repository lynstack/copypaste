import { e2eSite, lockedServer } from "@copypaste/e2e/servers";
import { defineConfig, devices } from "@playwright/test";
import { LOCKED_PORT } from "./e2e/locked-site.ts";

/** Apart from the reference host's suite, so both may run one after the other with no clash. */
const PORT = 27140;

/** The host's build on the local stack `E2E_STACK` names, which the CLI talks to. */
const site = e2eSite(PORT);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: site.baseURL, trace: "retain-on-failure" },
  // The CLI's peer is a page on a desktop browser: what it shows of what the CLI wrote.
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], colorScheme: "light" } }],
  // The build, then the same build again behind the site password.
  webServer: [...site.servers, lockedServer(site, LOCKED_PORT)],
});
