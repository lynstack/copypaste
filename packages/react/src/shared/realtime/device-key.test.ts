import { describe, expect, it } from "vitest";
import {
  generateDeviceKey,
  importPublicKey,
  deviceKeyJwk,
  signText,
  verifyText,
} from "./device-key.ts";

describe("generateDeviceKey", () => {
  it("makes a private key whose bytes can't be exported", async () => {
    const { privateKey } = await generateDeviceKey();
    expect(privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("pkcs8", privateKey)).rejects.toMatchObject({
      name: "InvalidAccessError",
    });
  });

  it("signs what its public key verifies", async () => {
    const { publicKey, privateKey } = await generateDeviceKey();
    const verifying = await importPublicKey(deviceKeyJwk(publicKey));
    if (verifying === null) throw new Error("The public key didn't import");
    expect(await verifyText(verifying, "hi", await signText(privateKey, "hi"))).toBe(true);
  });
});
