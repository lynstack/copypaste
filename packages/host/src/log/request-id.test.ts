import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { REQUEST_ID_HEADER, requestIdFor } from "./request-id";

describe("requestIdFor", () => {
  it("keeps the ID the host gave, Vercel's before a load balancer's", () => {
    expect(requestIdFor(new Headers({ "x-request-id": "lb-123" }))).toBe("lb-123");
    const both = new Headers({ "x-request-id": "lb-123", "x-vercel-id": "fra1::abc-1700-x" });
    expect(requestIdFor(both)).toBe("fra1::abc-1700-x");
  });

  it.each(["", "a b", "x".repeat(129), '"}{"level":"info'])(
    "makes a new ID instead of %j",
    (id) => {
      expect(requestIdFor(new Headers({ "x-request-id": id }))).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    },
  );

  it("makes a new ID for each request without one", () => {
    expect(requestIdFor(new Headers())).not.toBe(requestIdFor(new Headers()));
  });
});

it("spells the request ID header as one of our own", () => {
  expect(REQUEST_ID_HEADER).toMatch(NAME_CASE.header);
});
