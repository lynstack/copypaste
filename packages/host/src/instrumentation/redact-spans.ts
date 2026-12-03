import { stackFrames } from "@copypaste/logger/exception";
import type { Attributes } from "@opentelemetry/api";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace";

/**
 * Attributes whose value is a URL or a part of one, as Next.js and OpenTelemetry's HTTP
 * instrumentations record a request's: a path can hold a clip name, a query a signed link's
 * signature. Each is reduced to what `kept` keeps.
 */
const URL_ATTRIBUTES = ["http.target", "http.url", "url.full", "url.path", "url.query"];

/**
 * The prefix of the attributes an HTTP instrumentation set to record request headers writes, one
 * per header: a request names its clip there (`x-clip-name`, or a link's token in `x-clip-link`),
 * with its owner token and unlock cookie.
 */
const REQUEST_HEADER_PREFIX = "http.request.header.";

/** An absolute URL's origin, which names a host and never a clip; null for anything else. */
function kept(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const { origin } = new URL(value);
  return origin === "null" ? null : origin;
}

/** An exception event's attributes with no message: none of its own, its stack's frames alone. */
function exceptionWithoutMessage(attributes: Attributes): Attributes {
  const { "exception.message": message, "exception.stacktrace": stack, ...rest } = attributes;
  const frames = typeof stack === "string" ? stackFrames(stack, message) : null;
  return frames === null ? rest : { ...rest, "exception.stacktrace": frames };
}

/**
 * Next.js's `next.route` is a route's template but on its verbose spans (`NEXT_OTEL_VERBOSE`),
 * where "rendering page" names the request's path: kept only where `http.route` says the same.
 */
function routeKept(attributes: Attributes): boolean {
  return attributes["next.route"] === attributes["http.route"];
}

/**
 * `attributes` with each URL one cut to its origin, or removed when it has none, and each request
 * header's (`REQUEST_HEADER_PREFIX`) removed.
 */
function urlsCut(attributes: Attributes): Attributes {
  const cut = Object.fromEntries(
    Object.entries(attributes).filter(([key]) => !key.startsWith(REQUEST_HEADER_PREFIX)),
  );
  for (const key of URL_ATTRIBUTES) {
    const value = cut[key];
    if (value === undefined) continue;
    const origin = typeof value === "string" ? kept(value) : null;
    if (origin === null) delete cut[key];
    else cut[key] = origin;
  }
  return cut;
}

/**
 * `span` as it may leave the server:
 * - each URL attribute cut to its origin, or removed when it has none (a path, a query, a value
 *   that isn't text), each request header's removed, its links' alike, and the name cut where it
 *   holds a whole URL (a `fetch` span's);
 * - any attribute repeating the name (Next.js's `next.span_name`) given the new one;
 * - `next.route` removed where it isn't the route's template (`routeKept`);
 * - no error message, in its status or an exception event, which can quote anything.
 * A path is never cut from the name, where Next.js writes a route's template, never its path.
 */
function redacted(span: ReadableSpan): ReadableSpan {
  const attributes = urlsCut(span.attributes);
  let name = span.name;
  for (const key of URL_ATTRIBUTES) {
    const value = span.attributes[key];
    if (typeof value === "string" && URL.canParse(value)) {
      name = name.replaceAll(value, kept(value) ?? "").trim();
    }
  }
  for (const [key, value] of Object.entries(attributes)) {
    if (value === span.name) attributes[key] = name;
  }
  if (!routeKept(span.attributes)) delete attributes["next.route"];
  return {
    name,
    attributes,
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    status: { code: span.status.code },
    links: span.links.map((link) =>
      link.attributes ? { ...link, attributes: urlsCut(link.attributes) } : link,
    ),
    events: span.events.map((event) =>
      event.name === "exception" && event.attributes
        ? { ...event, attributes: exceptionWithoutMessage(event.attributes) }
        : event,
    ),
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

/**
 * `exporter`, sent every span with no URL but an origin and no error message (`redacted`): a
 * host's tracing SDK exports through it, so Next.js's request and `fetch` spans, which record the
 * path and the whole URL, and the errors it records, leave the server with no clip name.
 */
export function redactSpans(exporter: SpanExporter): SpanExporter {
  return {
    export: (spans, resultCallback) => exporter.export(spans.map(redacted), resultCallback),
    shutdown: () => exporter.shutdown(),
    forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve(),
  };
}
