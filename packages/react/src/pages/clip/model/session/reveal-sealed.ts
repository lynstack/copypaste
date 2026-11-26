import { opensKeyCheck } from "#/entities/clip";
import { api, ApiError, type ClipSealed } from "#/shared/api";
import { BURN_FILE_GRACE_MINUTES } from "#/shared/config";
import { deriveKey, passphraseSource, type SourcedKey } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import { serverNow } from "#/shared/lib";
import type { RevealedInTab } from "./clip-in-tab";
import type { ClipSession } from "./clip-session";

/** How long a reveal goes again: a minute less than the server keeps the clip it burned. */
const REVEAL_RESEND_FOR_MS = (BURN_FILE_GRACE_MINUTES - 1) * 60_000;

/** A sealed clip and the key, a passphrase's or a link's, that opened its key check. */
export type CheckedKey = { clip: ClipSealed; key: SourcedKey };

/**
 * Reveals the sealed clip shown, through `actInTab`; resolves false, sending nothing, while none
 * is sealed. `checked`: the sealed clip a passphrase's key was checked against
 * (`revealUnderPassphrase`), which the reveal names in place of the one shown, and opens under
 * that key. Burned only under the key the clip it names was shown under: one changed since is
 * refused, deleting nothing, and the clip is loaded again. Burned, it shows on every page of the
 * tab (`ClipInTab.shareRevealed`); one another page of the tab burned while this waited its turn
 * sends nothing, shown here as there.
 */
export function revealSealed(
  session: ClipSession,
  actInTab: (fn: () => Promise<void>) => Promise<boolean>,
  checked?: CheckedKey,
): Promise<boolean> {
  const { state, display, slug, inTab } = session;
  // Only a sealed clip offers to reveal: it names the one shown.
  const { phase } = state;
  if (phase.kind !== "sealed") return Promise.resolve(false);
  const shown = checked?.clip ?? phase.clip;
  const sealed = { slug, createdAt: shown.createdAt };
  const reveal = { expectSalt: shown.salt };
  return actInTab(async () => {
    // A reveal whose answer was lost goes again, and the server answers it with the clip as it
    // burned for this reader.
    const res = await inTab
      .send(
        { kind: "reveal" },
        () => {
          // Burned by a reveal of another page that went first: its answer shows here too.
          if (inTab.burnedHere(shown.createdAt)) return () => Promise.resolve(null);
          return async (idempotencyKey) => {
            const res = await api.reveal(sealed, reveal, { idempotencyKey });
            // Before the lane's next reveal is built, which then sends nothing.
            if (res.burned) inTab.noteRevealBurned(shown.createdAt);
            return res;
          };
        },
        // The server answers it again only while the clip's files can still be fetched.
        { forMs: REVEAL_RESEND_FOR_MS },
      )
      .catch((err: unknown) => {
        if (!(err instanceof ApiError && err.code === "encryption")) throw err;
        // Sealed under another key since: shown as it is now, to reveal for its new passphrase.
        void session.loader.reload();
        throw new ShownError((m) => m.clip.sealed.keyChanged);
      });
    if (!res) return;
    // Opened under the key checked, as an unlock would: the clip as revealed is under it.
    if (checked && !state.key && res.clip.salt === shown.salt) state.setKey(checked.key);
    if (!res.burned) return display.apply(res.clip);
    // The server's clock: the files' download links expire by it.
    const burnedAt = serverNow();
    const revealed = { clip: res.clip, key: state.sourcedKey, burnedAt };
    // Shared though it couldn't show here: the tab's other pages, which send nothing now, try it.
    const opened = await showRevealed(session, revealed).catch((err: unknown) => {
      inTab.shareRevealed(revealed);
      throw err;
    });
    inTab.shareRevealed(opened);
  });
}

/**
 * Shows the clip a session of the tab revealed and burned, read-only, opened under `revealed`'s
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
  const opened = { ...revealed, key: state.sourcedKey };
  session.keys.forgetAllKeys();
  return opened;
}

/**
 * Shows the clip `revealed` on a page of the tab that has none of its own to show: one sealed on
 * that clip, or one that found the name empty with nothing typed and no passphrase chosen (its
 * load ran after the burn, before the reveal's answer came). Any other page keeps what it shows.
 */
export async function takeRevealed(session: ClipSession, revealed: RevealedInTab) {
  const { phase, doc, key } = session.state;
  const sealedOnIt = phase.kind === "sealed" && phase.clip.createdAt === revealed.clip.createdAt;
  // Words typed, or a passphrase chosen for the clip to come, belong to the free name.
  const untouchedFreeName = phase.kind === "new" && doc.text === "" && !key;
  if (sealedOnIt || untouchedFreeName) await showRevealed(session, revealed);
}

/**
 * Reveals the sealed, encrypted clip shown (by `reveal`, `revealSealed`) once the key `passphrase`
 * makes opens its key check, showing it under that key. Resolves false, revealing nothing, when
 * it doesn't open it (or no encrypted clip is sealed), for the form to say so; true once the
 * reveal ran, or when deriving the key failed, which a notice says.
 */
export async function revealUnderPassphrase(
  session: ClipSession,
  passphrase: string,
  reveal: (checked: CheckedKey) => Promise<boolean>,
): Promise<boolean> {
  const { state } = session;
  const { phase } = state;
  if (phase.kind !== "sealed" || phase.clip.keyKind !== "passphrase") return false;
  const { clip } = phase;
  let key: CryptoKey;
  try {
    key = await deriveKey(passphrase, clip.salt, clip.kdfIterations);
  } catch {
    // Web Crypto's own error names an algorithm, not what to do.
    state.notify((m) => m.clip.locked.cantDerive);
    return true;
  }
  if (!(await opensKeyCheck(key, clip.keyCheck))) return false;
  await reveal({
    clip,
    key: { key, salt: clip.salt, source: passphraseSource(clip.kdfIterations) },
  });
  return true;
}
