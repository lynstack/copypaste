import { defined } from "@copypaste/vitest-config";
import { recordSpans } from "@copypaste/vitest-config/tracing";
import { SpanStatusCode, trace, type Attributes } from "@opentelemetry/api";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace";
import { describe, expect, it, vi } from "vitest";
import { redactSpans } from "./redact-spans";

const SECRET = "secret-clip-name";

/**
 * One span as a tracing SDK ends it: named `name`, with `attributes`, and the error Next.js
 * records on a span that failed (`recordSpanError`).
 */
async function spanOf(name: string, attributes: Attributes): Promise<ReadableSpan> {
  const { spans } = await recordSpans(() => {
    const span = trace.getTracer("test").startSpan(name, { attributes });
    span.addEvent("retried");
    const error = new SyntaxError(`Unexpected token in "${SECRET}"`);
    span.recordException(error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    span.end();
  });
  return defined(spans[0]);
}

/** An exporter recording what it was sent, passing `result` to each export's callback. */
function recordingExporter(result: ExportResult = { code: ExportResultCode.SUCCESS }) {
  const sent: ReadableSpan[] = [];
  const exporter: SpanExporter = {
    export: (spans, done) => {
      sent.push(...spans);
      done(result);
    },
    shutdown: vi.fn(async () => {}),
    forceFlush: vi.fn(async () => {}),
  };
  return { exporter, sent };
}

/** What `span` is once sent through `redactSpans`. */
async function sentAs(span: ReadableSpan): Promise<ReadableSpan> {
  const { exporter, sent } = recordingExporter();
  redactSpans(exporter).export([span], () => {});
  return defined(sent[0]);
}

describe("redactSpans", () => {
  it.each([
    {
      case: "Next.js's request span, its path in http.target",
      name: "GET /copypaste-app/[lang]/[...rest]",
      attributes: {
        "http.method": "GET",
        "http.target": `/vi/${SECRET}?lang=vi`,
        "next.span_name": "GET /copypaste-app/[lang]/[...rest]",
      },
      sent: {
        name: "GET /copypaste-app/[lang]/[...rest]",
        attributes: {
          "http.method": "GET",
          "next.span_name": "GET /copypaste-app/[lang]/[...rest]",
        },
      },
    },
    {
      case: "Next.js's fetch span, the URL in its name, in http.url and in next.span_name",
      name: `fetch HEAD https://store.test/bucket/${SECRET}?X-Amz-Signature=abc`,
      attributes: {
        "http.url": `https://store.test/bucket/${SECRET}?X-Amz-Signature=abc`,
        "next.span_name": `fetch HEAD https://store.test/bucket/${SECRET}?X-Amz-Signature=abc`,
      },
      sent: {
        name: "fetch HEAD https://store.test",
        attributes: {
          "http.url": "https://store.test",
          "next.span_name": "fetch HEAD https://store.test",
        },
      },
    },
    {
      case: "the home page's request span, whose path its name repeats",
      name: "GET /",
      attributes: { "http.target": "/", "next.span_name": "GET /" },
      sent: { name: "GET /", attributes: { "next.span_name": "GET /" } },
    },
    {
      case: "a static route's request span, whose path is its template",
      name: "GET /copypaste-app/api/version",
      attributes: { "http.target": "/copypaste-app/api/version" },
      sent: { name: "GET /copypaste-app/api/version", attributes: {} },
    },
    {
      case: "an HTTP span as OpenTelemetry's conventions name it",
      name: "GET",
      attributes: {
        "http.request.method": "GET",
        "url.full": `http://localhost:3000/${SECRET}`,
        "url.path": `/${SECRET}`,
        "url.query": `name=${SECRET}`,
        "server.address": "localhost",
      },
      sent: {
        name: "GET",
        attributes: {
          "http.request.method": "GET",
          "url.full": "http://localhost:3000",
          "server.address": "localhost",
        },
      },
    },
    {
      case: "an HTTP span recording the request's headers, where the clip is named",
      name: "GET",
      attributes: {
        "http.request.method": "GET",
        "http.request.header.x-clip-name": [SECRET],
        "http.request.header.cookie": [`unlock=${SECRET}`],
      },
      sent: { name: "GET", attributes: { "http.request.method": "GET" } },
    },
    {
      case: "a URL attribute that isn't text",
      name: "upload",
      attributes: { "url.full": [`https://store.test/${SECRET}`] },
      sent: { name: "upload", attributes: {} },
    },
    {
      case: "a URL with no origin",
      name: `open data:text/plain,${SECRET}`,
      attributes: { "url.full": `data:text/plain,${SECRET}` },
      sent: { name: "open", attributes: {} },
    },
  ])("sends $case with no URL but its origin", async ({ name, attributes, sent }) => {
    const span = await sentAs(await spanOf(name, attributes));
    expect({ name: span.name, attributes: span.attributes }).toEqual(sent);
    expect(JSON.stringify([span.name, span.attributes, span.status, span.events])).not.toContain(
      SECRET,
    );
  });

  it("sends an error's type and frames, never its message", async () => {
    const span = await spanOf("find_and_renew_clip", {});
    const recorded = defined(span.events[1]?.attributes);
    const sent = await sentAs(span);
    expect(sent.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(sent.events.map((event) => event.name)).toEqual(["retried", "exception"]);
    const stack = String(recorded["exception.stacktrace"]);
    expect(defined(sent.events[1]).attributes).toEqual({
      "exception.type": "SyntaxError",
      "exception.stacktrace": stack.split("\n").slice(1).join("\n"),
    });
    expect(stack).toContain(SECRET);
    expect(JSON.stringify(sent.events)).not.toContain(SECRET);
  });

  const FRAMES = [
    "    at render (/app/.next/server/page.js:1:2)",
    "    at run (node:internal:3:4)",
  ];

  it.each([
    { case: "with no message", attributes: { "exception.type": "Error", "exception.message": "" } },
    { case: "with no stack", attributes: { "exception.message": SECRET } },
    {
      case: "whose stack holds no frame",
      attributes: { "exception.message": "x", "exception.stacktrace": `Error: ${SECRET}` },
      sent: {},
    },
    {
      case: "whose stack heads an older message",
      attributes: {
        "exception.message": `Failed: ${SECRET} (retried)`,
        "exception.stacktrace": [`Error: Failed: ${SECRET}`, ...FRAMES].join("\n"),
      },
      sent: { "exception.stacktrace": FRAMES.join("\n") },
    },
    {
      case: "whose message holds a line like a frame",
      attributes: {
        "exception.message": `Failed\n    at ${SECRET} (clip:1:2)`,
        "exception.stacktrace": [`Error: Failed`, `    at ${SECRET} (clip:1:2)`, ...FRAMES].join(
          "\n",
        ),
      },
      sent: { "exception.stacktrace": FRAMES.join("\n") },
    },
    {
      case: "whose stack holds a cause",
      attributes: {
        "exception.message": "Failed",
        "exception.stacktrace": [`Error: Failed`, ...FRAMES, `Caused by: ${SECRET}`].join("\n"),
      },
      sent: { "exception.stacktrace": FRAMES.join("\n") },
    },
    {
      case: "whose message isn't text, its stack only its header",
      attributes: {
        "exception.message": [`${SECRET}@clip:1:2`],
        "exception.stacktrace": `Error: ${SECRET}@clip:1:2`,
      },
      sent: {},
    },
    {
      case: "whose stack isn't text",
      attributes: { "exception.message": SECRET, "exception.stacktrace": 42 },
      sent: {},
    },
  ])("sends an exception $case with its frames alone", async ({ attributes, sent }) => {
    const { spans } = await recordSpans(() => {
      const span = trace.getTracer("test").startSpan("x");
      span.addEvent("exception", attributes);
      span.end();
    });
    const {
      "exception.message": _message,
      "exception.stacktrace": _stack,
      ...rest
    } = attributes as Record<string, unknown>;
    expect(defined((await sentAs(defined(spans[0]))).events[0]).attributes).toEqual({
      ...rest,
      ...sent,
    });
  });

  it.each([
    {
      case: "a verbose span naming the request's path",
      attributes: {
        "next.route": `/vi/${SECRET}`,
        "next.span_type": "BaseServer.renderToResponse",
      },
      sent: { "next.span_type": "BaseServer.renderToResponse" },
    },
    {
      case: "the request span, the route's template in both",
      attributes: { "next.route": "/[lang]/[...rest]", "http.route": "/[lang]/[...rest]" },
      sent: { "next.route": "/[lang]/[...rest]", "http.route": "/[lang]/[...rest]" },
    },
  ])("sends next.route only as a template: $case", async ({ attributes, sent }) => {
    const span = await sentAs(await spanOf("rendering page", attributes));
    expect(span.attributes).toEqual(sent);
  });

  it("cuts the URLs of a span's links as of its own", async () => {
    const { spans } = await recordSpans(() => {
      const other = trace.getTracer("test").startSpan("other");
      const span = trace.getTracer("test").startSpan("x", {
        links: [
          {
            context: other.spanContext(),
            attributes: { "url.full": `https://site.test/${SECRET}`, "link.kind": "follows" },
          },
          { context: other.spanContext() },
        ],
      });
      span.end();
      other.end();
    });
    const sent = await sentAs(defined(spans[0]));
    expect(sent.links.map((link) => link.attributes)).toEqual([
      { "url.full": "https://site.test", "link.kind": "follows" },
      undefined,
    ]);
  });

  it("keeps everything else of a span", async () => {
    const span = await spanOf("GET", { "http.target": `/${SECRET}`, "http.route": "/[...rest]" });
    const sent = await sentAs(span);
    expect(sent.spanContext()).toEqual(span.spanContext());
    const {
      name: _name,
      attributes: _attributes,
      spanContext: _context,
      status: _status,
      events,
      ...rest
    } = sent;
    expect(rest).toEqual({
      kind: span.kind,
      parentSpanContext: span.parentSpanContext,
      startTime: span.startTime,
      endTime: span.endTime,
      links: span.links,
      duration: span.duration,
      ended: true,
      resource: span.resource,
      instrumentationScope: span.instrumentationScope,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
    });
    expect(events[0]).toEqual(span.events[0]);
    expect(sent.attributes).toEqual({ "http.route": "/[...rest]" });
  });

  it("answers each export as its exporter did, and passes shutdown and flush on", async () => {
    const failure = { code: ExportResultCode.FAILED, error: new Error("collector down") };
    const { exporter } = recordingExporter(failure);
    const redacting = redactSpans(exporter);
    const answered = vi.fn();
    redacting.export([], answered);
    expect(answered).toHaveBeenCalledExactlyOnceWith(failure);
    await redacting.forceFlush?.();
    await redacting.shutdown();
    expect(exporter.forceFlush).toHaveBeenCalledOnce();
    expect(exporter.shutdown).toHaveBeenCalledOnce();
  });

  it("flushes an exporter that has no flush of its own", async () => {
    const { exporter } = recordingExporter();
    const { forceFlush: _flush, ...withoutFlush } = exporter;
    await expect(redactSpans(withoutFlush).forceFlush?.()).resolves.toBeUndefined();
  });
});
