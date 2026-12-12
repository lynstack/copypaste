import { defineConfig } from "@playwright/test";
import { e2eSite } from "./src/servers.ts";

const PORT = 27135;

/** The production build on the local stack, as the end-to-end suite runs it. */
const site = e2eSite(PORT);

// Takes the app's screenshots (`pnpm screenshots`), one test per scene, one at a time
// so a scene's live devices don't share the machine with another's.
export default defineConfig({
  testDir: "screenshots",
  workers: 1,
  reporter: "list",
  use: { baseURL: site.baseURL },
  webServer: site.servers,
});
