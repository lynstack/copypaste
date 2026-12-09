import {
  FILE_CHUNK_BYTES as CHUNK,
  SEALED_FILE_CHUNK_BYTES as SEALED_CHUNK,
  sealedFileBytes,
} from "@copypaste/core/limits";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { fileOpener, fileSealer } from "./file-cipher.ts";
import * as cipher from "./passphrase-cipher.ts";

const aesKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const key = await aesKey();
const otherKey = await aesKey();

const fileOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31) % 256);

/** What `through` makes of `parts`, written one by one. */
async function piped(parts: Uint8Array[], through: TransformStream<Uint8Array, Uint8Array>) {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
  return new Uint8Array(await new Response(source.pipeThrough(through)).arrayBuffer());
}

const seal = (file: Uint8Array) => piped([file], fileSealer(cipher, key));
const open = (sealed: Uint8Array, under = key) => piped([sealed], fileOpener(cipher, under));
const UNREADABLE = { name: "OperationError" };
/** The IV `encryptBytes` puts first in what it seals. */
const IV_BYTES = 12;
/** Changes the byte of `bytes` at `at`. */
const flipBit = (bytes: Uint8Array, at: number) => bytes.set([defined(bytes[at]) ^ 1], at);

describe("a file sealed in chunks", () => {
  it.each([
    ["an empty file", 0],
    ["one byte", 1],
    ["a chunk less a byte", CHUNK - 1],
    ["a whole chunk", CHUNK],
    ["a chunk and a byte", CHUNK + 1],
    ["three whole chunks", 3 * CHUNK],
    ["three chunks and some", 3 * CHUNK + 4321],
  ])("opens as it was, sealed as large as the limits count: %s", async (_, length) => {
    const file = fileOf(length);
    const sealed = await seal(file);
    expect(sealed.length).toBe(sealedFileBytes(length));
    expect(await open(sealed)).toEqual(file);
  });

  it("is sealed and opened the same however the bytes arrive", async () => {
    const file = fileOf(2 * CHUNK + 100);
    const cuts = [0, 1, CHUNK - 1, CHUNK + 7, 2 * CHUNK, file.length];
    const parts = cuts.slice(1).map((end, i) => file.subarray(cuts[i], end));
    const sealed = await piped(parts, fileSealer(cipher, key));
    expect(sealed.length).toBe(sealedFileBytes(file.length));
    const sealedParts = [sealed.subarray(0, 5), sealed.subarray(5, SEALED_CHUNK + 1)];
    sealedParts.push(sealed.subarray(SEALED_CHUNK + 1));
    expect(await piped(sealedParts, fileOpener(cipher, key))).toEqual(file);
  });

  it("seals each chunk under an IV of its own", async () => {
    const file = new Uint8Array(2 * CHUNK);
    const sealed = await seal(file);
    const ivOf = (bytes: Uint8Array, chunk: number) =>
      bytes.subarray(chunk * SEALED_CHUNK, chunk * SEALED_CHUNK + IV_BYTES);
    expect(ivOf(sealed, 0)).not.toEqual(ivOf(sealed, 1));
    expect(ivOf(await seal(file), 0)).not.toEqual(ivOf(sealed, 0));
  });

  it("gives the chunks that open before the one that doesn't", async () => {
    const sealed = await seal(fileOf(2 * CHUNK));
    flipBit(sealed, sealed.length - 1);
    const reader = new Blob([sealed]).stream().pipeThrough(fileOpener(cipher, key)).getReader();
    expect((await reader.read()).value).toEqual(fileOf(CHUNK));
    await expect(reader.read()).rejects.toMatchObject(UNREADABLE);
  });

  const threeChunks = async () => {
    const sealed = await seal(fileOf(2 * CHUNK + 10));
    const at = [0, SEALED_CHUNK, 2 * SEALED_CHUNK, sealed.length];
    return at.slice(1).map((end, i) => sealed.slice(at[i], end));
  };
  const joined = (chunks: Uint8Array[]) => new Uint8Array(chunks.flatMap((chunk) => [...chunk]));

  it.each<[string, (chunks: Uint8Array[]) => Uint8Array[]]>([
    ["its last chunk is cut off", ([a, b]) => [a, b] as Uint8Array[]],
    [
      "its end is cut off within a chunk",
      ([a, b, c]) => [a, b, c?.subarray(0, 20)] as Uint8Array[],
    ],
    ["it is cut down to nothing", () => []],
    ["two chunks change places", ([a, b, c]) => [b, a, c] as Uint8Array[]],
    ["a chunk is left out", ([a, , c]) => [a, c] as Uint8Array[]],
    ["a chunk comes twice", ([a, b, c]) => [a, b, b, c] as Uint8Array[]],
    ["chunks follow its last", ([a, b, c]) => [a, b, c, c] as Uint8Array[]],
  ])("doesn't open when %s", async (_, changed) => {
    await expect(open(joined(changed(await threeChunks())))).rejects.toMatchObject(UNREADABLE);
  });

  it("doesn't open when a byte of it is changed", async () => {
    const sealed = await seal(fileOf(100));
    flipBit(sealed, 40);
    await expect(open(sealed)).rejects.toMatchObject(UNREADABLE);
  });

  it("doesn't open under another key", async () => {
    await expect(open(await seal(fileOf(100)), otherKey)).rejects.toMatchObject(UNREADABLE);
  });
});
