import "../../test/mock-clip-modules";
import { describe, expect, it } from "vitest";
import { LinkKey } from "./link-key";
import { contentKeyOf, linkClip } from "../../test/fake-crypto";
import { LINK_SALT } from "../../test/fake-keys";
import { LINK_SECRET } from "../../test/fake-world";

const KEY_ID = "keyidkeyidkeyid0";
/** The clip under `KEY_ID`, opened by a link slot of `LINK_SECRET` alone. */
const lockOf = (keyId = KEY_ID) => ({ keyId, slots: linkClip(LINK_SECRET, keyId).keySlots });

describe("LinkKey", () => {
  it("opens the clip key through the link slot its secret opens, with its opener", async () => {
    const link = new LinkKey("my-clip");
    link.follow(LINK_SECRET);
    const opened = await link.openFor(lockOf());
    expect(opened).toMatchObject({
      key: contentKeyOf(KEY_ID),
      keyId: KEY_ID,
      opener: { kind: "link", secret: LINK_SECRET, salt: LINK_SALT },
      slots: lockOf().slots,
    });
  });

  it.each([
    ["no secret", null, lockOf()],
    ["another secret", "Another_secret_0123456", lockOf()],
    ["a secret cut short", LINK_SECRET.slice(0, 10), lockOf()],
    ["a plain clip", LINK_SECRET, null],
  ])("opens nothing with %s", async (_, secret, lock) => {
    const link = new LinkKey("my-clip");
    link.follow(secret);
    expect(await link.openFor(lock)).toBeNull();
  });

  it("opens nothing of another clip's slots, bound to its own name", async () => {
    const link = new LinkKey("another-clip");
    link.follow(LINK_SECRET);
    expect(await link.openFor(lockOf())).toBeNull();
  });

  it("opens a clip key once per secret, giving it again for the same key", async () => {
    const link = new LinkKey("my-clip");
    link.follow(LINK_SECRET);
    const first = await link.openFor(lockOf());
    // Each opening makes a key of its own: the same one is the one opened before.
    expect((await link.openFor(lockOf()))?.key).toBe(first?.key);
    link.follow("Another_secret_0123456");
    link.follow(LINK_SECRET);
    expect((await link.openFor(lockOf()))?.key).not.toBe(first?.key);
  });

  it("keeps nothing opened for a secret the link no longer carries once it is opened", async () => {
    const link = new LinkKey("my-clip");
    link.follow(LINK_SECRET);
    const opening = link.openFor(lockOf());
    link.follow("Another_secret_0123456");
    expect(await opening).not.toBeNull();
    // Opened again for the secret the link carries now, which opens nothing.
    expect(await link.openFor(lockOf())).toBeNull();
  });
});
