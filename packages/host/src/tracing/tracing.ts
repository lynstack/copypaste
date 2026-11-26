import type { TraceSamplerName, TracingSettings } from "@copypaste/config/define";
import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import {
  defaultResource,
  detectResources,
  resourceAttributesEnvDetector,
  resourceFromAttributes,
} from "@opentelemetry/resources";
import {
  AlwaysOffSampler,
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  TracerProvider,
  type Sampler,
  type SpanExporter,
} from "@opentelemetry/sdk-trace";
import type { ShellConfig } from "../config";
import { redactSpans } from "../instrumentation";

/** Each sampler `OTEL_TRACES_SAMPLER` names, as OpenTelemetry's SDKs make it. */
export const SAMPLERS: Record<TraceSamplerName, (ratio: number) => Sampler> = {
  always_on: () => new AlwaysOnSampler(),
  always_off: () => new AlwaysOffSampler(),
  traceidratio: (ratio) => new TraceIdRatioBasedSampler(ratio),
  parentbased_always_on: () => new ParentBasedSampler({ root: new AlwaysOnSampler() }),
  parentbased_always_off: () => new ParentBasedSampler({ root: new AlwaysOffSampler() }),
  parentbased_traceidratio: (ratio) =>
    new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(ratio) }),
};

/**
 * Registers a tracing SDK as `settings` say: spans kept by its sampler, sent in batches through
 * `redactSpans` to `exporter` (OTLP over HTTP to `settings.url`, its headers and the rest as
 * OpenTelemetry's variables set them), named by the logs' `serviceName` over
 * `OTEL_RESOURCE_ATTRIBUTES`. The framework's and the packages' spans go to it.
 */
export function startTracing(
  settings: TracingSettings,
  serviceName: string,
  exporter: SpanExporter = new OTLPTraceExporter({ url: settings.url }),
): TracerProvider {
  const provider = new TracerProvider({
    resource: defaultResource()
      .merge(detectResources({ detectors: [resourceAttributesEnvDetector] }))
      .merge(resourceFromAttributes({ "service.name": serviceName })),
    sampler: SAMPLERS[settings.sampler](settings.ratio),
    spanProcessors: [new BatchSpanProcessor({ exporter: redactSpans(exporter) })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  return provider;
}

/** What tracing reads of the app's config (`CopypasteConfig`'s), and the log it writes to. */
export type TracingConfig = {
  /** How the server's traces are kept; null when it makes none. Throws for a malformed one. */
  tracing: () => TracingSettings | null;
  log: () => { serviceName: string };
};

/**
 * Starts tracing when `config` asks for it (an OTLP endpoint set), answering its provider; null
 * when it doesn't, or its settings are malformed, which is logged to `log`
 * (`tracing_config_error`): the server then runs untraced.
 */
export function startConfiguredTracing(
  config: TracingConfig,
  log: ShellConfig["log"],
): TracerProvider | null {
  let settings: TracingSettings | null;
  try {
    settings = config.tracing();
  } catch (error) {
    log("tracing_config_error", { error });
    return null;
  }
  return settings === null ? null : startTracing(settings, config.log().serviceName);
}
