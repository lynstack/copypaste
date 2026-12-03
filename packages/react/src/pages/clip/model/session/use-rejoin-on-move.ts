"use client";

import { channelsAgainst } from "@copypaste/client/realtime";
import { useEffect, useEffectEvent, useRef } from "react";
import type { ClipChannel } from "#/shared/realtime";

/** A clip as the page last loaded it, as far as which channels it is on. */
export type LoadedClip = {
  createdAt: string;
  burnAfterRead: boolean;
  keyId: string | null;
  /** `ClipMeta.channel`; null where the page knows the clip by its locked form alone. */
  channel: string | null;
};

/**
 * The channels `loaded` names, when they are not the ones `joined` granted of the same clip,
 * burn-after-read setting and key (`channelsAgainst`: "moved"); else null.
 */
function movedTo(joined: ClipChannel["forClip"] | null, loaded: LoadedClip | null) {
  if (joined === null || loaded === null) return null;
  return channelsAgainst(joined, loaded) === "moved" ? loaded.channel : null;
}

/**
 * Joins again (`rejoin`) when the clip, as last loaded, names other channels (`channel`) than those
 * joined of it: a read link given, replaced or turned off moves them, cutting off every device a
 * link's holder could still hear. Once for each move, so a grant newer than the load waits for the
 * load its join brings; a move back to channels left before is a move again. Nothing while either
 * is unnamed (a join of the notices alone, a clip known by its locked form), or while they differ
 * in clip, burn-after-read or key, for which the channel joins again on its own.
 */
export function useRejoinOnMove(
  joined: ClipChannel["forClip"] | null,
  loaded: LoadedClip | null,
  rejoin: () => void,
) {
  const movedFor = useRef<string | null>(null);
  const rejoinNow = useEffectEvent(rejoin);
  const movesTo = movedTo(joined, loaded);
  const joinedChannel = joined?.channel ?? null;
  const onLoadedChannels = joinedChannel !== null && joinedChannel === loaded?.channel;
  useEffect(() => {
    if (onLoadedChannels) movedFor.current = null;
    if (movesTo === null || movesTo === movedFor.current) return;
    movedFor.current = movesTo;
    rejoinNow();
  }, [movesTo, onLoadedChannels]);
}
