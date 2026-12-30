import { vi } from "vitest";
// The fakes ask the clip's own rules (`canDo`), so the entity loads first: loaded from inside the
// fake API's factory, it would take the real API, the faked one not being ready.
import "#/entities/clip";

// Loads the ClipEditor tests' fakes in place of these modules. A test imports it first, so the
// mocks register before anything loads the real ones.
vi.mock("#/shared/crypto", async (importOriginal) =>
  (await import("./fake-crypto")).fakeCrypto(await importOriginal()),
);
vi.mock("#/shared/api", async (importOriginal) =>
  (await import("./fake-api")).fakeApi(await importOriginal()),
);
vi.mock("#/shared/realtime", async (importOriginal) =>
  (await import("./fake-realtime")).fakeRealtime(await importOriginal()),
);
vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);
vi.mock("@copypaste/ui/notices", async () => ({
  Notices: (await import("./fake-notices")).FakeNotices,
}));
