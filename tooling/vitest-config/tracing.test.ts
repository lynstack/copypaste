import { context, createContextKey, trace } from "@opentelemetry/api";
import { describe, expect, it } from "vitest";
import { recordSpans } from "./tracing.ts";

const tracer = () => trace.getTracer("test");

const KEY = createContextKey("test");

/** Whether a context manager is registered: one carries a value into the function it runs. */
const contextCarried = () =>
  context.with(context.active().setValue(KEY, true), () => context.active().getValue(KEY)) === true;

describe("recordSpans", () => {
  it("answers what the run returned and the spans that ended, in order, children inside", async () => {
    const { result, spans } = await recordSpans(() =>
      tracer().startActiveSpan("outer", async (outer) => {
        await Promise.resolve();
        tracer().startSpan("inner").end();
        outer.end();
        return 7;
      }),
    );
    expect(result).toBe(7);
    expect(spans.map((span) => span.name)).toEqual(["inner", "outer"]);
    expect(spans[0]?.parentSpanContext?.spanId).toBe(spans[1]?.spanContext().spanId);
  });

  it("unregisters the SDK once the run settles, though it threw", async () => {
    await expect(
      recordSpans(() => {
        throw new Error("run failed");
      }),
    ).rejects.toThrow("run failed");
    const span = tracer().startSpan("after");
    expect(span.isRecording()).toBe(false);
    expect(contextCarried()).toBe(false);
    const { spans } = await recordSpans(() => undefined);
    expect(spans).toEqual([]);
  });
});
