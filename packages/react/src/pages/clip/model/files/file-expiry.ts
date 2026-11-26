"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { isLiveFile, shownFileLiveness } from "#/entities/clip";
import type { ClipFile } from "#/shared/api";
import { serverNow } from "#/shared/lib";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The longest a timer waits before looking again: `setTimeout` overflows past ~24.8 days. */
const MAX_WAIT_MS = DAY_MS;

/** Whether `file`, an uploaded one, is past its expiry at `now` (ms, the server's clock). */
export const fileExpired = (file: ClipFile, now = serverNow()): boolean =>
  !isLiveFile(shownFileLiveness(file), now);

/** The files of `files` the clip still holds: those not in `expired` (`useExpiredFiles`). */
export const heldFiles = (files: readonly ClipFile[], expired: ReadonlySet<string>) =>
  files.filter((f) => !expired.has(f.id));

/** The file slots the site's file limit counts, as the panel shows them. */
export type FileSlots = {
  /** Files the clip still holds (`heldFiles`). */
  held: number;
  /** Those and the uploads under way, each of which counts. */
  taken: number;
};

/** The slots `held` files (`heldFiles`) and `uploading` uploads under way take. */
export const fileSlots = (held: readonly ClipFile[], uploading: number): FileSlots => ({
  held: held.length,
  taken: held.length + uploading,
});

/** The days `file` lasts from its upload, as the site set them then. */
export const daysFileLasts = (file: ClipFile): number =>
  Math.round((Date.parse(file.expiresAt) - Date.parse(file.createdAt)) / DAY_MS);

/** The earliest expiry among `files` still ahead of `now`, in ms; null when none is. */
function nextExpiry(files: readonly ClipFile[], now: number): number | null {
  const ahead = files.map((f) => Date.parse(f.expiresAt)).filter((at) => at > now);
  return ahead.length > 0 ? Math.min(...ahead) : null;
}

/**
 * The ids of `files` past their expiry, rendering again as each one passes it. `onExpire` is
 * called for each file that passes it while shown, never for one already past when first seen.
 */
export function useExpiredFiles(
  files: readonly ClipFile[],
  onExpire: (file: ClipFile) => void,
): ReadonlySet<string> {
  const [now, setNow] = useState(serverNow);
  const next = nextExpiry(files, now);

  const passed = useEffectEvent(() => {
    const at = serverNow();
    for (const f of files) if (fileExpired(f, at) && !fileExpired(f, now)) onExpire(f);
    setNow(at);
  });
  useEffect(() => {
    if (next === null) return;
    const wait = Math.min(Math.max(0, next - serverNow()), MAX_WAIT_MS);
    const timer = setTimeout(passed, wait);
    return () => clearTimeout(timer);
  }, [next, now]);

  return new Set(files.filter((f) => fileExpired(f, now)).map((f) => f.id));
}
