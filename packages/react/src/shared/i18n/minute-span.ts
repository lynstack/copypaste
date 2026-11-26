export type SpanUnit = "day" | "hour" | "minute";

/** A whole number of minutes in its largest whole unit: 1440 → 1 day, 90 → 90 minutes. */
export function minuteSpan(minutes: number): { count: number; unit: SpanUnit } {
  if (minutes % 1440 === 0) return { count: minutes / 1440, unit: "day" };
  if (minutes % 60 === 0) return { count: minutes / 60, unit: "hour" };
  return { count: minutes, unit: "minute" };
}
