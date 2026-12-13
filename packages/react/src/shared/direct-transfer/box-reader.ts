import { openBox, sealBox } from "@copypaste/crypto/direct-handshake";
import { DirectBoxed } from "@copypaste/protocol/api";
import * as v from "valibot";

/** The label every box of a direct transfer is sealed for. */
export const BOX_LABEL = "copypaste direct box";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** What one end puts in a box: its sequence number is the writer's to give. */
export type BoxContent = DistributiveOmit<DirectBoxed, "seq">;

/**
 * Opens the boxes the other end sends under `key`, in the order they were heard, taking only a
 * `seq` past the last it took: anyone who heard a box may send it again, so one sent again,
 * older than one taken, forged or malformed opens as null. One the channel lost is skipped.
 */
export function boxReader(key: CryptoKey) {
  let next = 0;
  let previous: Promise<unknown> = Promise.resolve();
  return (box: string): Promise<DirectBoxed | null> => {
    const opening = previous.then(async () => {
      const opened = await openBox(key, BOX_LABEL, box);
      const parsed = opened && v.safeParse(DirectBoxed, opened.value);
      if (!parsed?.success || parsed.output.seq < next) return null;
      next = parsed.output.seq + 1;
      return parsed.output;
    });
    previous = opening;
    return opening;
  };
}

/** Seals what this end sends under `key`, numbering its boxes from 0. */
export function boxWriter(key: CryptoKey) {
  let next = 0;
  return (content: BoxContent): Promise<string> =>
    sealBox(key, BOX_LABEL, { ...content, seq: next++ });
}
