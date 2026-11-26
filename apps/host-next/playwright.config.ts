import { e2eSite, lockedServer } from "@copypaste/e2e/servers";
import { defineConfig, devices } from "@playwright/test";
import { LOCKED_PORT } from "./e2e/locked-site";
import { tracedServers } from "./e2e/traced-site";

const PORT = 27130;

/** The build on the local stack `E2E_STACK` names, as every suite runs against it. */
const site = e2eSite(PORT);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: site.baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], colorScheme: "light" } },
    { name: "phone", use: { ...devices["Pixel 7"], colorScheme: "dark" } },
  ],
  // The production build on the stack, then the same build again behind the site password, and
  // again tracing to a stand-in collector (servers start in order, so the build is done by then).
  webServer: [...site.servers, lockedServer(site, LOCKED_PORT), ...tracedServers(site)],
});
