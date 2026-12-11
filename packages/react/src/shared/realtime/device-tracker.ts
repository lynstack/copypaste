import { ownerProofMessage, type DeviceKey } from "#/shared/api";
import { isRecord } from "#/shared/lib";
import { deviceKeyJwk, importPublicKey, signText, verifyText } from "./device-key";
import { readPresence, type PresenceEntry } from "./presence";

/** A device on the clip's channel, as shown in the devices list. */
export type ChannelDevice = {
  key: string;
  device: string;
  /** Unix ms. */
  joinedAt: number;
  typing: boolean;
  /** Proven: a server-signed badge, and an answer signed with the device key it names. */
  owner: boolean;
};

/** Broadcast events about devices, kept apart from the clip messages. */
export const DEVICE_EVENTS = ["owner-challenge", "owner-proof", "typing"] as const;
export type DeviceEvent = (typeof DEVICE_EVENTS)[number];

/** Another device shows as typing this long after its last typing message. */
export const TYPING_SHOWN_MS = 3_000;
/** While typing, this device says so at most this often (Realtime counts every message). */
export const TYPING_SEND_EVERY_MS = 2_000;
/** How long an owner's challenge waits for its proof before it is asked again. */
export const CHALLENGE_RETRY_MS = 5_000;
/** How many times an owner is challenged before this device stops asking. */
export const CHALLENGE_ATTEMPTS = 3;
/** Caps the answers this device sends, so challenges can't make it flood the channel. */
export const MAX_PROOFS_PER_SECOND = 2;
/**
 * Caps the challenges this device sends, so an owner tracking again and again can't make it
 * send past what a realtime server takes of one connection (`FRAME_BUDGET`), which would close it.
 */
export const MAX_CHALLENGES_PER_SECOND = 5;

/** Whether one more may go out now, `perSecond` at most in any second: counts it when it may. */
function sendingCap(perSecond: number, now: () => number) {
  let sent: number[] = [];
  return () => {
    const at = now();
    sent = sent.filter((t) => at - t < 1_000);
    if (sent.length >= perSecond) return false;
    sent.push(at);
    return true;
  };
}

/** One tracked presence holding one device key; a proof covers exactly this. */
const claimId = (ref: string, key: DeviceKey) => `${ref}|${key.x}.${key.y}`;

/**
 * Keeps the list of devices on a channel. A device is shown as owner only after the presence it
 * tracked answers this device's random challenge with the key its badge names: a copied badge,
 * or a presence key reused after the owner left, can't answer.
 */
export function createDeviceTracker(options: {
  topic: string;
  selfKey: string;
  privateKey: CryptoKey;
  /** Whether this device holds an owner badge, and so may answer challenges. */
  hasOwnerBadge: () => boolean;
  send: (event: DeviceEvent, payload: Record<string, unknown>) => void;
  onDevices: (devices: ChannelDevice[]) => void;
  now?: () => number;
}) {
  const { topic, selfKey, send } = options;
  const now = options.now ?? Date.now;
  let serverKey: Promise<CryptoKey | null> = Promise.resolve(null);
  let serverKeyId = "";
  let entries: PresenceEntry[] = [];
  let syncVersion = 0;
  let disposed = false;
  /** Whether the server confirmed this device's latest presence. */
  let tracked = false;
  /** Presence key → the claim it proved. */
  const proven = new Map<string, string>();
  const challenges = new Map<string, { nonce: string; claim: string; device: DeviceKey }>();
  const typingAt = new Map<string, number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let lastTypingSent = -Infinity;
  const mayProve = sendingCap(MAX_PROOFS_PER_SECOND, now);
  const mayChallenge = sendingCap(MAX_CHALLENGES_PER_SECOND, now);

  function later(ms: number, fn: () => void) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }

  function emit() {
    if (disposed) return;
    const at = now();
    options.onDevices(
      entries.map((e) => ({
        key: e.key,
        device: e.device,
        joinedAt: e.joinedAt,
        typing: e.key !== selfKey && at - (typingAt.get(e.key) ?? -Infinity) < TYPING_SHOWN_MS,
        owner: e.ownerClaim !== null && proven.get(e.key) === claimId(e.ref, e.ownerClaim),
      })),
    );
  }

  /**
   * Asks `entry`'s device to prove it holds `device`, again every `CHALLENGE_RETRY_MS` until it
   * does, `CHALLENGE_ATTEMPTS` times at most. An attempt past `MAX_CHALLENGES_PER_SECOND` sends
   * nothing and still counts.
   */
  function challenge(entry: PresenceEntry, device: DeviceKey, attempt = 1) {
    const nonce = crypto.randomUUID();
    const claim = claimId(entry.ref, device);
    challenges.set(entry.key, { nonce, claim, device });
    if (mayChallenge()) send("owner-challenge", { key: entry.key, ref: entry.ref, nonce });
    later(CHALLENGE_RETRY_MS, () => {
      if (challenges.get(entry.key)?.nonce !== nonce) return;
      if (attempt < CHALLENGE_ATTEMPTS) challenge(entry, device, attempt + 1);
      else challenges.delete(entry.key);
    });
  }

  /** Answers only for this device's own presence, confirmed by the server and not shared. */
  async function answer(payload: Record<string, unknown>) {
    const { key, ref, nonce } = payload;
    if (key !== selfKey || typeof ref !== "string" || typeof nonce !== "string") return;
    const own = entries.find((e) => e.key === selfKey);
    if (!own || own.shared || own.ref !== ref || !tracked || !options.hasOwnerBadge()) return;
    if (!mayProve()) return;
    const sig = await signText(options.privateKey, ownerProofMessage(topic, key, ref, nonce));
    send("owner-proof", { key, ref, nonce, sig });
  }

  async function checkProof(payload: Record<string, unknown>) {
    const { key, ref, nonce, sig } = payload;
    if (typeof key !== "string" || typeof ref !== "string" || typeof sig !== "string") return;
    if (typeof nonce !== "string") return;
    const pending = challenges.get(key);
    if (!pending || pending.nonce !== nonce || !pending.claim.startsWith(`${ref}|`)) return;
    const publicKey = await importPublicKey(deviceKeyJwk(pending.device));
    const message = ownerProofMessage(topic, key, ref, nonce);
    const valid = publicKey !== null && (await verifyText(publicKey, message, sig));
    // A newer sync or challenge may have replaced this one while the signature was checked.
    if (!valid || disposed || challenges.get(key) !== pending) return;
    challenges.delete(key);
    proven.set(key, pending.claim);
    emit();
  }

  function noteRemoteTyping(payload: Record<string, unknown>) {
    const { key } = payload;
    if (typeof key !== "string" || key === selfKey || !entries.some((e) => e.key === key)) return;
    typingAt.set(key, now());
    emit();
    later(TYPING_SHOWN_MS, emit);
  }

  const handlers: Record<DeviceEvent, (payload: Record<string, unknown>) => unknown> = {
    "owner-challenge": answer,
    "owner-proof": checkProof,
    typing: noteRemoteTyping,
  };

  return {
    /** The server's public key that signs owner badges; a new key is imported once. */
    setServerKey(jwk: JsonWebKey) {
      const id = JSON.stringify(jwk);
      if (id === serverKeyId) return;
      serverKeyId = id;
      serverKey = importPublicKey(jwk);
    },

    /** Whether the server accepted this device's latest presence; set false while it tracks. */
    setTracked(ok: boolean) {
      tracked = ok;
    },

    /** Takes a presence state. Badges are checked asynchronously; the newest sync wins. */
    async sync(state: Record<string, unknown[]>) {
      const version = ++syncVersion;
      const next = await readPresence(state, topic, await serverKey, now());
      if (version !== syncVersion || disposed) return;
      entries = next;
      const claims = new Map(
        next.flatMap((e) => (e.ownerClaim ? [[e.key, claimId(e.ref, e.ownerClaim)]] : [])),
      );
      // Forget proofs and challenges for any presence that changed or left.
      for (const [key, claim] of proven) if (claims.get(key) !== claim) proven.delete(key);
      for (const [key, c] of challenges) if (claims.get(key) !== c.claim) challenges.delete(key);
      for (const key of typingAt.keys()) if (!next.some((e) => e.key === key)) typingAt.delete(key);

      for (const entry of next) {
        if (entry.key === selfKey || !entry.ownerClaim) continue;
        const claim = claimId(entry.ref, entry.ownerClaim);
        if (proven.get(entry.key) !== claim && challenges.get(entry.key)?.claim !== claim) {
          challenge(entry, entry.ownerClaim);
        }
      }
      emit();
    },

    /** Handles a device event from another device; resolves once it is handled. */
    async receive(event: DeviceEvent, payload: unknown): Promise<void> {
      if (disposed || !isRecord(payload)) return;
      await handlers[event](payload);
    },

    /** Called on each keystroke; tells the others at most every couple of seconds. */
    noteTyping() {
      const at = now();
      if (at - lastTypingSent < TYPING_SEND_EVERY_MS) return;
      lastTypingSent = at;
      send("typing", { key: selfKey });
    },

    /** Forgets every device and proof, e.g. while disconnected: who is there may change. */
    clear() {
      syncVersion++;
      entries = [];
      proven.clear();
      challenges.clear();
      typingAt.clear();
      emit();
    },

    dispose() {
      disposed = true;
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
  };
}
