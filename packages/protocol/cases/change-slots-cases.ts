import {
  CHANGE_CASE,
  extend,
  halfHour,
  remove,
  type ChangeCase,
  type ChangeCaseOutcome,
  type ClipChange,
} from "./change-case-parts.ts";
import { SLOTS_REQUESTERS, type SlotsRequester } from "./save-case-parts.ts";

/** An encrypted clip, under `CHANGE_CASE.keyId`, its first file `CHANGE_CASE.fileId`. */
const encrypted = { keyId: CHANGE_CASE.keyId, files: 1 } as const;

/**
 * What each requester of an encrypted clip gets, by the change: without the key's
 * proof, only the creator's changes that touch no text are taken (`canDo`); with it, as on any
 * clip.
 */
const BY_SLOTS_REQUESTER: [
  string,
  ClipChange,
  { burnAfterRead?: boolean },
  Record<SlotsRequester, ChangeCaseOutcome>,
][] = [
  [
    "time added",
    extend,
    {},
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "done",
      "the creator": "done",
      "the creator with the key": "done",
    },
  ],
  [
    "a new lifetime",
    halfHour,
    {},
    {
      // Asked as a change of its expiry first (`changeFreshClip`), which the key would allow.
      "a stranger": "keyRequired",
      "a stranger with the key": "deniedChangeLifetime",
      "the creator": "done",
      "the creator with the key": "done",
    },
  ],
  [
    "delete",
    { kind: "delete" },
    {},
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "done",
      "the creator": "done",
      "the creator with the key": "done",
    },
  ],
  [
    "delete of one burning after reading",
    { kind: "delete" },
    { burnAfterRead: true },
    {
      // Told nothing of burning without the key: refused as the delete of one that doesn't burn.
      "a stranger": "keyRequired",
      "a stranger with the key": "deniedDelete",
      "the creator": "done",
      "the creator with the key": "done",
    },
  ],
  [
    "reveal",
    { kind: "reveal", expectKeyId: CHANGE_CASE.keyId },
    {},
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "done",
      "the creator": "keyRequired",
      "the creator with the key": "done",
    },
  ],
  [
    "reveal of one burning after reading",
    { kind: "reveal", expectKeyId: CHANGE_CASE.keyId },
    { burnAfterRead: true },
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "burned",
      "the creator": "keyRequired",
      "the creator with the key": "done",
    },
  ],
  [
    "removal of a file",
    remove,
    {},
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "done",
      "the creator": "keyRequired",
      "the creator with the key": "done",
    },
  ],
];

/** The changes of an encrypted clip, which `CHANGE_CASES` holds. */
export const CHANGE_SLOTS_CASES: ChangeCase[] = BY_SLOTS_REQUESTER.flatMap(
  ([what, change, clip, outcomes]) =>
    Object.entries(SLOTS_REQUESTERS).map(([who, requester]) => ({
      when: `${who}'s ${what} on an encrypted clip`,
      clip: { ...encrypted, ...clip, ...requester },
      change,
      outcome: outcomes[who as SlotsRequester],
    })),
);
