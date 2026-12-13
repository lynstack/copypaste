/**
 * A write a session in this tab sends for the clip through the tab's outbox (`ClipInTab.outbox`),
 * which every session in this tab sees until the server responds to it: a change of burn-after-read
 * to `value`, or of the expiry to `expiresAt` (null: kept while in use), each on the clip made
 * at `createdAt`; of the encryption; a deletion; or a reveal. A change of encryption's `toNewKey`
 * is true when it puts the clip under a new key (turning encryption on, or re-keying), false when
 * it doesn't (turning encryption off, or adding a key slot).
 */
export type TabWrite =
  | { kind: "burn"; value: boolean; createdAt: string }
  | { kind: "expiry"; expiresAt: string | null; createdAt: string }
  | { kind: "encryption"; toNewKey: boolean }
  | { kind: "delete" }
  | { kind: "reveal" };

/** A change of burn-after-read, as the tab's outbox holds it. */
export type BurnChange = Extract<TabWrite, { kind: "burn" }>;

/** A change of the expiry, as the tab's outbox holds it. */
export type ExpiryChange = Extract<TabWrite, { kind: "expiry" }>;
