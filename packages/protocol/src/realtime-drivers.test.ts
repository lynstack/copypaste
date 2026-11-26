import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { DEFAULT_REALTIME_DRIVER, REALTIME_DRIVERS, RealtimeDriver } from "./realtime-drivers.ts";

describe("RealtimeDriver", () => {
  it("reads a driver's name, refusing a name with none", () => {
    expect(v.parse(RealtimeDriver, "copypaste")).toBe("copypaste");
    const refused = v.safeParse(RealtimeDriver, "pusher");
    expect(refused.issues?.map((issue) => issue.message)).toEqual([
      "must be one of supabase, copypaste",
    ]);
  });

  it("defaults to a driver it reads", () => {
    expect(REALTIME_DRIVERS).toContain(DEFAULT_REALTIME_DRIVER);
  });
});
