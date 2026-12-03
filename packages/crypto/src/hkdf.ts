/** 256 bits of HKDF-SHA-256 from `secret` under `salt`, for the use `info` names. */
export async function hkdfBits(
  secret: BufferSource,
  salt: BufferSource,
  info: string,
): Promise<ArrayBuffer> {
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const params = { name: "HKDF", hash: "SHA-256", salt, info: new TextEncoder().encode(info) };
  return crypto.subtle.deriveBits(params, material, 256);
}
