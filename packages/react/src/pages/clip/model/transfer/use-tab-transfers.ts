"use client";

import type { DirectSignal } from "@copypaste/protocol/api";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { ShowingPage, TabTransfers, TransferEntry } from "./tab-transfers";
import type { HistoryItem } from "./transfer-history";

/**
 * Has this page carry the tab's transfers while it shows the clip `clip` (null: none, or a free
 * name) and its channel is `live`, which it then sends on, and holds the bytes of those sent to a
 * device not `present` on it. Returns the transfers, and those kept as the clip's history, as
 * every page of the tab shows them.
 */
export function useTabTransfers(
  transfers: TabTransfers,
  page: {
    clip: string | null;
    presenceKey: string;
    send: (signal: DirectSignal) => boolean;
    key: ShowingPage["key"];
    expiresAt: string | null;
    keptDays: number | null;
    encrypted: boolean;
    deviceName: ShowingPage["deviceName"];
    live: boolean;
    present: readonly string[];
  },
): { entries: TransferEntry[]; history: readonly HistoryItem[] } {
  const { clip, presenceKey, send, key, expiresAt, keptDays, encrypted, live } = page;
  // Read when a transfer starts or changes, so the latest list names each device.
  const deviceName = useEffectEvent(page.deviceName);
  useEffect(() => {
    // Until the channel lets this device in, what it sends goes nowhere: a `here` would be lost.
    if (clip === null || !live) return;
    const shown = { clip, presenceKey, send, key, expiresAt, keptDays, encrypted, deviceName };
    return transfers.show(shown);
  }, [transfers, clip, presenceKey, send, key, expiresAt, keptDays, encrypted, live]);

  const present = page.present.join(" ");
  useEffect(
    () => transfers.present(present === "" ? [] : present.split(" ")),
    [transfers, present],
  );

  const list = () => transfers.list;
  const past = () => transfers.history;
  const entries = useSyncExternalStore(transfers.subscribe, list, list);
  const history = useSyncExternalStore(transfers.subscribe, past, past);
  return { entries, history };
}
