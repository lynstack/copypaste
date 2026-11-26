import { describe, expect, it, vi } from "vitest";
import { defineCopypasteConfig } from "./copypaste-config.ts";
import { TRACE_SAMPLERS } from "./tracing-settings.ts";
import { HOST_SOURCES } from "../test/host-sources.ts";

const appConfig = defineCopypasteConfig(HOST_SOURCES);

const VARIABLES = [
  "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
  "OTEL_EXPORTER_OTLP_ENDPOINT",
  "OTEL_SDK_DISABLED",
  "OTEL_TRACES_SAMPLER",
  "OTEL_TRACES_SAMPLER_ARG",
] as const;

/** Tracing's variables as `set` gives them, every other one unset. */
function stubTracing(set: Partial<Record<(typeof VARIABLES)[number], string>>) {
  for (const name of VARIABLES) vi.stubEnv(name, set[name] ?? "");
}

const COLLECTOR = "http://collector:4318";

describe("the tracing settings", () => {
  it.each([
    { case: "no endpoint is set", set: {}, settings: null },
    {
      case: "only the traces' endpoint is set",
      set: { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${COLLECTOR}/traces` },
      settings: { url: `${COLLECTOR}/traces`, sampler: "parentbased_always_on", ratio: 1 },
    },
    {
      case: "only the endpoint of every signal is set",
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR },
      settings: { url: `${COLLECTOR}/v1/traces`, sampler: "parentbased_always_on", ratio: 1 },
    },
    {
      case: "the endpoint of every signal, with a path and a trailing slash",
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: `${COLLECTOR}/otlp/` },
      settings: { url: `${COLLECTOR}/otlp/v1/traces`, sampler: "parentbased_always_on", ratio: 1 },
    },
    {
      case: "both endpoints, the traces' own first",
      set: {
        OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://traces:4318/in",
      },
      settings: { url: "http://traces:4318/in", sampler: "parentbased_always_on", ratio: 1 },
    },
    {
      case: "the SDK is turned off, in any case",
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR, OTEL_SDK_DISABLED: "TRUE" },
      settings: null,
    },
    {
      case: "the SDK is turned off by anything but true",
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR, OTEL_SDK_DISABLED: "no" },
      settings: { url: `${COLLECTOR}/v1/traces`, sampler: "parentbased_always_on", ratio: 1 },
    },
    {
      case: "a ratio sampler is named with its ratio",
      set: {
        OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR,
        OTEL_TRACES_SAMPLER: "parentbased_traceidratio",
        OTEL_TRACES_SAMPLER_ARG: "0.25",
      },
      settings: { url: `${COLLECTOR}/v1/traces`, sampler: "parentbased_traceidratio", ratio: 0.25 },
    },
  ])("reads $case", ({ set, settings }) => {
    stubTracing(set);
    expect(appConfig.tracing()).toEqual(settings);
  });

  it.each(TRACE_SAMPLERS)("takes the sampler %s", (sampler) => {
    stubTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR, OTEL_TRACES_SAMPLER: sampler });
    expect(appConfig.tracing()).toEqual({ url: `${COLLECTOR}/v1/traces`, sampler, ratio: 1 });
  });

  it.each([
    {
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: "collector:4318" },
      error: "OTEL_EXPORTER_OTLP_ENDPOINT must be an http or https URL",
    },
    {
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: "not a url" },
      error: "OTEL_EXPORTER_OTLP_ENDPOINT must be a URL, e.g. http://localhost:4318",
    },
    {
      set: { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "ftp://traces" },
      error: "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT must be an http or https URL",
    },
    {
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR, OTEL_TRACES_SAMPLER: "sometimes" },
      error: `OTEL_TRACES_SAMPLER must be one of ${TRACE_SAMPLERS.join(", ")}`,
    },
    ...["1.5", "-0.1", "half"].map((ratio) => ({
      set: { OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR, OTEL_TRACES_SAMPLER_ARG: ratio },
      error: "OTEL_TRACES_SAMPLER_ARG must be a number from 0 to 1",
    })),
  ])("refuses $set", ({ set, error }) => {
    stubTracing(set);
    expect(() => appConfig.tracing()).toThrow(error);
  });

  it("is off for a host whose config names no tracing", () => {
    stubTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTOR });
    const { tracing: _tracing, ...untraced } = HOST_SOURCES;
    expect(defineCopypasteConfig(untraced).tracing()).toBeNull();
  });
});
