import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { consoleSpies, expectOneLine } from "@copypaste/logger/testing";
import { defined } from "@copypaste/vitest-config";
import { context, propagation, trace } from "@opentelemetry/api";
import { InMemorySpanExporter, type TracerProvider } from "@opentelemetry/sdk-trace";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLERS, startConfiguredTracing, startTracing, type TracingConfig } from "./tracing";
import { testLog } from "../testing/test-log";

beforeEach(() => {
  for (const name of [
    "OTEL_EXPORTER_OTLP_ENDPOINT",
    "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
    "OTEL_SDK_DISABLED",
    "OTEL_TRACES_SAMPLER",
    "OTEL_TRACES_SAMPLER_ARG",
    "OTEL_RESOURCE_ATTRIBUTES",
    "OTEL_SERVICE_NAME",
  ]) {
    vi.stubEnv(name, "");
  }
});

/** Runs `run` on what `start` registers, unregistering all of it after. */
async function withTracing<T>(
  start: () => TracerProvider | null,
  run: (provider: TracerProvider | null) => Promise<T> | T,
): Promise<T> {
  const provider = start();
  try {
    return await run(provider);
  } finally {
    await provider?.shutdown();
    trace.disable();
    context.disable();
    propagation.disable();
  }
}

const COLLECTOR = "http://localhost:4318/v1/traces";

/** Whether a span made now would be recorded: a tracing SDK is registered and keeps it. */
const recording = () => trace.getTracer("test").startSpan("probe").isRecording();

describe("startTracing", () => {
  it("sends each span through redactSpans, named by the service and the resource's variable", async () => {
    vi.stubEnv("OTEL_RESOURCE_ATTRIBUTES", "deployment.environment.name=test,service.name=other");
    const exporter = new InMemorySpanExporter();
    const settings = { url: COLLECTOR, sampler: "parentbased_always_on", ratio: 1 } as const;
    const [span] = await withTracing(
      () => startTracing(settings, "copypaste-test", exporter),
      async (provider) => {
        trace.getTracer("test").startActiveSpan("GET", (request) => {
          request.setAttribute("http.target", "/secret-clip-name");
          expect(trace.getActiveSpan()).toBe(request);
          request.end();
        });
        await provider?.forceFlush();
        return exporter.getFinishedSpans();
      },
    );
    expect(defined(span).attributes).toEqual({});
    expect(defined(span).resource.attributes).toMatchObject({
      "service.name": "copypaste-test",
      "deployment.environment.name": "test",
      "telemetry.sdk.language": "nodejs",
    });
  });

  it("sends to the settings' URL, whatever the variables would make of it", async () => {
    const paths: string[] = [];
    const collector = createServer((req, res) => {
      paths.push(req.url ?? "");
      req.resume().on("end", () => res.end());
    });
    collector.listen(0, "127.0.0.1");
    await once(collector, "listening");
    const { port } = collector.address() as AddressInfo;
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:9/elsewhere");
    const settings = {
      url: `http://127.0.0.1:${port}/custom/traces`,
      sampler: "always_on",
      ratio: 1,
    } as const;
    try {
      await withTracing(
        () => startTracing(settings, "copypaste-test"),
        async (provider) => {
          trace.getTracer("test").startSpan("GET").end();
          await provider?.forceFlush();
        },
      );
    } finally {
      collector.close();
    }
    expect(paths).toEqual(["/custom/traces"]);
  });

  it("carries the trace context W3C's headers name", async () => {
    const settings = { url: COLLECTOR, sampler: "always_on", ratio: 1 } as const;
    const headers = await withTracing(
      () => startTracing(settings, "copypaste-test", new InMemorySpanExporter()),
      () =>
        trace.getTracer("test").startActiveSpan("GET", (span) => {
          const carrier: Record<string, string> = {};
          propagation.inject(context.active(), carrier);
          span.end();
          return carrier;
        }),
    );
    expect(Object.keys(headers)).toEqual(["traceparent"]);
  });
});

describe("SAMPLERS", () => {
  it.each([
    ["always_on", "AlwaysOnSampler"],
    ["always_off", "AlwaysOffSampler"],
    ["traceidratio", "TraceIdRatioBased{0.25}"],
    ["parentbased_always_on", "ParentBased{root=AlwaysOnSampler"],
    ["parentbased_always_off", "ParentBased{root=AlwaysOffSampler"],
    ["parentbased_traceidratio", "ParentBased{root=TraceIdRatioBased{0.25}"],
  ] as const)("makes %s as OpenTelemetry names it", (name, made) => {
    expect(SAMPLERS[name](0.25).toString()).toMatch(
      new RegExp(`^${made.replace(/[{}]/g, "\\$&")}`),
    );
  });
});

/** Starts tracing on a config whose tracing settings `tracing` reads, logging to the test log. */
const configured = (tracing: TracingConfig["tracing"]) => () =>
  startConfiguredTracing({ tracing, log: () => ({ serviceName: "copypaste-test" }) }, testLog);

describe("startConfiguredTracing", () => {
  it("registers no SDK when the config asks for none", async () => {
    await withTracing(
      configured(() => null),
      (provider) => {
        expect(provider).toBeNull();
        expect(recording()).toBe(false);
      },
    );
  });

  it("registers one as the config's settings say", async () => {
    const off = { url: COLLECTOR, sampler: "always_off", ratio: 1 } as const;
    await withTracing(
      configured(() => off),
      (provider) => {
        expect(provider).not.toBeNull();
        expect(recording()).toBe(false);
      },
    );
    const on = { ...off, sampler: "parentbased_always_on" } as const;
    await withTracing(
      configured(() => on),
      () => expect(recording()).toBe(true),
    );
  });

  it("logs malformed settings and runs untraced", async () => {
    const spies = consoleSpies();
    const malformed = () => {
      throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT must be an http(s) URL");
    };
    await withTracing(configured(malformed), (provider) => {
      expect(provider).toBeNull();
      expect(recording()).toBe(false);
    });
    expect(JSON.parse(expectOneLine(spies.error))).toMatchObject({
      "event.name": "tracing_config_error",
      message: "A tracing setting is malformed; no spans are made",
      "error.type": "Error",
    });
  });
});
