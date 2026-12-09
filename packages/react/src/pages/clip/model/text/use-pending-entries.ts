"use client";

import { useEffect, useSyncExternalStore } from "react";
import { SENDING_LINK_KINDS, tabMay } from "#/entities/clip";
import type { PendingEntries } from "./entry-merger";
import type { ClipSessionHandle } from "../session/use-clip-session";

const NONE = (): PendingEntries => null;

/**
 * How many entries sent into the clip this page read and hasn't merged (`EntryMerger.pending`):
 * those that wait, shown to copy or drop. Reads them only; `useEntryMerging` asks for them.
 */
export function useWaitingEntries(session: ClipSessionHandle["session"]): number {
  const pending = useSyncExternalStore(
    session.entries.subscribe,
    () => session.entries.pending,
    NONE,
  );
  return pending?.taken.count ?? 0;
}

/**
 * The entries sent into the clip this page read and hasn't merged (`EntryMerger.pending`), read
 * and merged whenever the clip may hold some: as it opens holding a link its holders send by, as
 * a response says it holds entries, under a key the tab just took, and once it may edit a clip it
 * couldn't. News of entries on its channel asks the same (`LiveText.receive`).
 */
export function useEntryMerging({ session, view }: ClipSessionHandle): PendingEntries {
  const { clip, held } = view;
  const pending = useSyncExternalStore(
    session.entries.subscribe,
    () => session.entries.pending,
    NONE,
  );
  const mayHold =
    clip !== null &&
    (clip.pendingEntries > 0 || clip.links.some((link) => SENDING_LINK_KINDS.includes(link.kind)));
  const mayEdit = view.phase.kind === "ready" && tabMay("edit", clip, held);
  const createdAt = clip?.createdAt ?? null;
  const keyId = held?.keyId ?? null;
  // How many each response says it holds: a save's tells of entries sent since, with no channel.
  const told = clip?.pendingEntries ?? 0;
  useEffect(() => {
    if (mayHold && mayEdit) void session.entries.readAndMerge();
  }, [session, mayHold, mayEdit, createdAt, keyId, told]);
  return pending;
}
