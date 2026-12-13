"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on while `active`, where the browser lets a page (`navigator.wakeLock`): a
 * phone that turns its screen off stops the page, and with it a file on its way. The browser
 * releases the lock whenever the page is hidden, so it is asked again each time it shows.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (taken) => {
          if (done) void taken.release();
          else lock = taken;
        },
        // Refused (low battery, a policy): the transfer goes on, the screen may turn off.
        () => {},
      );
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [active]);
}
