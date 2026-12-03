"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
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
  // Locked on a clip it knows, its whole or its locked form: it hears it change, gone or re-keyed.
  locked: () => true,
  ready: (clip) => clip !== null,
  gone: () => false,
  error: () => false,
};

/**
 * Whether a page shown again in each phase (Next.js keeps it while another route shows) opens
 * the name afresh rather than resuming: once its clip is gone with nothing of it on screen, the
 * name may hold a new clip, or none.
 */
const REOPENS_WHEN_SHOWN_AGAIN: Record<Phase["kind"], boolean> = {
  loading: false,
  new: false,
  sealed: false,
  locked: false,
  ready: false,
  gone: true,
  error: false,
};

/**
 * The clip the channel is for: the one the server returned, or, locked, the one it is locked on,
 * whose locked form doesn't say whether it burns after reading.
 */
function channelClipOf(phase: Phase, serverClip: ClipPayload | null) {
  const on = phase.kind === "locked" ? phase.on : null;
  if (on && serverClip?.createdAt !== on.createdAt) {
    return { createdAt: on.createdAt, burnAfterRead: false, keyId: on.keyId, channel: null };
  }
  return (
    serverClip && {
      createdAt: serverClip.createdAt,
      burnAfterRead: serverClip.burnAfterRead,
      keyId: serverClip.keyId,
      channel: serverClip.channel,
    }
  );
}

/**
 * Opens the clip at `slug` for as long as the editor is mounted, and renders its state. Render
 * the editor with `key={slug}` so another clip starts a fresh session. `linkSecret`: the secret
 * the page's link carries after the name (null: none), followed as it changes. `reopen`: called,
 * instead of opening the session, when the page is shown again in a phase that opens the name
 * afresh (`REOPENS_WHEN_SHOWN_AGAIN`); the caller mounts a new editor, with a new session.
 */
export function useClipSession(slug: string, linkSecret: string | null, reopen: () => void) {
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

  const reopenAfresh = useEffectEvent(reopen);
  useEffect(() => {
    // A first mount is in `loading`; only a page shown again can be in another phase here.
    const opensAfresh = REOPENS_WHEN_SHOWN_AGAIN[session.state.phase.kind];
    if (opensAfresh) return reopenAfresh();
    session.open();
    return () => session.close();
  }, [session]);

  useEffect(() => session.followLink(linkSecret), [session, linkSecret]);

  const { phase, clip, serverClip, readOnly } = view;
  const channel = useClipChannel({
    slug,
    // As stored, not as a change in flight shows it: the server grants for the clip it holds.
    serverClip: channelClipOf(phase, serverClip),
    // The key whose proof the grant carries: one taken since joins again, with a grant for it.
    provenKeyId: view.held?.keyId ?? null,
    // A page locked shows no unencrypted clip, whatever the server last said of the clip.
    plainAt: phase.kind !== "locked" && serverClip?.encrypted === false ? serverClip.version : null,
    enabled: !readOnly && JOINS_CHANNEL[phase.kind](clip),
    isOwner: clip?.isOwner ?? false,
    onMessage: (msg) => void session.live.receive(msg),
    // Saves made while this device wasn't on the channel were missed.
    onCatchUp: () => {
      void session.loader.reload();
      // News of entries sent meanwhile was missed too.
      session.entries.checkMissed();
    },
  });
  const { send, noteTyping, status, peers, presenceKey, devices, joinedFor } = channel;
  useEffect(() => {
    const live = status === "live";
    const othersListening = live && peers > 1;
    session.setChannel({ send, noteTyping, presenceKey, live, othersListening, joinedFor });
  });
  useCaretOnJoin(session, devices, joinedFor);

  return { session, view, channel };
}

export type ClipSessionHandle = ReturnType<typeof useClipSession>;
