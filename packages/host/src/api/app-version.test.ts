import { describe, expect, it } from "vitest";
import { createAppVersion } from "./app-version";
import type { SiteConfig } from "../config";
import { RELEASE } from "../release";

const site = (deploymentId: string | null): SiteConfig => ({
  site: { url: () => new URL("https://copy.example"), deploymentId: () => deploymentId },
  client: () => ({ basePath: "" }),
});

describe("GET /api/version", () => {
  it.each([
    ["the deployment this build is", "dpl_123", { version: "dpl_123", release: RELEASE }],
    ["null with no deployment", null, { version: null, release: RELEASE }],
  ])("answers %s", async (_case, deploymentId, answer) => {
    const response = createAppVersion(site(deploymentId))();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(answer);
  });
});
