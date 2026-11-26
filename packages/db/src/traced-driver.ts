import { errorCode, errorType } from "@copypaste/logger/exception";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import type { DbDriver } from "./db-driver.ts";

// The instrumentation scope the database's spans are named under: the published package's.
const TRACER_NAME = "@lynstack/copypaste/db";

/**
 * `driver`, with each call a client span named by its SQL function, as OpenTelemetry's database
 * conventions name a stored procedure's, through @opentelemetry/api alone: nothing until a host
 * registers a tracing SDK. Never its arguments nor the error's message, which can hold a clip's
 * name or content. A call that failed is an error, typed by `errorType`: its SQLSTATE when the
 * database raised one.
 */
export function tracedDriver(driver: DbDriver): DbDriver {
  return {
    call: (fn, args) =>
      trace.getTracer(TRACER_NAME).startActiveSpan(
        fn,
        {
          kind: SpanKind.CLIENT,
          attributes: { "db.system.name": "postgresql", "db.stored_procedure.name": fn },
        },
        async (span) => {
          try {
            return await driver.call(fn, args);
          } catch (error) {
            const code = errorCode(error);
            if (code !== null) span.setAttribute("db.response.status_code", code);
            span.setAttribute("error.type", errorType(error));
            span.setStatus({ code: SpanStatusCode.ERROR });
            throw error;
          } finally {
            span.end();
          }
        },
      ),
  };
}
