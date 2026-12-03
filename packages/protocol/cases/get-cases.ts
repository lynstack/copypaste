import type { SlotsRequester } from "./save-case-parts.ts";

/**
 * The clip a load finds: unencrypted ("plain") or encrypted (under `SAVE_CASE.keyId`), burning
 * after reading.
 */
export type GetCaseClip = "plain" | "burning" | "encrypted" | "encrypted, burning";

/**
 * Who loads it: its creator or not, sending the write proof of the clip's key
 * (`SAVE_CASE.keyProof`), another key's, or none.
 */
export type GetCaseRequester = SlotsRequester | "a stranger with another key's proof";

export const GET_CASE_REQUESTERS: Readonly<
  Record<GetCaseRequester, { owner: boolean; proof: "the key's" | "another key's" | "none" }>
> = {
  "a stranger": { owner: false, proof: "none" },
  "a stranger with the key": { owner: false, proof: "the key's" },
  "a stranger with another key's proof": { owner: false, proof: "another key's" },
  "the creator": { owner: true, proof: "none" },
  "the creator with the key": { owner: true, proof: "the key's" },
};

export type GetCase = {
  clip: GetCaseClip;
  requester: GetCaseRequester;
  /**
   * What `GET /api/clip` returns: the clip whole (`ClipPayload`), its seal until revealed
   * (`ClipSealed`), or its locked form (`ClipLocked`).
   */
  answer: "whole" | "sealed" | "locked";
  /** Whether the load renews the clip when it is kept while in use (`find_and_renew_clip`). */
  renews: boolean;
};

type Answers = Record<GetCaseRequester, Pick<GetCase, "answer" | "renews">>;

const whole = { answer: "whole", renews: true } as const;
const sealed = { answer: "sealed", renews: true } as const;
// Its locked form tells nothing of burning, and one without the key can't keep it alive.
const locked = { answer: "locked", renews: false } as const;

/** What each requester gets of each clip; an unencrypted clip reads no proof. */
const ANSWERS: Record<GetCaseClip, Answers> = {
  plain: {
    "a stranger": whole,
    "a stranger with the key": whole,
    "a stranger with another key's proof": whole,
    "the creator": whole,
    "the creator with the key": whole,
  },
  burning: {
    "a stranger": sealed,
    "a stranger with the key": sealed,
    "a stranger with another key's proof": sealed,
    "the creator": whole,
    "the creator with the key": whole,
  },
  encrypted: {
    "a stranger": locked,
    "a stranger with the key": whole,
    "a stranger with another key's proof": locked,
    "the creator": locked,
    "the creator with the key": whole,
  },
  "encrypted, burning": {
    "a stranger": locked,
    "a stranger with the key": sealed,
    "a stranger with another key's proof": locked,
    "the creator": locked,
    "the creator with the key": whole,
  },
};

/**
 * Loading a clip (`GET /api/clip`): what each requester gets of each kind of clip, and whether
 * the load renews it. The route's tests and the clip page's fake server run every case's
 * response, the SQL tests every case's renewal, which reads the proof alone.
 */
export const GET_CASES: readonly GetCase[] = Object.entries(ANSWERS).flatMap(([clip, answers]) =>
  Object.entries(answers).map(([requester, answer]) => ({
    clip: clip as GetCaseClip,
    requester: requester as GetCaseRequester,
    ...answer,
  })),
);
