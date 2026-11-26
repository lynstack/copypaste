"use client";

import { useEffect, useRef } from "react";
import type { ClipSession } from "./clip-session";

/** Each device that joins learns where this caret is; those that leave take theirs. */
export function useCaretOnJoin(session: ClipSession, devices: readonly { key: string }[]) {
  const deviceKeys = devices.map((d) => d.key).join(" ");
  const seen = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const keys = new Set(deviceKeys.split(" ").filter(Boolean));
    const joined = [...keys].some((key) => !seen.current.has(key));
    seen.current = keys;
    session.live.cursors.forgetDevicesGone(keys);
    if (joined) session.live.sendCursorAgain();
  }, [session, deviceKeys]);
}
