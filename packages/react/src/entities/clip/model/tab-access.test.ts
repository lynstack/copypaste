import { describe, expect, it } from "vitest";
import { tabMay } from "./tab-access";

const KEY_ID = "keyidkeyidkeyid0";

const clip = (overrides: { burnAfterRead?: boolean; keyed?: boolean; isOwner?: boolean } = {}) => ({
  burnAfterRead: overrides.burnAfterRead ?? false,
  encrypted: overrides.keyed ?? false,
  isOwner: overrides.isOwner ?? false,
  keyId: overrides.keyed ? KEY_ID : null,
});

const holding = { keyId: KEY_ID };
const holdingAnother = { keyId: "keyid2keyid2key2" };

describe("tabMay", () => {
  // [case, clip, key the tab holds, action, whether the tab may]
  it.each([
    ["anyone's edit of a normal clip", clip(), null, "edit", true],
    ["anyone's edit of a burn-after-read clip", clip({ burnAfterRead: true }), null, "edit", false],
    [
      "its creator's edit of a burn-after-read clip",
      clip({ burnAfterRead: true, isOwner: true }),
      null,
      "edit",
      true,
    ],
    [
      "its creator's edit of an encrypted clip, without its key",
      clip({ keyed: true, isOwner: true }),
      null,
      "edit",
      false,
    ],
    [
      "its creator's delete of an encrypted clip, without its key",
      clip({ keyed: true, isOwner: true }),
      null,
      "delete",
      true,
    ],
    ["anyone's edit of an encrypted clip", clip({ keyed: true }), null, "edit", false],
    [
      "anyone's edit of an encrypted clip, holding its key",
      clip({ keyed: true }),
      holding,
      "edit",
      true,
    ],
    [
      "anyone's edit of an encrypted clip, holding another key",
      clip({ keyed: true }),
      holdingAnother,
      "edit",
      false,
    ],
    [
      "its creator's change of encryption, holding the key",
      clip({ keyed: true, isOwner: true }),
      holding,
      "changeEncryption",
      true,
    ],
    ["a sync on a free name", null, null, "liveSync", true],
  ] as const)("%s", (_, loaded, held, action, may) => {
    expect(tabMay(action, loaded, held)).toBe(may);
  });
});
