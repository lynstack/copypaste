import * as v from "valibot";
import { DeviceKey, OwnerBadge, ownerBadgeMessage } from "#/shared/api";
import { isRecord } from "#/shared/lib";
import { verifyText } from "./device-key";

/** What each device publishes about itself on a clip's channel; other devices may lie. */
export type PresenceInfo = {
  /** Unix ms. */
  joinedAt: number;
  device: string;
  deviceKey: DeviceKey | null;
  ownerBadge: OwnerBadge | null;
};

/**
 * A device on the channel. `ref` is the server's id for its latest tracked presence; `shared`
 * means more than one connection uses the key. `ownerClaim` is the device key from a valid owner
 * badge; the device is the owner only once it proves it holds that key.
 */
export type PresenceEntry = {
  key: string;
  ref: string;
  shared: boolean;
  device: string;
  joinedAt: number;
  ownerClaim: DeviceKey | null;
};

const MAX_DEVICE_NAME_LENGTH = 60;

function parseOrNull<T>(schema: v.GenericSchema<unknown, T>, raw: unknown): T | null {
  const result = v.safeParse(schema, raw);
  return result.success ? result.output : null;
}

function parseInfo(raw: unknown): PresenceInfo | null {
  if (!isRecord(raw) || typeof raw.joinedAt !== "number" || !Number.isFinite(raw.joinedAt)) {
    return null;
  }
  const device =
    typeof raw.device === "string" && raw.device.trim()
      ? raw.device.trim().slice(0, MAX_DEVICE_NAME_LENGTH)
      : "";
  return {
    joinedAt: raw.joinedAt,
    device,
    deviceKey: parseOrNull(DeviceKey, raw.deviceKey),
    ownerBadge: parseOrNull(OwnerBadge, raw.ownerBadge),
  };
}

async function hasValidBadge(
  info: PresenceInfo,
  topic: string,
  presenceKey: string,
  serverKey: CryptoKey | null,
  nowMs: number,
): Promise<boolean> {
  const { ownerBadge: badge, deviceKey } = info;
  if (!badge || !deviceKey || !serverKey || badge.exp * 1000 <= nowMs) return false;
  const message = ownerBadgeMessage(topic, presenceKey, deviceKey, badge.exp);
  return verifyText(serverKey, message, badge.sig);
}

/**
 * The devices in a Realtime presence state (presence key → its tracked payloads). A key held by
 * more than one connection can't be told apart, so it claims no owner.
 */
export async function readPresence(
  state: Record<string, unknown[]>,
  topic: string,
  serverKey: CryptoKey | null,
  nowMs = Date.now(),
): Promise<PresenceEntry[]> {
  const entries = Object.entries(state).flatMap(([key, metas]) => {
    const meta = metas.at(-1);
    const info = parseInfo(meta);
    const ref = isRecord(meta) && typeof meta.presence_ref === "string" ? meta.presence_ref : "";
    return info ? [{ key, ref, info, shared: metas.length > 1 }] : [];
  });
  return Promise.all(
    entries.map(async ({ key, ref, info, shared }) => ({
      key,
      ref,
      shared,
      device: info.device,
      joinedAt: info.joinedAt,
      ownerClaim:
        !shared && (await hasValidBadge(info, topic, key, serverKey, nowMs))
          ? info.deviceKey
          : null,
    })),
  );
}
