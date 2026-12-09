// A file's bytes under its own key (`fileCipherKey`), sealed chunk by chunk so that a file of any
// size is encrypted and decrypted as a stream, never held whole.

import { FILE_CHUNK_BYTES, SEALED_FILE_CHUNK_BYTES } from "@copypaste/core/limits";
import { fileChunkData } from "./clip-keys.ts";
import type * as Cipher from "./passphrase-cipher.ts";

/** The cipher each chunk is sealed with: `passphrase-cipher`'s, or a test's stand-in for it. */
export type ChunkCipher = Pick<typeof Cipher, "encryptBytes" | "decryptBytes">;

type Bytes = Uint8Array<ArrayBuffer>;

/**
 * A stream of what `each` makes of the bytes written to it, taken `size` at a time: every chunk is
 * `size` bytes but the last, which holds what is left when the writing ends, from none (when
 * nothing was written) to `size`. A chunk is the last only when no byte follows it.
 */
function inChunks(
  size: number,
  each: (chunk: Bytes, index: number, last: boolean) => Promise<Uint8Array>,
): TransformStream<Uint8Array, Uint8Array> {
  let held: Bytes = new Uint8Array(0);
  let index = 0;
  return new TransformStream({
    async transform(part, controller) {
      const all = new Uint8Array(held.length + part.length);
      all.set(held);
      all.set(part, held.length);
      let from = 0;
      // More than a chunk: the bytes past it prove the chunk isn't the last.
      for (; all.length - from > size; from += size) {
        controller.enqueue(await each(all.subarray(from, from + size), index++, false));
      }
      held = all.slice(from);
    },
    async flush(controller) {
      controller.enqueue(await each(held, index, true));
    },
  });
}

/**
 * Encrypts the file written to it under its own `key`: every `FILE_CHUNK_BYTES` as one chunk in
 * `encryptBytes`' layout, bound to its place and to whether it is the last (`fileChunkData`). What
 * it gives is `sealedFileBytes` of what it took.
 */
export const fileSealer = (cipher: ChunkCipher, key: CryptoKey) =>
  inChunks(FILE_CHUNK_BYTES, (chunk, index, last) =>
    cipher.encryptBytes(key, chunk, fileChunkData(index, last)),
  );

/**
 * Decrypts what `fileSealer` made under `key`, chunk by chunk as it arrives. It errors, with the
 * cipher's error, under another key and when the bytes were changed, a chunk moved, removed or
 * added, or the end cut off; what it gave before then is of the file, in order, but not all of it.
 */
export const fileOpener = (cipher: ChunkCipher, key: CryptoKey) =>
  inChunks(
    SEALED_FILE_CHUNK_BYTES,
    async (chunk, index, last) =>
      new Uint8Array(await cipher.decryptBytes(key, chunk, fileChunkData(index, last))),
  );
