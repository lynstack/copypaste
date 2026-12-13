// What both ends of a transfer do alike: the handshake's code and keys, the other end's candidates
// held until this person confirmed the code, and a dropped connection waited for.

import {
  boxKeys,
  codeOf,
  fingerprintsOf,
  type KeyShare,
  type Transcript,
} from "@copypaste/crypto/direct-handshake";
import type { DirectBoxed } from "@copypaste/protocol/api";
import { boxReader, boxWriter } from "./box-reader";
import { gathered, type DirectCandidate } from "./peer";
import type { TransferLife, TransferTimers } from "./transfer-life";
import { CONNECT_MS, RECOVER_MS, type SignalLink } from "./transfer-state";

/**
 * The other end's candidates, added to `connection` only once this end's person confirmed the
 * code too: before, its address would reach a device no one checked.
 */
export function heldCandidates() {
  let held: DirectCandidate[] = [];
  /** The connection to add them to, once this person confirmed. */
  let connection: RTCPeerConnection | null = null;
  const addHeld = async () => {
    if (!connection) return;
    const adding = held;
    held = [];
    for (const candidate of adding) await connection.addIceCandidate(candidate);
  };
  return {
    /** The other end's, as its confirmation carried them. */
    received(candidates: readonly DirectCandidate[]) {
      held.push(...candidates);
      return addHeld();
    },
    /** This person confirmed: `to` may take them from now. */
    confirmed(to: RTCPeerConnection) {
      connection = to;
      return addHeld();
    },
  };
}

/**
 * How often a dropped connection restarts ICE while it stays down: at the drop the new network
 * is often not up yet, so the first restart finds no way.
 */
export const RESTART_EVERY_MS = 5_000;

/**
 * Watches `connection` while the file moves (`moving`): when it drops, tells `reconnecting`
 * (true) and calls `restart`, again every `RESTART_EVERY_MS`, and ends the transfer (`lost`)
 * unless it comes back within `RECOVER_MS`; when it does, tells `reconnecting` (false).
 */
export function watchConnection(
  connection: RTCPeerConnection,
  timers: TransferTimers,
  on: {
    moving: () => boolean;
    reconnecting: (down: boolean) => void;
    restart: () => void;
    lost: () => void;
  },
) {
  let giveUp: (() => void) | null = null;
  let restartAgain = () => {};
  const restart = () => {
    on.restart();
    restartAgain = timers.after(RESTART_EVERY_MS, restart);
  };
  connection.addEventListener("iceconnectionstatechange", () => {
    if (!on.moving()) return;
    const state = connection.iceConnectionState;
    const down = state === "disconnected" || state === "failed";
    if (down && !giveUp) {
      giveUp = timers.after(RECOVER_MS, on.lost);
      on.reconnecting(true);
      restart();
    } else if (!down && giveUp) {
      giveUp();
      giveUp = null;
      restartAgain();
      on.reconnecting(false);
    }
  });
}

/**
 * The fingerprints a description this end's browser made, or the other end sent, names (as
 * `fingerprintsOf`); throws when it names none clearly, which ends the transfer as `failed`
 * (`TransferLife.run`).
 */
export function fingerprintsIn(sdp: string | undefined): string[] {
  // A description always holds its SDP; the type allows none.
  const named = fingerprintsOf(sdp ?? "");
  if (!named) throw new Error("The description names no certificate clearly");
  return named;
}

/** What both ends hold once the handshake is checked: the code, and their boxes' keys. */
export type Handshake = {
  code: string;
  seal: ReturnType<typeof boxWriter>;
  open: ReturnType<typeof boxReader>;
};

/** The code and the box keys of `transcript`, for this end (`role`). */
export async function handshakeOf(
  transcript: Transcript,
  role: "sender" | "receiver",
  privateKey: KeyShare["privateKey"],
): Promise<Handshake> {
  const [code, keys] = await Promise.all([
    codeOf(transcript),
    boxKeys(transcript, role, privateKey),
  ]);
  return { code, seal: boxWriter(keys.seal), open: boxReader(keys.open) };
}

/**
 * Takes a box the other end sealed, opened as `opened` (null: refused): its person confirmed,
 * with its candidates; it ended; or its presence key changed (`onHere`). Returns a restart's box,
 * which each end takes its own way, and null for any other.
 */
export async function takeBox(
  opened: DirectBoxed | null,
  life: TransferLife,
  candidates: ReturnType<typeof heldCandidates>,
  onHere: (presenceKey: string) => void,
): Promise<Extract<DirectBoxed, { kind: "restart" }> | null> {
  if (!opened) return null;
  switch (opened.kind) {
    case "confirmed":
      life.update("comparing", { peerConfirmed: true });
      waitForRoute(life);
      await candidates.received(opened.candidates);
      return null;
    case "end":
      life.end(opened.reason, true);
      return null;
    case "here":
      onHere(opened.presenceKey);
      life.told();
      return null;
    case "restart":
      return opened;
  }
}

/**
 * This end's person confirmed the code: sets `local` as `connection`'s description, which starts
 * gathering its candidates, and the other end's once `described`; sends its candidates, sealed;
 * and takes the other end's from now.
 */
export async function confirmHere(
  life: TransferLife,
  connection: RTCPeerConnection,
  handshake: Handshake,
  candidates: ReturnType<typeof heldCandidates>,
  local: RTCSessionDescriptionInit,
  described: () => Promise<void>,
) {
  life.update("comparing", { confirmed: true });
  waitForRoute(life);
  const found = gathered(connection);
  await connection.setLocalDescription(local);
  await described();
  const box = await handshake.seal({ kind: "confirmed", candidates: await found });
  life.signal("direct-sealed", { box });
  await candidates.confirmed(connection);
}

/** Both confirmed: ends the transfer (`noRoute`) unless the file moves in `CONNECT_MS`. */
function waitForRoute(life: TransferLife) {
  const { state } = life;
  if (state.phase !== "comparing" || !state.confirmed || !state.peerConfirmed) return;
  life.timers.after(CONNECT_MS, () => {
    if (life.state.phase === "comparing") life.end("noRoute", false);
  });
}

/** Watches `connection` while the file moves (`watchConnection`), ending `life` once lost. */
export function watchMoving(
  life: TransferLife,
  connection: RTCPeerConnection,
  restart: () => void,
) {
  watchConnection(connection, life.timers, {
    moving: () => life.state.phase === "moving",
    reconnecting: (down) => life.update("moving", { reconnecting: down }),
    restart,
    lost: () => life.end("lost", false),
  });
}

/**
 * Tells the other end, in a sealed box, the presence key of the page of this tab that shows the
 * clip now; before the handshake (`agreed` null) there is no key to seal it under.
 */
export async function tellHere(life: TransferLife, agreed: Handshake | null, link: SignalLink) {
  if (!agreed) return;
  const box = await agreed.seal({ kind: "here", presenceKey: link.presenceKey() });
  life.signal("direct-sealed", { box });
}
