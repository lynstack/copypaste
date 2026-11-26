import { vi } from "vitest";
import type * as SharedNavigation from "#/shared/navigation";

/**
 * `#/shared/navigation` with a router that records and goes nowhere, for tests of a page that
 * moves to another path: jsdom can't load one. Each test file mocks it with this.
 */
export async function navigationDouble(
  importOriginal: () => Promise<typeof SharedNavigation>,
): Promise<typeof SharedNavigation> {
  const router = { push: vi.fn(), prefetch: vi.fn() };
  return { ...(await importOriginal()), useRouter: () => router };
}
