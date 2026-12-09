import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

/**
 * Playwright's `test`, which also closes every browser context a test opened itself
 * (`browser.newContext()`, `otherDevice`) once the test ends. Playwright closes only its own
 * `context`: another, left open, keeps its pages and their live connections in the worker's
 * browser under every test that follows.
 */
export const test = base.extend<{ closesItsContexts: void }>({
  closesItsContexts: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});
