import { canDo, type ClipAction, type ClipKind, type Requester } from "@copypaste/core/access";

/** What a tab knows of a clip it loaded that `canDo` asks of it. */
type LoadedClip = {
  burnAfterRead: boolean;
  encrypted: boolean;
  isOwner: boolean;
  keyId: string | null;
};

/** The key a tab holds for a clip, by its id; null: none. */
type TabKey = { keyId: string } | null;

/** The kind of clip `clip` is, as `canDo` asks it, as the server returned it. */
export const clipKindOf = (clip: Omit<LoadedClip, "isOwner" | "keyId">): ClipKind => ({
  burnAfterRead: clip.burnAfterRead,
  encrypted: clip.encrypted,
});

/**
 * Who this tab is to `clip`: its creator when the server said so, proving the key of an encrypted
 * clip when it holds that key (`held`), whose write proof each of its calls sends.
 */
export const tabRequester = (clip: LoadedClip | null, held: TabKey): Requester => ({
  owner: clip?.isOwner ?? false,
  provesKey: !!clip?.encrypted && held !== null && held.keyId === clip.keyId,
});

/**
 * Whether this tab, holding the key `held` (null: none), may do `action` to `clip` as it loaded it
 * (`canDo`); null: no clip yet.
 */
export const tabMay = (action: ClipAction, clip: LoadedClip | null, held: TabKey): boolean =>
  canDo(action, clip && clipKindOf(clip), tabRequester(clip, held));
