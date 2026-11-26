// The API's own spans, through @opentelemetry/api alone: each does nothing until a host registers
// a tracing SDK. None carries a path, which can hold a clip name.
import { errorType } from "@copypaste/logger/exception";
import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";

// The instrumentation scope of the API's spans: the published package's, which a host sees.
const TRACER_NAME = "@lynstack/copypaste/server";

const tracer = () => trace.getTracer(TRACER_NAME);

/**
 * Runs a route as a span named by its method and template (`GET /api/clip`), never its
 * path; one answering 500 or more is an error, as OpenTelemetry's HTTP conventions mark a
 * server's.
 */
export function inRouteSpan(
  method: string,
  route: string,
  run: () => Promise<Response>,
): Promise<Response> {
  return tracer().startActiveSpan(
    `${method} ${route}`,
    { attributes: { "http.request.method": method, "http.route": route } },
    async (span) => {
      try {
        const res = await run();
        span.setAttribute("http.response.status_code", res.status);
        if (res.status >= 500) failed(span, String(res.status));
        return res;
      } catch (error) {
        failed(span, errorType(error));
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

function failed(span: Span, type: string) {
  span.setAttribute("error.type", type);
  span.setStatus({ code: SpanStatusCode.ERROR });
}
