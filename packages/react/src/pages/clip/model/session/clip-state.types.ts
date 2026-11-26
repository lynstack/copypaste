import type { ClipFile, ClipPayload, ClipSealed } from "#/shared/api";
import type { KeySource } from "#/shared/crypto";
import type { Message } from "#/shared/i18n";
import type { Notice } from "#/shared/ui";
import type { BurnChange, ExpiryChange, TabWrite } from "./tab-write";
import type { SaveState } from "../text/autosave";
import type { Rescued } from "../text/rescued";

export type Phase =
  | { kind: "loading" }
  | { kind: "new" }
  /**
   * `clip`: the sealed clip shown, its reveal naming which one it is and the key it is under
   * (`sealedPhase`); `keyAtHand`: this device keeps, this tab holds, or the page's link makes that
   * key (`KeyMemory.keyAtHandFor`), so its reveal asks for no passphrase or link.
   */
  | { kind: "sealed"; clip: ClipSealed; keyAtHand: boolean }
  /** `interrupted`: locked while its text was shown, so keys may still be on their way to it. */
  | { kind: "locked"; interrupted: boolean }
  | { kind: "ready" }
  | { kind: "gone"; reason: Message }
  | { kind: "error"; message: Message };

export type ClipFields = {
  phase: Phase;
  clip: ClipPayload | null;
  files: ClipFile[];
  key: CryptoKey | null;
  salt: string | null;
  /** What `key` was made from; null exactly when there is no key. */
  keySource: KeySource | null;
  /** Whether this device keeps the key, to open the clip without its passphrase after a reload. */
  keyRemembered: boolean;
  /** When (epoch ms, server clock) this reader revealed, and so deleted, a burn-after-read clip. */
  burnedAt: number | null;
  /** Why the clip stopped existing while open; the text stays readable. */
  ended: Message | null;
  rescued: Rescued | null;
  /**
   * Words given up that a save in flight carries, offered once it is refused
   * (`WordRescue.rescueOnceSaved`).
   */
  awaitingSave: Rescued | null;
  /** Words an earlier load of this tab kept sealed under a key the clip no longer uses. */
  lockedDraft: boolean;
  /**
   * The encryption a change this tab is saving gives the clip, until its answer comes: a fetch
   * finding the clip under it is this change, not another device's.
   */
  changingKey: { key: CryptoKey | null; salt: string | null } | null;
  /**
   * Burn-after-read the tab chose for a clip it has yet to create (`TabBurn.forNewClip`), which
   * its create carries.
   */
  burnForNewClip: boolean;
  /**
   * The tab's newest expiry change, shown over the server's expiry of the clip it was chosen for
   * until it settles; null while none is pending.
   */
  expiryGuess: ExpiryChange | null;
  /**
   * The tab's newest burn-after-read change, shown over the server's setting of the clip it was
   * chosen for until it settles; null while none is pending.
   */
  burnGuess: BurnChange | null;
  /**
   * The kind of the tab's oldest write that can't reach the server yet, and is being sent again
   * (`ClipInTab.stuckWrite`); null when none.
   */
  stuckWrite: TabWrite["kind"] | null;
  notices: Notice[];
  saveState: SaveState;
};

/**
 * What the clip page renders, unchanged until the state changes. Its `clip` shows a pending
 * expiry or burn-after-read change (`expiryGuess`, `burnGuess`); `serverClip`, like
 * `ClipState.clip`, doesn't.
 */
export type ClipSnapshot = Readonly<ClipFields> & {
  serverClip: ClipFields["clip"];
  text: string;
  burned: boolean;
  readOnly: boolean;
  /** Whether the text and files can be changed here. */
  editing: boolean;
};
