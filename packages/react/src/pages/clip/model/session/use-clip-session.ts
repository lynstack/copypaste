"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { clipLinkPath } from "#/entities/clip";
import type { ClipPayload } from "#/shared/api";
import { pagePath } from "#/shared/config";
import { pushLocation } from "#/shared/navigation";
import { ClipSession } from "./clip-session";
import type { Phase } from "./clip-state.types";
import { useCaretOnJoin } from "./use-caret-on-join";
import { useClipChannel } from "./use-clip-channel";

/**
 * Whether the clip, in each phase, joins its live-sync channel: once it exists, and on an unused
 * name too, to show the clip as soon as another device creates it.
 */
const JOINS_CHANNEL: Record<Phase["kind"], (clip: ClipPayload | null) => boolean> = {
  loading: () => false,
  new: () => true,
  sealed: () => false,
  locked: (clip) => clip !== null,
  ready: (clip) => clip !== null,
  gone: () => false,
  error: () => false,
};

/**
 * Opens the clip at `slug` for as long as the editor is mounted, and renders its state. Render
 * the editor with `key={slug}` so another clip starts a fresh session. `linkSecret`: the secret
 * the page's link carries after the name (null: none), followed as it changes.
 */
export function useClipSession(slug: string, linkSecret: string | null) {
  const [session] = useState(
    () =>
      new ClipSession(
        slug,
        (name, secret) => pushLocation(pagePath(clipLinkPath(name, secret))),
        linkSecret,
      ),
  );
  const { state } = session;
  const view = useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot);

  useEffect(() => {
    session.open();
    return () => session.close();
  }, [session]);

  useEffect(() => session.followLink(linkSecret), [session, linkSecret]);

  const { phase, clip, serverClip, readOnly } = view;
  const channel = useClipChannel({
    slug,
    // As stored, not as a change on its way shows it: the server grants for the clip it holds.
    serverClip: serverClip && {
      createdAt: serverClip.createdAt,
      burnAfterRead: serverClip.burnAfterRead,
    },
    enabled: !readOnly && JOINS_CHANNEL[phase.kind](clip),
    isOwner: clip?.isOwner ?? false,
    onMessage: (msg) => void session.live.receive(msg),
    // Saves made while this device wasn't on the channel were missed.
    onCatchUp: () => void session.loader.reload(),
  });
  const { send, noteTyping, status, peers, presenceKey, devices, joinedFor } = channel;
  useEffect(() => {
    const live = status === "live";
    const othersListening = live && peers > 1;
    session.setChannel({ send, noteTyping, presenceKey, live, othersListening, joinedFor });
  });
  useCaretOnJoin(session, devices);

  return { session, view, channel };
}

export type ClipSessionHandle = ReturnType<typeof useClipSession>;
