import { SAVE_CASE } from "./save-cases.ts";
import type { SaveClipRequest } from "../src/api/index.ts";

/**
 * The clip a catch-up case finds: its text last saved whole with its state (and the snapshot
 * a device sends with it) or without, and how many appends came on top since.
 */
export type CatchUpCaseClip = { stored: "with state" | "text only"; appendsSince: number };

/**
 * The catch-up a stale refusal carries: how many updates on top of the snapshot it hands back;
 * null when it hands none.
 */
type CatchUpCaseOutcome = { updates: number } | null;

export type CatchUpCase = {
  when: string;
  clip: CatchUpCaseClip;
  /** Each over the version before the clip's, by the creator, which no save beside it wrote. */
  body: Partial<SaveClipRequest>;
  outcome: CatchUpCaseOutcome;
};

const { createdAt, otherCreatedAt, keyId, saveId } = SAVE_CASE;

/**
 * A text save typed on the unencrypted clip made at `SAVE_CASE.createdAt`, missing its last write.
 */
const behindText = {
  content: "x",
  baseCreatedAt: createdAt,
  mustExist: true,
  expectKeyId: null,
  saveId,
} as const;

/**
 * What a whole save over a version its clip moved past is refused with (`refusedAsBehind`):
 * stale, carrying what the device lacks to catch up when it may read the text, of this clip, under
 * the key it saves with, and the clip's stored state has a snapshot. The route's tests and the
 * fake server the clip page's tests use both run every case. Whether an append is behind is
 * `APPEND_CASES`'s; one that is gets the same refusal (`refusedAsBehind`).
 */
export const CATCH_UP_CASES: readonly CatchUpCase[] = [
  {
    when: "text behind a state with two appends on top",
    clip: { stored: "with state", appendsSince: 2 },
    body: behindText,
    outcome: { updates: 2 },
  },
  {
    when: "text behind a whole save of the state",
    clip: { stored: "with state", appendsSince: 0 },
    body: behindText,
    outcome: { updates: 0 },
  },
  {
    // A text saved without its state clears it: no snapshot to merge onto, so the device loads.
    when: "text behind a text saved without its state",
    clip: { stored: "text only", appendsSince: 1 },
    body: behindText,
    outcome: null,
  },
  {
    when: "text typed on a clip made again under the name",
    clip: { stored: "with state", appendsSince: 1 },
    body: { ...behindText, baseCreatedAt: otherCreatedAt },
    outcome: null,
  },
  {
    // The version is checked before the key: behind, then the device learns the key changed.
    when: "text behind the clip, under a key it doesn't have",
    clip: { stored: "with state", appendsSince: 1 },
    body: { ...behindText, expectKeyId: keyId },
    outcome: null,
  },
];
