import { REFUSALS } from "@copypaste/core/refusals";
import { NAME_CASE } from "@copypaste/vitest-config";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  base64,
  CLIP_CREATED_AT_HEADER,
  CLIP_KEY_PROOF_HEADER,
  CLIP_NAME_HEADER,
  ClipCreatedAtHeader,
  clipEtag,
  HELD_CLIP_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKeyHeader,
  KeyProofHeader,
  keyProofHeader,
  MAX_KEY_PROOFS,
  OWNER_TOKEN_HEADER,
  parseClipEtag,
  refusalOfIssue,
  refusingUnless,
  fixedBase64,
  keyId,
  SavedSnapshot,
  uuid,
} from "./clip-fields.ts";

it.each([CLIP_NAME_HEADER, OWNER_TOKEN_HEADER, CLIP_CREATED_AT_HEADER, CLIP_KEY_PROOF_HEADER])(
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
  const KEY_ID = "c2FsdHNhbHRzYWx0c2FsdA==";
  const UUID = "11111111-1111-4111-8111-111111111111";
  /** A write proof: 32 bytes, base64url. */
  const PROOF = "cHJvb2Zwcm9vZnByb29mcHJvb2Zwcm9vZnByb29mcHI";

  it.each([
    [keyId("bad key id"), KEY_ID, null],
    [keyId("bad key id"), `.${KEY_ID}`, "bad key id"],
    [keyId("bad key id"), `${KEY_ID}.`, "bad key id"],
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
    [fixedBase64("blob", 4), "AAA=", null],
    [fixedBase64("blob", 4), "AAA", "blob must be 4 characters of base64"],
    [fixedBase64("blob", 4), "AAAAA", "blob must be 4 characters of base64"],
    [fixedBase64("blob", 4), "AA.=", "blob must be 4 characters of base64"],
    [KeyProofHeader, PROOF, null],
    [KeyProofHeader, `${PROOF}, ${PROOF.replace("c", "d")}`, null],
    [KeyProofHeader, `${PROOF},${PROOF}`, null],
    [KeyProofHeader, `${PROOF}, ${PROOF}, ${PROOF}`, "x-clip-key-proof must be up to 2 key proofs"],
    [KeyProofHeader, `${PROOF}, `, "x-clip-key-proof must be a key proof"],
    [KeyProofHeader, "", "x-clip-key-proof must be a key proof"],
    [KeyProofHeader, PROOF.slice(1), "x-clip-key-proof must be a key proof"],
    [KeyProofHeader, `${PROOF}A`, "x-clip-key-proof must be a key proof"],
    [KeyProofHeader, `${PROOF.slice(1)}+`, "x-clip-key-proof must be a key proof"],
    [KeyProofHeader, `${PROOF.slice(1)}=`, "x-clip-key-proof must be a key proof"],
  ] as const)("%#: %j is refused with %j", (schema, value, message) => {
    expect(problem(schema, value)).toBe(message);
  });
});

describe("the key proofs a request carries", () => {
  const PROOFS = ["cHJvb2Zwcm9vZnByb29mcHJvb2Zwcm9vZnByb29mcHI", "A".repeat(43)];

  it.each([[PROOFS.slice(0, 1)], [PROOFS]])("reads back %j as the header carries it", (proofs) => {
    expect(v.parse(KeyProofHeader, keyProofHeader(proofs))).toEqual(proofs);
  });

  it("carries as many as a device sends: its key's, and one on its way", () => {
    expect(MAX_KEY_PROOFS).toBe(2);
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
