import * as v from "valibot";

/** The realtime servers live sync can use, by `NEXT_PUBLIC_REALTIME_DRIVER`. */
export const REALTIME_DRIVERS = ["supabase", "copypaste"] as const;
export type RealtimeDriverName = (typeof REALTIME_DRIVERS)[number];

/** The driver when `NEXT_PUBLIC_REALTIME_DRIVER` is unset. */
export const DEFAULT_REALTIME_DRIVER: RealtimeDriverName = "supabase";

/** The realtime server live sync goes through, by its driver's name. */
export const RealtimeDriver = v.pipe(
  v.string(),
  v.picklist(REALTIME_DRIVERS, `must be one of ${REALTIME_DRIVERS.join(", ")}`),
);
