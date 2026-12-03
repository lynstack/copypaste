import { defined } from "@copypaste/vitest-config";
import { recordSpans } from "@copypaste/vitest-config/tracing";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { describe, expect, it } from "vitest";
import { DbError, type DbDriver } from "./db-driver.ts";
import { tracedDriver } from "./traced-driver.ts";

const SECRET = "secret-clip-name";

const driver = (call: DbDriver["call"]) => tracedDriver({ call });

const DB_ATTRIBUTES = {
  "db.system.name": "postgresql",
  "db.stored_procedure.name": "find_and_renew_clip",
};

/** Every name and attribute value of `spans`, as one text to search. */
const exported = (spans: { name: string; attributes: object }[]) =>
  JSON.stringify(spans.map(({ name, attributes }) => ({ name, attributes })));

describe("tracedDriver", () => {
  it("makes each call a client span named by its function, never with its arguments", async () => {
    const { result, spans } = await recordSpans(() =>
      driver(async () => "row" as never).call("find_and_renew_clip", {
        p_slug: SECRET,
        p_write_proof_hashes: [],
      }),
    );
    expect(result).toBe("row");
    expect(spans).toHaveLength(1);
    const span = defined(spans[0]);
    expect(span.name).toBe("find_and_renew_clip");
    expect(span.kind).toBe(SpanKind.CLIENT);
    expect(span.instrumentationScope.name).toBe("@lynstack/copypaste/db");
    expect(span.attributes).toEqual(DB_ATTRIBUTES);
    expect(span.status.code).toBe(SpanStatusCode.UNSET);
    expect(exported(spans)).not.toContain(SECRET);
  });

  it("makes the call's span a child of the span it was made in", async () => {
    const { spans } = await recordSpans(() =>
      trace.getTracer("test").startActiveSpan("request", async (request) => {
        await driver(async () => null as never).call("find_and_renew_clip", {
          p_slug: SECRET,
          p_write_proof_hashes: [],
        });
        request.end();
      }),
    );
    const [call, request] = spans;
    expect(defined(call).parentSpanContext?.spanId).toBe(defined(request).spanContext().spanId);
  });

  it.each([
    {
      case: "the database refused",
      error: new DbError({ code: "PT409", message: `Clip ${SECRET} changed`, hint: "stale" }),
      attributes: { "db.response.status_code": "PT409", "error.type": "PT409" },
    },
    {
      case: "the database answered with no code",
      error: new DbError({ code: "", message: "Unexpected answer" }),
      attributes: { "error.type": "DbError" },
    },
    {
      case: "the call failed on the way",
      error: new TypeError(`fetch failed for ${SECRET}`),
      attributes: { "error.type": "TypeError" },
    },
    {
      case: "a value that isn't an Error was thrown",
      error: SECRET,
      attributes: { "error.type": "_OTHER" },
    },
  ])("marks a call an error when $case, and rejects as it did", async ({ error, attributes }) => {
    const { result, spans } = await recordSpans(() =>
      driver(() => Promise.reject(error))
        .call("find_and_renew_clip", { p_slug: SECRET, p_write_proof_hashes: [] })
        .catch((thrown: unknown) => thrown),
    );
    expect(result).toBe(error);
    const span = defined(spans[0]);
    expect(span.attributes).toEqual({ ...DB_ATTRIBUTES, ...attributes });
    expect(span.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(span.events).toEqual([]);
    expect(exported(spans)).not.toContain(SECRET);
  });
});
