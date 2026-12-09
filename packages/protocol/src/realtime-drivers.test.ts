import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  NO_LIVE_SYNC,
  REALTIME_CHOICES,
  REALTIME_DRIVERS,
  RealtimeChoice,
} from "./realtime-drivers.ts";

describe("RealtimeChoice", () => {
  it.each(REALTIME_CHOICES)("reads %s", (choice) => {
    expect(v.parse(RealtimeChoice, choice)).toBe(choice);
  });

  it("refuses a name that is neither a driver's nor no live sync's, listing both", () => {
    const refused = v.safeParse(RealtimeChoice, "pusher");
    expect(refused.issues?.map((issue) => issue.message)).toEqual([
      "must be one of supabase, copypaste, none",
    ]);
  });

  it("names no live sync beside every driver, none of which takes its name", () => {
    expect(REALTIME_CHOICES).toEqual([...REALTIME_DRIVERS, NO_LIVE_SYNC]);
    expect(REALTIME_DRIVERS).not.toContain(NO_LIVE_SYNC);
  });
});
