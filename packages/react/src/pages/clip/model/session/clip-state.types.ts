import type { ClipKeyLock } from "#/entities/clip";
import type { ClipFile, ClipPayload, ClipSealed } from "#/shared/api";
import type { HeldKey } from "#/shared/crypto";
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
   * (`sealedPhase`), which this tab proves when it has one: the server seals an encrypted clip
   * only to a reader proving its key, and responds to anyone else with its locked form.
   */
  | { kind: "sealed"; clip: ClipSealed }
  /**
   * `interrupted`: locked while its text was shown, so keys may still be arriving for it;
   * `on`: the clip it is locked on, and the key and slots that open it.
   */
  | { kind: "locked"; interrupted: boolean; on: LockedOn }
  | { kind: "ready" }
  /** `of`: the clip that ended while only its seal or its lock showed (its `createdAt`). */
  | { kind: "gone"; reason: Message; of?: string }
  | { kind: "error"; message: Message };

/**
 * An encrypted clip shown locked: which clip it is, at which version, and the key and slots that
 * open it.
 */
export type LockedOn = ClipKeyLock & { createdAt: string; version: number };

export type ClipFields = {
  phase: Phase;
  clip: ClipPayload | null;
  files: ClipFile[];
  /** The clip's key this session holds: its content key, key id, proof and slot opener. */
  held: HeldKey | null;
  /** Whether this device keeps the key, to open the clip without its passphrase after a reload. */
  keyRemembered: boolean;
  /** When (epoch ms, server clock) this reader revealed, and so deleted, a burn-after-read clip. */
  burnedAt: number | null;
  /** Why the clip stopped existing while open; the text stays readable. */
  ended: Message | null;
  rescued: Rescued | null;
  /**
   * Rescued text that a save in flight carries, offered once the save is refused
   * (`WordRescue.rescueOnceSaved`).
   */
  awaitingSave: Rescued | null;
  /**
   * Once the first load settled, whether drafts an earlier load kept sealed wait for a passphrase
   * of their own: sealed under a passphrase slot's key that the locked clip isn't waiting for
   * (`LockedDrafts.show`).
   */
  lockedDraft: boolean;
  /**
   * The encryption a change this tab is saving gives the clip, until its response arrives: a fetch
   * finding the clip under it is this change, not another device's.
   */
  changingKey: { key: CryptoKey | null; keyId: string | null } | null;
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
   * The kind of the tab's oldest write that can't reach the server yet, and is being retried
   * (`ClipInTab.stuckWrite`); null when none.
   */
  stuckWrite: TabWrite["kind"] | null;
  notices: Notice[];
  saveState: SaveState;
  /**
   * When (by this device's clock, ms) the server last answered a load of the clip: what the page
   * shows is the server's as of then, plus what was typed here. Null until the first answer.
   */
  loadedAt: number | null;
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
