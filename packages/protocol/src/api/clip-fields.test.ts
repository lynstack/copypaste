import { REFUSALS } from "@copypaste/core/refusals";
import { NAME_CASE } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  base64,
  CLIP_CREATED_AT_HEADER,
  CLIP_NAME_HEADER,
  ClipCreatedAtHeader,
  clipEtag,
  HELD_CLIP_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKeyHeader,
  OWNER_TOKEN_HEADER,
  parseClipEtag,
  refusalOfIssue,
  refusingUnless,
  salt,
  SavedSnapshot,
  uuid,
} from "./clip-fields.ts";

it.each([CLIP_NAME_HEADER, OWNER_TOKEN_HEADER, CLIP_CREATED_AT_HEADER])(
  "spells %s as one of our own",
  (header) => {
    expect(header).toMatch(NAME_CASE.header);
  },
);

it("names the standard headers by their standard names", () => {
  expect(IDEMPOTENCY_KEY_HEADER).toBe("idempotency-key");
  expect(HELD_CLIP_HEADER).toBe("if-none-match");
});

const problem = (schema: v.GenericSchema, value: unknown) =>
  v.safeParse(schema, value).issues?.[0]?.message ?? null;

describe("the fields bodies are built from", () => {
  const SALT = "c2FsdHNhbHRzYWx0c2FsdA==";
  const UUID = "11111111-1111-4111-8111-111111111111";

  it.each([
    [salt("bad salt"), SALT, null],
    [salt("bad salt"), `.${SALT}`, "bad salt"],
    [salt("bad salt"), `${SALT}.`, "bad salt"],
    [uuid("bad id"), UUID, null],
    [uuid("bad id"), `x${UUID}`, "bad id"],
    [uuid("bad id"), `${UUID}x`, "bad id"],
    [base64("blob", 8), "AAAA", null],
    [base64("blob", 8), ".AAAA", "blob must be base64"],
    [base64("blob", 8), "AAAA.", "blob must be base64"],
    [base64("blob", 8), 1, "blob must be base64"],
    [base64("blob", 8), "AAAAAAAAAAAA", "blob is too large"],
    [SavedSnapshot, "!", "snapshot must be base64"],
    [IdempotencyKeyHeader, "key", "idempotency-key must be a UUID"],
    [ClipCreatedAtHeader, 1, "x-clip-created-at must be a timestamp"],
    [ClipCreatedAtHeader, "today", "x-clip-created-at must be a timestamp"],
  ] as const)("%#: %j is refused with %j", (schema, value, message) => {
    expect(problem(schema, value)).toBe(message);
  });
});

describe("the held clip's entity tag", () => {
  const held = { createdAt: "2026-11-21T10:00:00.123456+00:00", version: 42, isOwner: true };

  it("reads back the clip, version and requester it was written for", () => {
    expect(parseClipEtag(clipEtag({ ...held, version: 2 ** 31 - 1 }))?.version).toBe(2 ** 31 - 1);
    const zulu = { ...held, createdAt: "2024-02-29T23:59:59Z" };
    expect(parseClipEtag(clipEtag(zulu))).toEqual(zulu);
    expect(parseClipEtag(clipEtag(held))).toEqual(held);
    expect(parseClipEtag(clipEtag({ ...held, isOwner: false }))).toEqual({
      ...held,
      isOwner: false,
    });
  });

  it.each([
    null,
    "*",
    'W/"42.owner.2026-11-21T10:00:00Z"',
    '"42.owner.not-a-time"',
    '"x.owner.2026-11-21T10:00:00Z"',
    '"42.admin.2026-11-21T10:00:00Z"',
    '"1.owner.2026-11-21T10:00:00Z", "2.owner.2026-11-21T10:00:00Z"',
    // Values the database can't hold, which would fail the load instead of loading it whole.
    '"2147483648.owner.2026-11-21T10:00:00Z"',
    '"1.owner.2026-02-30T00:00:00Z"',
    '"1.owner.0000-01-01T00:00:00Z"',
    '"1.owner.2026-12-31T23:59:59+16:00"',
    '"1.owner.2026-12-31T23:59:59-23:59"',
    '"1.owner.2026-12-31T24:00:00Z"',
    '"1.owner.x2026-11-21T10:00:00Z"',
    '"1.owner.2026-11-21T10:00:00Zx"',
  ])("names no clip for %j", (header) => {
    expect(parseClipEtag(header)).toBeNull();
  });
});

describe("refusalOfIssue", () => {
  it("tells a refusing check's issue by the check, never by its words", () => {
    const refusing = v.safeParse(
      v.pipe(
        v.number(),
        refusingUnless("fileTooLarge", () => false),
      ),
      1,
    );
    const sameWords = v.safeParse(
      v.pipe(
        v.number(),
        v.check(() => false, REFUSALS.fileTooLarge.error),
      ),
      1,
    );
    expect(refusing.issues?.map(refusalOfIssue)).toEqual(["fileTooLarge"]);
    expect(sameWords.issues?.map(refusalOfIssue)).toEqual([undefined]);
    expect(refusing.issues?.[0]?.message).toBe(REFUSALS.fileTooLarge.error);
  });
});
