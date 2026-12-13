"use client";

import { useEffect, useEffectEvent } from "react";
import { useMessages } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import { useAnnouncement } from "#/shared/ui";
import { useExpiryPhase } from "./countdown";

/** How often the watch looks again once the expiry has passed, as a countdown ticks. */
const EXPIRED_TICK_MS = 1000;

/**
 * Watches the clip's expiry (null: kept while in use, never), on the page whether its expiry
 * shows or not: announces its last minute, and from the expiry on, on the server's clock, calls
 * `onExpire` every second until the page ends the clip or the expiry changes. Renders nothing.
 */
export function ExpiryWatch({
  expiresAt,
  onExpire,
}: {
  expiresAt: string | null;
  onExpire: () => void;
}) {
  const t = useMessages().clip.expiry;
  const phase = useExpiryPhase(expiresAt);
  useAnnouncement(phase === "soon" ? t.soonAnnouncement : "");
  const expire = useEffectEvent(onExpire);
  useEffect(() => {
    if (expiresAt === null) return;
    const at = Date.parse(expiresAt);
    let timer: ReturnType<typeof setTimeout>;
    // Looks again each second at most, so a correction of the server's clock is caught.
    const look = () => {
      const left = at - serverNow();
      if (left <= 0) expire();
      timer = setTimeout(look, left <= 0 ? EXPIRED_TICK_MS : Math.min(left, EXPIRED_TICK_MS));
    };
    look();
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return null;
}
