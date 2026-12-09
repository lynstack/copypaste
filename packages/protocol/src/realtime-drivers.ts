import * as v from "valibot";

/** The realtime servers live sync can use, by `NEXT_PUBLIC_REALTIME_DRIVER`. */
export const REALTIME_DRIVERS = ["supabase", "copypaste"] as const;
export type RealtimeDriverName = (typeof REALTIME_DRIVERS)[number];

/**
 * What `NEXT_PUBLIC_REALTIME_DRIVER` says of a host that runs without live sync, and what it
 * means unset: the host reaches no realtime server, grants no channel and announces nothing, and
 * its pages never try to join. A host that runs live sync names its driver.
 */
export const NO_LIVE_SYNC = "none";

/** What `NEXT_PUBLIC_REALTIME_DRIVER` may say: a realtime server's driver, or `NO_LIVE_SYNC`. */
export const REALTIME_CHOICES = [...REALTIME_DRIVERS, NO_LIVE_SYNC] as const;
export type RealtimeChoice = (typeof REALTIME_CHOICES)[number];

/** What carries live sync, as `NEXT_PUBLIC_REALTIME_DRIVER` names it (`REALTIME_CHOICES`). */
export const RealtimeChoice = v.pipe(
  v.string(),
  v.picklist(REALTIME_CHOICES, `must be one of ${REALTIME_CHOICES.join(", ")}`),
);
