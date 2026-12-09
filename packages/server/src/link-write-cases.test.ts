import { READING_LINK_KINDS, type LinkKind } from "@copypaste/core/access";
import {
  maxLinksOfKind,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import type { DbDriver } from "@copypaste/db/driver";
import type { ClipLinkRow, WholeClip } from "@copypaste/db/rows";
import {
  ADD_LINK_CASES,
  DROP_LINKS_CASES,
  type DropLinksCase,
  type LinkWriteClip,
  REMOVE_LINK_CASES,
  SAVE_CASE,
  TEST_SITE_LIMITS,
} from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import { clipRow, IN_SLOTS } from "./test/clip-fixtures.ts";
import { moveOn, writeConcurrently } from "./test/clip-route-state.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { linkDoubles } from "./test/link-doubles.ts";

// The route tests' doubles of the link writes (`test/link-doubles.ts`) by the cases the SQL tests
// run on `add_clip_link_as_authorized` and `remove_clip_link_as_authorized`, so neither can drift.

const db: DbDriver = { call: () => Promise.reject(new Error("The doubles take no driver")) };
const KEY = "88888888-8888-4888-8888-888888888888";
const PLAIN = "AbC_-9xyzXYZ0123456789";
const SEALED = `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`;
const WRAPPED = `${"C".repeat(WRAPPED_KEY_LENGTH - 2)}==`;

beforeEach(resetWorld);

/** The clip a case finds, under `SAVE_CASE.keyId` unless unencrypted, as the world holds it. */
function rowOf(clip: LinkWriteClip): WholeClip {
  const encrypted = clip.keyed === "encrypted";
  const linkRow = (kind: LinkKind, i: number): ClipLinkRow => ({
    link_id: `66666666-6666-4666-8666-${kind === "read" ? "0" : "1"}${String(i).padStart(11, "0")}`,
    kind,
    secret: encrypted ? SEALED : PLAIN,
    key_id: encrypted ? SAVE_CASE.keyId : null,
  });
  const many = (kind: LinkKind, count = 0) =>
    Array.from({ length: count }, (_, i) => linkRow(kind, i));
  return clipRow({
    ...(encrypted ? IN_SLOTS : {}),
    burn_after_read: clip.burning ?? false,
    expires_at: clip.expired ? "2000-01-01T00:00:00.000Z" : "2099-01-01T00:00:00.000Z",
    clip_links: [...many("read", clip.readLinks), ...many("write", clip.writeLinks)],
  });
}

/** The clip a write was authorized against: the one found, as read, or moved since. */
const authorized = ({ burnChanged = false, keyChanged = false }) => ({
  id: clipRow().id,
  burn_after_read: burnChanged,
  key_id: keyChanged ? SAVE_CASE.newKeyId : (world.current?.key_id ?? null),
});

describe("the link writes' doubles by the add-link cases", () => {
  it.each(ADD_LINK_CASES)("answers $when: $outcome", async (c) => {
    world.current = c.clip && rowOf(c.clip);
    // A copy sent again names the id its first copy chose, which the clip then has.
    const firstCopy = "33333333-3333-4333-8333-333333333333";
    if (c.add.replayed && world.current) {
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "add_link",
        version: 1,
        answer: { link_id: firstCopy },
      });
      const given = { link_id: firstCopy, kind: c.add.kind, secret: PLAIN, key_id: null };
      world.current = { ...world.current, clip_links: [...world.current.clip_links, given] };
    }
    if (c.add.otherWrite) {
      world.applied.set(KEY, { clipId: clipRow().id, kind: "save", version: 1, answer: null });
    }
    const links = world.current?.clip_links ?? [];
    const ofKind = links.find((l) => l.kind === c.add.kind)?.link_id;
    const ofOther = links.find((l) => l.kind !== c.add.kind)?.link_id;
    const replaced = {
      none: () => null,
      sameKind: () => defined(ofKind),
      otherKind: () => defined(ofOther),
      gone: () => "44444444-4444-4444-8444-444444444444",
    };
    const replaces = replaced[c.add.replaces ?? "none"]();
    const before = world.current;
    const secret = c.clip?.keyed === "encrypted" ? SEALED : PLAIN;
    const answer = await linkDoubles.addClipLinkAsAuthorized(
      db,
      authorized(c.add),
      {
        link_id: c.add.replayed
          ? firstCopy
          : c.add.idTaken
            ? defined(links[0]).link_id
            : "55555555-5555-4555-8555-555555555555",
        kind: c.add.kind,
        token_hash: "hash",
        entry_key_mac: null,
        secret,
        // A read slot of a link whose holder reads the text, on an encrypted clip alone.
        read_slot:
          READING_LINK_KINDS.includes(c.add.kind) && c.clip?.keyed === "encrypted" ? WRAPPED : null,
      },
      maxLinksOfKind(TEST_SITE_LIMITS, c.add.kind),
      replaces,
      KEY,
    );
    expect(answer.status).toBe(c.outcome);
    if (c.outcome !== "ok") expect(world.current).toEqual(before);
    else {
      // Given after the clip's links, or in the place of the one it replaces.
      const ids = links.map((l) => l.link_id);
      const given = answer.status === "ok" ? answer.link_id : "";
      expect(world.current?.clip_links.map((l) => l.link_id)).toEqual(
        replaces === null ? [...ids, given] : ids.map((id) => (id === replaces ? given : id)),
      );
    }
  });
});

describe("the link writes' doubles by the remove-link cases", () => {
  it.each(REMOVE_LINK_CASES)("answers $when: $outcome", async (c) => {
    world.current = c.clip && rowOf(c.clip);
    const before = world.current;
    const linkId =
      c.remove.link === "clip's"
        ? defined(before?.clip_links[0]).link_id
        : "44444444-4444-4444-8444-444444444444";
    const answer = await linkDoubles.removeClipLinkAsAuthorized(db, authorized(c.remove), linkId);
    expect(answer.status).toBe(c.outcome);
    if (before && c.takes) {
      expect(world.current).toMatchObject({ clip_links: [], version: before.version + 1 });
    } else {
      expect(world.current).toEqual(before);
    }
  });
});

describe("the doubles' moveOn by the drop-links cases", () => {
  /** What each change sets, as the write that makes it does. */
  const CHANGES: Record<DropLinksCase["change"], Partial<WholeClip>> = {
    burnOn: { burn_after_read: true },
    burnOff: { burn_after_read: false },
    newKey: { key_id: SAVE_CASE.newKeyId },
    encrypt: IN_SLOTS,
    decrypt: { encrypted: false, key_id: null, write_proof_hash: null, clip_key_slots: [] },
    text: { content: "new" },
  };

  const rowFor = (c: DropLinksCase) => {
    const keyed = c.clip === "encrypted" ? "encrypted" : "plain";
    return { ...rowOf({ keyed, readLinks: 1 }), burn_after_read: c.clip === "burning" };
  };

  it.each(DROP_LINKS_CASES)("drops a clip's links once it $when: $drops", (c) => {
    expect(moveOn(rowFor(c), CHANGES[c.change]).clip_links).toHaveLength(c.drops ? 0 : 1);
  });

  it.each(DROP_LINKS_CASES)("drops them by another request's write once it $when", (c) => {
    world.current = rowFor(c);
    writeConcurrently(CHANGES[c.change]);
    expect(world.current.clip_links).toHaveLength(c.drops ? 0 : 1);
  });
});
