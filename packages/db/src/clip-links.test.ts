import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addClipLinkAsAuthorized,
  findAndRenewClipByLink,
  removeClipLinkAsAuthorized,
  type NewClipLink,
} from "./clip-links.ts";
import { fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

const clip = { id: "c1", burn_after_read: false, key_id: null };
const KEY = "66666666-6666-4666-8666-666666666666";
const LINK_ID = "77777777-7777-4777-8777-777777777777";
const link: NewClipLink = {
  link_id: "l1",
  kind: "read",
  token_hash: "hash",
  secret: "secret",
  entry_key_mac: null,
  read_slot: null,
};

describe("addClipLinkAsAuthorized", () => {
  it("gives the link over the clip as authorized, in place of one, keeping the request's key", async () => {
    const links = [{ link_id: "l2", kind: "read", secret: "secret", key_id: null }];
    fake.answer = { data: { status: "ok", link_id: "l2", links }, error: null };
    expect(await addClipLinkAsAuthorized(fakeDb, clip, link, 3, LINK_ID, KEY)).toEqual({
      status: "ok",
      link_id: "l2",
      links,
    });
    expect(fake.rpcCalls).toEqual([
      [
        "add_clip_link_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: false,
          p_key_id: null,
          p_link: link,
          p_max_links: 3,
          p_replaces: LINK_ID,
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("names no link replaced nor key for a request that named none", async () => {
    fake.answer = { data: { status: "full" }, error: null };
    expect(await addClipLinkAsAuthorized(fakeDb, clip, link, 3, null, null)).toEqual({
      status: "full",
    });
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).not.toHaveProperty("p_replaces");
    expect(args).not.toHaveProperty("p_idempotency_key");
  });
});

describe("removeClipLinkAsAuthorized", () => {
  it("takes the link from the clip as authorized", async () => {
    fake.answer = { data: { status: "changed" }, error: null };
    const keyed = { ...clip, key_id: "k1" };
    expect(await removeClipLinkAsAuthorized(fakeDb, keyed, LINK_ID)).toEqual({ status: "changed" });
    expect(fake.rpcCalls).toEqual([
      [
        "remove_clip_link_as_authorized",
        { p_clip_id: "c1", p_burn_after_read: false, p_key_id: "k1", p_link_id: LINK_ID },
      ],
    ]);
  });
});

describe("findAndRenewClipByLink", () => {
  it("finds the clip by the link's token hash, renewing for the kinds named, or none", async () => {
    fake.answer = { data: null, error: null };
    expect(await findAndRenewClipByLink(fakeDb, "hash", ["read"], true, null)).toBeNull();
    expect(await findAndRenewClipByLink(fakeDb, "hash", [], false, null)).toBeNull();
    expect(fake.rpcCalls).toEqual([
      [
        "find_and_renew_clip_by_link",
        { p_token_hash: "hash", p_renewing_kinds: ["read"], p_with_text: true },
      ],
      [
        "find_and_renew_clip_by_link",
        { p_token_hash: "hash", p_renewing_kinds: [], p_with_text: false },
      ],
    ]);
  });
});
