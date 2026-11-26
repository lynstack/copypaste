import { describe, expect, it, vi } from "vitest";
import * as sharedCrypto from "#/shared/crypto";
import { LinkKey } from "./link-key";
import { clipFixture } from "../../test/fake-world";

vi.mock("#/shared/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof sharedCrypto>();
  return { ...actual, importLinkKey: vi.fn() };
});

const SALT = "saltsaltsaltsalt";
const clip = clipFixture({ encrypted: true, salt: SALT, keyKind: "link", kdfIterations: null });
const lock = { kind: "link", salt: SALT } as const;
const fakeKey = () => ({ type: "secret" }) as CryptoKey;

describe("LinkKey", () => {
  it("makes the key of the link's secret for a clip under a link's key, with its source", async () => {
    const key = fakeKey();
    vi.mocked(sharedCrypto.importLinkKey).mockResolvedValue(key);
    const link = new LinkKey();
    link.follow("first-secret-xxxxxxxxxx");
    await link.take(clip);
    expect(link.keyFor(lock)).toEqual({
      key,
      salt: SALT,
      source: { kind: "link", secret: "first-secret-xxxxxxxxxx" },
    });
    expect(link.keyFor({ kind: "link", salt: "another-salt-xxx" })).toBeNull();
  });

  it("keeps no key made for a secret the link no longer carries once it is made", async () => {
    let finish: (key: CryptoKey) => void = () => {};
    vi.mocked(sharedCrypto.importLinkKey).mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );
    const link = new LinkKey();
    link.follow("first-secret-xxxxxxxxxx");
    const taking = link.take(clip);
    link.follow("other-secret-xxxxxxxxxx");
    finish(fakeKey());
    await taking;
    expect(link.keyFor(lock)).toBeNull();
  });
});
