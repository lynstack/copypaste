import { describe, expect, it } from "vitest";
import { describedFile, describeFile } from "./invite-info";

const INFO = { name: "film.mp4", size: 3, type: "video/mp4" };
const newKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

describe("describeFile", () => {
  it("says what the file is as base64 JSON on an unencrypted clip", async () => {
    const invite = await describeFile("t-1", INFO, null);
    expect(invite.encrypted).toBe(false);
    expect(JSON.parse(atob(invite.info))).toEqual(INFO);
    expect(await describedFile("t-1", invite, null)).toEqual(INFO);
    expect(await describedFile("t-1", invite, await newKey())).toEqual(INFO);
  });

  it("seals it under the clip's key, for this transfer alone", async () => {
    const key = await newKey();
    const invite = await describeFile("t-1", INFO, key);
    expect(invite.encrypted).toBe(true);
    expect(atob(invite.info)).not.toContain("film");
    expect(await describedFile("t-1", invite, key)).toEqual(INFO);
    expect(await describedFile("t-2", invite, key)).toBeNull();
    expect(await describedFile("t-1", invite, await newKey())).toBeNull();
    expect(await describedFile("t-1", invite, null)).toBeNull();
  });

  it.each([
    ["not base64", { encrypted: false, info: "%%" }],
    ["not JSON", { encrypted: false, info: btoa("{") }],
    ["no file", { encrypted: false, info: btoa(JSON.stringify({ name: "", size: 1, type: "" })) }],
  ])("reads nothing from one %s", async (_, invite) => {
    expect(await describedFile("t-1", invite, null)).toBeNull();
  });
});
