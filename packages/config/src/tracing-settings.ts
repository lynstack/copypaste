import * as v from "valibot";
import { optional, readSettings, type Rule } from "./read-settings.ts";
import type { Source } from "./source.ts";

/**
 * The samplers OpenTelemetry's `OTEL_TRACES_SAMPLER` names; the first is its default. A
 * `traceidratio` one keeps the share of traces its ratio says.
 */
export const TRACE_SAMPLERS = [
  "parentbased_always_on",
  "parentbased_always_off",
  "parentbased_traceidratio",
  "always_on",
  "always_off",
  "traceidratio",
] as const;
export type TraceSamplerName = (typeof TRACE_SAMPLERS)[number];

/** Where tracing's settings come from, named as OpenTelemetry's variables name them. */
export type TracingSources = {
  /** The OTLP/HTTP endpoint of every signal, which spans go to below, at `/v1/traces`. */
  endpoint: Source;
  /** The URL spans go to, whole, taken before `endpoint`. Both unset, no span is made. */
  tracesEndpoint: Source;
  /** `true` turns tracing off, the endpoint set or not. */
  disabled: Source;
  sampler: Source;
  /** A `traceidratio` sampler's ratio, from 0 to 1; unset, 1. */
  samplerRatio: Source;
};

/** Where spans are sent and which are kept, once tracing is on. */
export type TracingSettings = { url: string; sampler: TraceSamplerName; ratio: number };

/** Where spans go below an endpoint of every signal, as OpenTelemetry's exporters append it. */
const tracesBelow = (endpoint: string) =>
  `${endpoint.endsWith("/") ? endpoint : `${endpoint}/`}v1/traces`;

const Endpoint: Rule<string> = v.pipe(
  v.string(),
  v.url("must be a URL, e.g. http://localhost:4318"),
  v.check((url) => /^https?:/.test(url), "must be an http or https URL"),
);

// As OpenTelemetry reads a boolean variable: "true" in any case is true, anything else false.
const Flag: Rule<boolean> = v.pipe(
  v.string(),
  v.transform((value) => value.toLowerCase() === "true"),
);

const Sampler: Rule<TraceSamplerName> = v.pipe(
  v.string(),
  v.picklist(TRACE_SAMPLERS, `must be one of ${TRACE_SAMPLERS.join(", ")}`),
);

const Ratio: Rule<number> = v.pipe(
  v.string(),
  v.transform(Number),
  // NaN, from text that isn't a number, fails both bounds.
  v.minValue(0, "must be a number from 0 to 1"),
  v.maxValue(1, "must be a number from 0 to 1"),
);

/**
 * Tracing's settings, each unset taking OpenTelemetry's default, the URL as OpenTelemetry's
 * exporters make it of the two endpoints; null when tracing is off (no endpoint, or turned
 * off). Throws for a malformed one.
 */
export function readTracing(sources: TracingSources): TracingSettings | null {
  const values = readSettings({
    endpoint: optional(sources.endpoint, Endpoint),
    tracesEndpoint: optional(sources.tracesEndpoint, Endpoint),
    disabled: optional(sources.disabled, Flag),
    sampler: optional(sources.sampler, Sampler),
    ratio: optional(sources.samplerRatio, Ratio),
  });
  const url =
    values.tracesEndpoint ?? (values.endpoint === null ? null : tracesBelow(values.endpoint));
  if (url === null || values.disabled === true) return null;
  return { url, sampler: values.sampler ?? TRACE_SAMPLERS[0], ratio: values.ratio ?? 1 };
}
