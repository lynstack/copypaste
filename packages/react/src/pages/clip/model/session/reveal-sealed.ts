import { clipKeyLockOf } from "#/entities/clip";
import { api } from "#/shared/api";
import { BURN_FILE_GRACE_MINUTES } from "#/shared/config";
import { ShownError } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import type { RevealedInTab } from "./clip-in-tab";
import type { ClipSession } from "./clip-session";
import { refusedForItsKey } from "../text/save-errors";

/** How long a reveal is retried: a minute less than the server keeps the clip it burned. */
const REVEAL_RESEND_FOR_MS = (BURN_FILE_GRACE_MINUTES - 1) * 60_000;

/**
 * Reveals the sealed clip shown, through `actInTab`; resolves false, sending nothing, while none
 * is sealed. An encrypted clip is revealed proving its key, which the tab proves to be shown it
 * sealed: the session's, else the one at hand (`keyAtHandFor`), which the session takes first, so
 * it is opened under it. Burned only under the key the clip was shown under: one changed since is
 * refused, deleting nothing, and the clip is loaded again. Burned, it shows on every page of the
 * tab (`ClipInTab.shareRevealed`); one another page of the tab burned while this waited its turn
 * sends nothing, shown here as there.
 */
export function revealSealed(
  session: ClipSession,
  actInTab: (fn: () => Promise<void>) => Promise<boolean>,
): Promise<boolean> {
  const { state, display, slug, inTab } = session;
  // Only a sealed clip offers to reveal: it names the one shown.
  const { phase } = state;
  if (phase.kind !== "sealed") return Promise.resolve(false);
  const shown = phase.clip;
  const sealed = { slug, createdAt: shown.createdAt };
  const reveal = { expectKeyId: shown.keyId };
  return actInTab(async () => {
    // Held by the tab, its proof goes with the reveal: the session's, else one at hand.
    const atHand = state.key ? null : await session.keys.keyAtHandFor(clipKeyLockOf(shown));
    if (atHand && !state.key) state.setKey(atHand);
    // A reveal whose response was lost is retried, and the server responds with the clip as it
    // burned for this reader.
    const res = await inTab
      .send(
        { kind: "reveal" },
        () => {
          // Burned by a reveal of another page that was sent first: its response shows here too.
          if (inTab.burnedHere(shown.createdAt)) return () => Promise.resolve(null);
          return async (idempotencyKey) => {
            const res = await api.reveal(sealed, reveal, { idempotencyKey });
            // Before the lane's next reveal is built, which then sends nothing.
            if (res.burned) inTab.noteRevealBurned(shown.createdAt);
            return res;
          };
        },
        // The server responds to a retry only while the clip's files can still be fetched.
        { forMs: REVEAL_RESEND_FOR_MS },
      )
      .catch((err: unknown) => {
        if (!refusedForItsKey(err)) throw err;
        // Under another key since: loaded again, locked on it until its new key opens it.
        void session.loader.reload();
        throw new ShownError((m) => m.clip.sealed.keyChanged);
      });
    if (!res) return;
    if (!res.burned) return display.apply(res.clip);
    // The server's clock: the files' download links expire by it.
    const burnedAt = serverNow();
    const revealed = { clip: res.clip, key: state.heldKey, burnedAt };
    // Shared though it couldn't show here: the tab's other pages, which send nothing now, try it.
    const opened = await showRevealed(session, revealed).catch((err: unknown) => {
      inTab.shareRevealed(revealed);
      throw err;
    });
    inTab.shareRevealed(opened);
  });
}

/**
 * Shows the clip a session in this tab revealed and burned, read-only, opened under `revealed`'s
 * key (or, with none, one the tab or device holds for it), then forgets the keys the tab holds
 * for the name and the one the device keeps for the clip (`KeyMemory.ended`): deleted from the
 * server, it needs none to open again. Resolves `revealed` with the key that opened it, for the
 * tab's other pages.
 */
export async function showRevealed(
  session: ClipSession,
  revealed: RevealedInTab,
): Promise<RevealedInTab> {
  const { state, autosave, display } = session;
  const { clip, key, burnedAt } = revealed;
  if (key) state.setKey(key);
  autosave.stop();
  state.setBurnedAt(burnedAt);
  await display.apply(clip);
  const opened = { ...revealed, key: state.heldKey };
  session.keys.forgetAllKeys();
  return opened;
}

/**
 * Shows the clip `revealed` on a page of the tab that has none of its own to show: one sealed or
 * locked on that clip, or told it ended (by that reveal, heard before its response), or one that
 * found the name empty with nothing typed and no passphrase chosen (its load ran after the burn,
 * before the reveal's response arrived). Any other page keeps what it shows.
 */
export async function takeRevealed(session: ClipSession, revealed: RevealedInTab) {
  const { phase, doc, key } = session.state;
  const sealedOnIt = phase.kind === "sealed" && phase.clip.createdAt === revealed.clip.createdAt;
  // Locked on it, as its locked form tells no burn: the reveal opened it, under the tab's key.
  const lockedOnIt = phase.kind === "locked" && phase.on.createdAt === revealed.clip.createdAt;
  // Told it ended before the reveal's response arrived: the reveal that ended it was this tab's.
  const endedByIt = phase.kind === "gone" && phase.of === revealed.clip.createdAt;
  // Text typed, or a passphrase chosen for the clip to come, belongs to the free name.
  const untouchedFreeName = phase.kind === "new" && doc.text === "" && !key;
  if (sealedOnIt || lockedOnIt || endedByIt || untouchedFreeName) {
    await showRevealed(session, revealed);
  }
}
