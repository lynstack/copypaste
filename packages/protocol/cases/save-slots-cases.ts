import {
  SAVE_CASE,
  SLOTS_REQUESTERS,
  text,
  turnBurnOn,
  type SaveCase,
  type SaveCaseOutcome,
  type SlotsRequester,
} from "./save-case-parts.ts";

const { keyId } = SAVE_CASE;

/**
 * What each requester of an encrypted clip gets, by what it saves: without the key's
 * proof, only the creator's change of burn-after-read is taken (`canDo`); with it, as on any
 * clip. A save that edits is asked about the edit
 * first, so a stranger without the key is told it needs the key before anything else.
 */
const BY_SLOTS_REQUESTER: [string, SaveCase["body"], Record<SlotsRequester, SaveCaseOutcome>][] = [
  [
    "text",
    { ...text, expectKeyId: keyId },
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "saved",
      "the creator": "keyRequired",
      "the creator with the key": "saved",
    },
  ],
  [
    "burn-after-read turned on",
    turnBurnOn,
    {
      "a stranger": "deniedChangeBurn",
      "a stranger with the key": "deniedChangeBurn",
      "the creator": "saved",
      "the creator with the key": "saved",
    },
  ],
  [
    // Asked as an edit first: burn-after-read with text is no change of the setting alone.
    "burn-after-read turned on with text",
    { ...text, expectKeyId: keyId, burnAfterRead: true, baseBurnVersion: 0 },
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "deniedChangeBurn",
      "the creator": "keyRequired",
      "the creator with the key": "saved",
    },
  ],
  [
    "an update appended",
    {
      update: "AQID",
      mustExist: true,
      baseVersion: 3,
      baseCreatedAt: text.baseCreatedAt,
      expectKeyId: keyId,
    },
    {
      "a stranger": "keyRequired",
      "a stranger with the key": "saved",
      "the creator": "keyRequired",
      "the creator with the key": "saved",
    },
  ],
];

/** The saves of an encrypted clip, an append among them, which `SAVE_CASES` holds. */
export const SAVE_SLOTS_CASES: SaveCase[] = [
  ...BY_SLOTS_REQUESTER.flatMap(([what, body, outcomes]) =>
    Object.entries(SLOTS_REQUESTERS).map(([who, requester]) => ({
      when: `${who}'s ${what} on an encrypted clip`,
      clip: { version: 3, encrypted: true, ...requester },
      body,
      outcome: outcomes[who as SlotsRequester],
    })),
  ),
  {
    when: "a stranger's text with the key on an encrypted burn-after-read clip",
    clip: { version: 3, owner: false, provesKey: true, encrypted: true, burnAfterRead: true },
    body: { ...text, expectKeyId: keyId },
    outcome: "deniedEdit",
  },
];
