import { expect, it, vi } from "vitest";

// In a file of its own: a module registry where realtime-js is not yet loaded, its loading counted.
const realtime = vi.hoisted(() => ({ loads: 0 }));
vi.mock("@supabase/realtime-js", () => {
  realtime.loads++;
  return {};
});

const { supabaseRealtimeClient } = await import("./client.ts");

it("starts loading realtime-js when asked to preload, before any connection", async () => {
  expect(realtime.loads).toBe(0);
  supabaseRealtimeClient.preload();
  await vi.dynamicImportSettled();
  expect(realtime.loads).toBe(1);
});
