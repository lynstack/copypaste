"use client";

import { LINK_KINDS, SENDING_LINK_KINDS, type LinkKind } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { useDevicesCount } from "./device-list";
import { PANEL_ROW } from "./panel-rows";
import { slotOfKind } from "../../model/session/key-slot-actions";
import type { ClipSessionHandle } from "../../model/session/use-clip-session";
import { useHolderLink } from "../../model/session/use-holder-link";
import { useWaitingEntries } from "../../model/text/use-pending-entries";

/** Each kind of link's row, by which the panel's open row says it is shown. */
export const LINK_ROWS = {
  read: PANEL_ROW.readLink,
  write: PANEL_ROW.writeLink,
} satisfies Record<LinkKind, string>;

/**
 * Whether the entries sent into `clip` open only with a link of `kind`'s secret: those of an
 * encrypted clip, sealed with their write-only link's (`EntryKeys.openerOf`). An unencrypted
 * clip's are taken as written, whatever became of their link.
 */
export const entriesOpenedByLinks = (kind: LinkKind, clip: { keyId: string | null }) =>
  SENDING_LINK_KINDS.includes(kind) && clip.keyId !== null;

/** What the clip's settings show and do: the page's sheet and its header's buttons alike. */
export type ClipSettingsProps = {
  handle: ClipSessionHandle;
  /** What this tab may change of the clip, or of the clip it is about to make. */
  may: { changeEncryption: boolean; changeBurn: boolean };
  /** Burn after read is on, or chosen for the clip about to be made. */
  burnOn: boolean;
  /** Files keep the key from changing: they were sealed under it. */
  keyChangeBlocked: boolean;
  /** The clip's link and title to open it elsewhere by; null where the page offers no sharing. */
  sharing: { url: string; title: string } | null;
};

/**
 * The settings' summaries and the clip's links, read for the open row (`openRow`): a link's
 * list loads only while its row shows.
 */
export function useClipSettings(
  { handle, keyChangeBlocked }: ClipSettingsProps,
  openRow: string | null,
) {
  const m = useMessages();
  const t = m.clip;
  const { session, view, channel } = handle;
  const { clip, held } = view;
  const devicesCount = useDevicesCount(channel.devices);

  const opensWith = held && [
    ...(slotOfKind(held, "passphrase") ? [t.encryption.passphrase] : []),
    ...(slotOfKind(held, "link") ? [t.encryption.secretLink] : []),
  ];
  // A clip that burns after reading holds no link; an encrypted one's is made and opened under
  // the key the tab holds, as the panel shows only once it does.
  const linkable = clip !== null && !clip.burnAfterRead ? clip : null;
  const linksOf = {
    read: useHolderLink("read", linkable, held, openRow === LINK_ROWS.read),
    write: useHolderLink("write", linkable, held, openRow === LINK_ROWS.write),
  } satisfies Record<LinkKind, unknown>;
  /** How many links of `kind` the clip holds: its row's, once it opened; else the clip's own. */
  const linkCount = (kind: LinkKind) => {
    const { state } = linksOf[kind];
    return state.phase === "shown"
      ? state.links.length
      : (clip?.links.filter((link) => link.kind === kind).length ?? 0);
  };
  return {
    session,
    view,
    channel,
    /** How the clip opens, in words, or Off. */
    encryptionSummary: opensWith ? opensWith.join(" · ") : t.encryption.off,
    /** Why the key can't change now; null when it can. */
    blockedReason: keyChangeBlocked ? t.editor.removeFilesToEncrypt : null,
    devicesCount,
    linkable,
    linksOf,
    linkCount,
    linkSummary: (kind: LinkKind) => {
      const count = linkCount(kind);
      return count === 0 ? m.links.panel.off : m.links.panel.on(count);
    },
    /** Some link of the clip's would get a new one with a change of its key (`saveUnderKey`). */
    holdsLinks:
      clip !== null && LINK_KINDS.some((kind) => linksOf[kind].holds(clip.links, clip.version)),
    waiting: useWaitingEntries(session),
  };
}

export type ClipSettings = ReturnType<typeof useClipSettings>;
