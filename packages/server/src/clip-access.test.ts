import type { RefusableAction } from "@copypaste/core/access";
import {
  CLIP_KEY_PROOF_HEADER,
  keyProofHeader,
  MAX_KEY_PROOFS,
  OWNER_TOKEN_HEADER,
  randomOwnerToken,
} from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { assertCan, canReadText, requesterOf } from "./clip-access.ts";
import { hashSecret } from "./hashed-secret.ts";
import { HttpError } from "./http.ts";
import { clipRow, IN_SLOTS } from "./test/clip-fixtures.ts";

const normal = { burn_after_read: false, encrypted: false };
const burn = { burn_after_read: true, encrypted: false };
const encrypted = { burn_after_read: false, encrypted: true };
const stranger = { owner: false, provesKey: false };
const creator = { owner: true, provesKey: false };

const REFUSABLE: RefusableAction[] = [
  "edit",
  "extend",
  "delete",
  "attachFiles",
  "readFiles",
  "liveSync",
  "changeBurn",
  "changeEncryption",
  "changeLifetime",
];

/** What `fn` threw. */
function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

describe("clip access", () => {
  it.each(REFUSABLE)("names a denied %s with its own code", (action) => {
    const code = `denied${action[0]?.toUpperCase()}${action.slice(1)}`;
    expect(thrownBy(() => assertCan(action, burn, stranger))).toMatchObject({ status: 403, code });
  });

  it("allows what the rule allows, on the clip as stored", () => {
    expect(() => assertCan("edit", normal, stranger)).not.toThrow();
    expect(() => assertCan("changeBurn", burn, creator)).not.toThrow();
    expect(() => assertCan("liveSync", null, stranger)).not.toThrow();
    expect(() => assertCan("edit", encrypted, { owner: false, provesKey: true })).not.toThrow();
    expect(() => assertCan("edit", null, stranger)).toThrow(HttpError);
  });

  it("throws a 403 with a reason when denied", () => {
    expect(() => assertCan("changeEncryption", normal, stranger)).toThrow(HttpError);
    const thrown = thrownBy(() => assertCan("delete", burn, stranger));
    expect(thrown).toBeInstanceOf(HttpError);
    expect(thrown).toMatchObject({ status: 403, message: expect.stringMatching(/creator/) });
  });

  it("asks for the key of an encrypted clip, by its own code, where the key would do", () => {
    expect(thrownBy(() => assertCan("edit", encrypted, creator))).toMatchObject({
      status: 403,
      code: "keyRequired",
    });
    expect(thrownBy(() => assertCan("changeEncryption", encrypted, stranger))).toMatchObject({
      code: "deniedChangeEncryption",
    });
  });

  it("lets only the creator read a burn-after-read clip's text unrevealed", () => {
    expect(canReadText(normal, stranger)).toBe(true);
    expect(canReadText(burn, stranger)).toBe(false);
    expect(canReadText(burn, creator)).toBe(true);
  });

  it("lets only a request proving its key read an encrypted clip", () => {
    expect(canReadText(encrypted, creator)).toBe(false);
    expect(canReadText(encrypted, { owner: false, provesKey: true })).toBe(true);
  });
});

describe("requesterOf", () => {
  const token = randomOwnerToken();
  const ownedInSlots = clipRow({ ...IN_SLOTS, owner_token_hash: hashSecret(token) });
  const sending = (headers: Record<string, string>) => new Request("http://x", { headers });

  // [case, clip, headers sent, who the request is]
  it.each([
    ["no one, with nothing sent", ownedInSlots, {}, stranger],
    ["the creator, by its token", ownedInSlots, { [OWNER_TOKEN_HEADER]: token }, creator],
    [
      "proving the key, by its write proof",
      ownedInSlots,
      { [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof },
      { owner: false, provesKey: true },
    ],
    [
      "the creator proving the key",
      ownedInSlots,
      { [OWNER_TOKEN_HEADER]: token, [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof },
      { owner: true, provesKey: true },
    ],
    [
      "proving the key, by its write proof beside another key's",
      ownedInSlots,
      { [CLIP_KEY_PROOF_HEADER]: keyProofHeader([SAVE_CASE.otherKeyProof, SAVE_CASE.keyProof]) },
      { owner: false, provesKey: true },
    ],
    [
      "proving nothing, by another key's proof",
      ownedInSlots,
      { [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.otherKeyProof },
      stranger,
    ],
    [
      "proving nothing of a plain clip",
      clipRow(),
      { [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof },
      stranger,
    ],
    [
      "no one, on a name with no clip",
      null,
      { [OWNER_TOKEN_HEADER]: token, [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof },
      stranger,
    ],
  ])("is %s", (_, clip, headers, requester) => {
    expect(requesterOf(clip, sending(headers))).toEqual(requester);
  });

  it.each([
    ["a plain clip", clipRow()],
    ["a name with no clip", null],
  ])("reads no proof sent about %s, a malformed one included", (_, clip) => {
    const malformed = sending({ [CLIP_KEY_PROOF_HEADER]: "not a proof" });
    expect(requesterOf(clip, malformed)).toEqual(stranger);
  });

  it("refuses more proofs than a device sends", () => {
    const proofs = [SAVE_CASE.otherKeyProof, SAVE_CASE.otherKeyProof, SAVE_CASE.keyProof];
    const many = sending({ [CLIP_KEY_PROOF_HEADER]: keyProofHeader(proofs) });
    expect(thrownBy(() => requesterOf(ownedInSlots, many))).toEqual(
      new HttpError(400, `${CLIP_KEY_PROOF_HEADER} must be up to ${MAX_KEY_PROOFS} key proofs`),
    );
  });

  it("refuses a proof not of a key's form", () => {
    const malformed = sending({ [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof.slice(1) });
    expect(thrownBy(() => requesterOf(ownedInSlots, malformed))).toEqual(
      new HttpError(400, `${CLIP_KEY_PROOF_HEADER} must be a key proof`),
    );
  });
});
