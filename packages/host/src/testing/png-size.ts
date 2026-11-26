/** Width × height ("192x192") from a PNG's IHDR chunk; throws if `png` isn't a PNG. */
export function pngSize(png: Uint8Array): string {
  if (new TextDecoder().decode(png.subarray(1, 4)) !== "PNG") throw new Error("Not a PNG");
  const view = new DataView(png.buffer, png.byteOffset);
  return `${view.getUint32(16)}x${view.getUint32(20)}`;
}
