import type { LinkKind } from "@copypaste/core/access";
import { SEALED_LINK_SECRET_LENGTH, WRAPPED_KEY_LENGTH } from "@copypaste/core/limits";
import {
  ADD_LINK_CASES,
  type AddLinkCase,
  type LinkWriteClip,
  REMOVE_LINK_CASES,
  SAVE_CASE,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeApi } from "./fake-api";
import { channelMarkOf, clipFixture, holdLinks, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

const REF = { slug: "my-clip", createdAt: SAVE_CASE.createdAt };
const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
const SEALED = `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`;
const READ_SLOT = `${"C".repeat(WRAPPED_KEY_LENGTH - 2)}==`;

/** The route's refusal for each outcome of a link write in the SQL's words; null: given. */
const REFUSED: Record<AddLinkCase["outcome"], SharedApi.RefusalCode | null> = {
  ok: null,
  replayed: null,
  gone: "notFound",
  changed: "notFound",
  taken: "linkTaken",
  missing: "linksChanged",
  full: "linksFull",
};

/**
 * Has the fake server hold `clip` as its creator holds it, with the links it names (ids `read-0`,
 * `write-0`, …), the requester proving its key when encrypted. The fake keeps no clock: an expired
 * clip is one it holds no more, as every request treats it.
 */
function hold(clip: LinkWriteClip | null) {
  if (clip === null || clip.expired) {
    world.clip = null;
    return;
  }
  const encrypted = clip.keyed === "encrypted";
  world.clip = clipFixture({
    createdAt: SAVE_CASE.createdAt,
    isOwner: true,
    burnAfterRead: clip.burning ?? false,
    expiresAt: "2099-01-01T00:00:00.000Z",
    ...caseClipKey({ encrypted }),
  });
  holdCaseProof({ provesKey: true });
  const links = (kind: LinkKind, count = 0) =>
    Array.from({ length: count }, (_, i) => ({
      linkId: `${kind}-${i}`,
      kind,
      secret: encrypted ? SEALED : "AbC_-9xyzXYZ0123456789",
      keyId: encrypted ? SAVE_CASE.keyId : null,
    }));
  holdLinks([...links("read", clip.readLinks), ...links("write", clip.writeLinks)]);
}

/** A link of `kind` in the clip's form, in place of the link a case names. */
function bodyOf(c: AddLinkCase): SharedApi.AddClipLinkRequest {
  const encrypted = c.clip?.keyed === "encrypted";
  const other: LinkKind = c.add.kind === "read" ? "write" : "read";
  const replaces = {
    sameKind: `${c.add.kind}-0`,
    otherKind: `${other}-0`,
    gone: "gone-0",
  } as const;
  return {
    linkId: c.add.idTaken ? "read-0" : "55555555-5555-4555-8555-000000000000",
    kind: c.add.kind,
    token: TOKEN,
    secret: encrypted ? SEALED : "AbC_-9xyzXYZ0123456789",
    readSlot: encrypted && c.add.kind === "read" ? READ_SLOT : null,
    entryKeyMac: encrypted && c.add.kind === "write" ? SAVE_CASE.entryKeyMac : null,
    replaces: c.add.replaces ? replaces[c.add.replaces] : null,
  };
}

/** The refusal's code a call ends in; null when it was answered. */
const refusalOf = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (err: unknown) => {
      if (err instanceof SharedApi.ApiError) return err.code;
      throw err;
    },
  );

/** The ids of a clip's links once `given` is given: in place of the one it replaces, else last. */
const placed = (ids: string[], given: { linkId: string; replaces: string | null }) =>
  given.replaces === null
    ? [...ids, given.linkId]
    : ids.map((id) => (id === given.replaces ? given.linkId : id));

describe("the fake server by the link cases", () => {
  // A move of what a write was authorized against, between its check and its commit, is the
  // route's re-authorization; the fake checks and commits at once, so none can come between.
  const fakeable = ADD_LINK_CASES.filter((c) => !c.add.burnChanged && !c.add.keyChanged);

  it.each(fakeable)("gives $when: $outcome", async (c) => {
    hold(c.clip);
    const { api } = fakeApi(SharedApi);
    const body = bodyOf(c);
    const named = { idempotencyKey: "case-key" as SharedApi.IdempotencyKey };
    if (c.add.replayed) await api.addLink(REF, body, named);
    if (c.add.otherWrite) {
      world.carriedOut.set(named.idempotencyKey, { kind: "save", createdAt: REF.createdAt });
    }
    const before = world.links;
    const refused = await refusalOf(api.addLink(REF, body, named));
    expect(refused).toBe(REFUSED[c.outcome]);
    if (refused !== null) expect(world.links).toBe(before);
    else if (c.add.replayed) expect(world.links).toBe(before);
    // Given after the clip's links, or in the place of the one it replaces.
    else
      expect(world.links.map((l) => l.linkId)).toEqual(
        placed(
          before.map((l) => l.linkId),
          body,
        ),
      );
  });

  const removable = REMOVE_LINK_CASES.filter((c) => !c.remove.burnChanged && !c.remove.keyChanged);

  it.each(removable)("turns off $when: $outcome", async (c) => {
    hold(c.clip);
    const { api } = fakeApi(SharedApi);
    const version = world.clip?.version;
    const linkId = c.remove.link === "clip's" ? "read-0" : "gone-0";
    const refused = await refusalOf(api.removeLink(REF, linkId));
    expect(refused).toBe(REFUSED[c.outcome]);
    expect(world.clip?.version !== version).toBe(c.takes);
  });
});

describe("the fake server's links, beside its other writes", () => {
  it("drops the clip's links once it turns burn-after-read, moving its channels", async () => {
    hold({ keyed: "plain", readLinks: 1, writeLinks: 1 });
    const { api } = fakeApi(SharedApi);
    const named = { idempotencyKey: "burn-key" as SharedApi.IdempotencyKey };
    const before = world.clip?.channel;
    await api.save(
      "my-clip",
      { burnAfterRead: true, mustExist: true, baseCreatedAt: REF.createdAt, baseBurnVersion: 0 },
      named,
    );
    expect(world.links).toEqual([]);
    expect(world.clip?.channel).toBe(channelMarkOf([]));
    expect(world.clip?.channel).not.toBe(before);
  });

  it("carries out another kind of write sent under the key a link was given under", async () => {
    hold({ keyed: "plain" });
    const { api } = fakeApi(SharedApi);
    const named = { idempotencyKey: "shared-key" as SharedApi.IdempotencyKey };
    await api.addLink(
      REF,
      {
        linkId: "55555555-5555-4555-8555-000000000000",
        kind: "read",
        token: TOKEN,
        secret: "AbC_-9xyzXYZ0123456789",
        readSlot: null,
        entryKeyMac: null,
        replaces: null,
      },
      named,
    );
    await api.save(
      "my-clip",
      { burnAfterRead: true, mustExist: true, baseCreatedAt: REF.createdAt, baseBurnVersion: 0 },
      named,
    );
    // Answered from the link's record, the save would have changed nothing.
    expect(world.clip?.burnAfterRead).toBe(true);
  });
});
