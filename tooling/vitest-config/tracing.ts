// A real tracing SDK for a test: what code made of spans, as a host's SDK would export them.
import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace";

/**
 * Runs `run` with a tracing SDK registered, as a host registers one, and resolves with what it
 * returned and every span that ended meanwhile, in the order they ended. The SDK is unregistered
 * once `run` settles, so no other test records into it.
 */
export async function recordSpans<T>(
  run: () => Promise<T> | T,
): Promise<{ result: T; spans: ReadableSpan[] }> {
  const exporter = new InMemorySpanExporter();
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }),
  );
  try {
    const result = await run();
    return { result, spans: exporter.getFinishedSpans() };
  } finally {
    trace.disable();
    context.disable();
  }
}
