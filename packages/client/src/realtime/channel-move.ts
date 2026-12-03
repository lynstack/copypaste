/**
 * Which channels a clip's devices are on, as a grant names them (`forClip`) or a load reads them:
 * the clip made at `createdAt`, under the key `keyId` (null: unencrypted), whether it burns after
 * reading (null or left out: not told), and the mark of its channels (`ClipMeta.channel`; null:
 * not named, as a join of the notices alone or a clip known by its locked form names none).
 */
export type ChannelsOf = {
  createdAt: string;
  keyId: string | null;
  burnAfterRead?: boolean | null;
  channel: string | null;
};

/**
 * How the channels `granted` admits stand to the clip as `loaded` names it: "another" clip,
 * burn-after-read setting or key, whose channels a device joins again for on its own; "unknown"
 * while either names no channel; else the "same" channels, or "moved", the same clip, setting and
 * key on other channels, which its read links moved and only joining again reaches.
 */
export function channelsAgainst(
  granted: ChannelsOf,
  loaded: ChannelsOf,
): "same" | "moved" | "another" | "unknown" {
  const told = (burn: boolean | null | undefined) => typeof burn === "boolean";
  const burnTold = told(granted.burnAfterRead) && told(loaded.burnAfterRead);
  const otherBurn = burnTold && granted.burnAfterRead !== loaded.burnAfterRead;
  if (granted.createdAt !== loaded.createdAt || granted.keyId !== loaded.keyId || otherBurn) {
    return "another";
  }
  if (granted.channel === null || loaded.channel === null) return "unknown";
  return granted.channel === loaded.channel ? "same" : "moved";
}
