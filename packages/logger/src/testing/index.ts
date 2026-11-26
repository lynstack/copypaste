// What tests of a logger's lines use: the console's methods spied on, the one line one wrote, and
// a span to write it in.
import { context, trace, type SpanContext } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { expect, vi } from "vitest";

/** Each console method a logger writes with, spied on and silenced. */
export const consoleSpies = () => ({
  error: vi.spyOn(console, "error").mockImplementation(() => {}),
  warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
  info: vi.spyOn(console, "info").mockImplementation(() => {}),
  debug: vi.spyOn(console, "debug").mockImplementation(() => {}),
});

/** The one line written through `spy`, failing the test unless exactly one was. */
export function expectOneLine(
  spy: ReturnType<typeof consoleSpies>[keyof ReturnType<typeof consoleSpies>],
): string {
  expect(spy).toHaveBeenCalledOnce();
  return String(spy.mock.calls[0]?.[0]);
}

/** A sampled span's context, as a tracing SDK would make one. */
export const SAMPLED_SPAN: SpanContext = {
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  spanId: "00f067aa0ba902b7",
  traceFlags: 1,
};

/**
 * Runs `fn` with `span` active, as a tracing SDK runs a request's code; the context manager it
 * registers for that is gone once `fn` returns.
 */
export function inSpan<T>(span: SpanContext, fn: () => T): T {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  try {
    return context.with(trace.setSpanContext(context.active(), span), fn);
  } finally {
    context.disable();
  }
}
