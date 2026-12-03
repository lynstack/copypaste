"use client";

import { useEffect, useRef } from "react";
import type { ClipSession } from "./clip-session";

/**
 * Each device that joins learns where this caret is; those that leave take theirs. Joining the
 * channel itself, again too (as with a key just taken, which the others see no device join on),
 * this device asks the others where theirs are, once per channel joined (`joinedFor`).
 */
export function useCaretOnJoin(
  session: ClipSession,
  devices: readonly { key: string }[],
  joinedFor: unknown,
) {
  const deviceKeys = devices.map((d) => d.key).join(" ");
  const seen = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const keys = new Set(deviceKeys.split(" ").filter(Boolean));
    const joined = [...keys].some((key) => !seen.current.has(key));
    seen.current = keys;
    session.live.cursors.forgetDevicesGone(keys);
    if (joined) session.live.sendCursorAgain();
  }, [session, deviceKeys]);

  // Live on a channel it joined: its devices come before the channel says which clip it is for.
  const onChannel = joinedFor !== undefined && deviceKeys !== "";
  const askedOn = useRef<unknown>(undefined);
  useEffect(() => {
    if (!onChannel || askedOn.current === joinedFor) return;
    askedOn.current = joinedFor;
    session.live.askForCursors();
  }, [session, onChannel, joinedFor]);
}
