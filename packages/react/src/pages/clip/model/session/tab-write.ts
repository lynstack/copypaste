/**
 * A write a session of the tab sends for the clip through the tab's outbox (`ClipInTab.outbox`),
 * which every session of the tab sees until the server answers it: a change of burn-after-read
 * to `value`, or of the expiry to `expiresAt` (null: kept while in use), each on the clip made
 * at `createdAt`; of the encryption (`turnsOn`: to a key); a deletion; or a reveal.
 */
export type TabWrite =
  | { kind: "burn"; value: boolean; createdAt: string }
  | { kind: "expiry"; expiresAt: string | null; createdAt: string }
  | { kind: "encryption"; turnsOn: boolean }
  | { kind: "delete" }
  | { kind: "reveal" };

/** A change of burn-after-read, as the tab's outbox holds it. */
export type BurnChange = Extract<TabWrite, { kind: "burn" }>;

/** A change of the expiry, as the tab's outbox holds it. */
export type ExpiryChange = Extract<TabWrite, { kind: "expiry" }>;
