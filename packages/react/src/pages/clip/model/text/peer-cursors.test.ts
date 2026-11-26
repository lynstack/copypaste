import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { siteLimits } from "#/shared/api";
import { PeerCursors } from "./peer-cursors";

const MAX_LIVE_DEVICES = TEST_SITE_LIMITS.maxLiveDevices;
const position = Y.createRelativePositionFromTypeIndex(new Y.Doc().getText("text"), 0);
const caret = { anchor: position, head: position };
const keys = (cursors: PeerCursors) => cursors.getSnapshot().map((c) => c.key);

describe("PeerCursors", () => {
  it("keeps a caret that arrives before its device is listed", () => {
    const cursors = new PeerCursors();
    cursors.forgetDevicesGone(new Set(["a"]));
    cursors.set("b", caret);
    cursors.forgetDevicesGone(new Set(["a", "b"]));
    expect(keys(cursors)).toEqual(["b"]);
  });

  it("forgets the caret of a device once it leaves, or leaves the text", () => {
    const cursors = new PeerCursors();
    cursors.forgetDevicesGone(new Set(["a", "b"]));
    cursors.set("a", caret);
    cursors.set("b", caret);
    cursors.forgetDevicesGone(new Set(["b"]));
    expect(keys(cursors)).toEqual(["b"]);
    cursors.set("b", null);
    expect(keys(cursors)).toEqual([]);
  });

  it("keeps every caret while the tab knows no limits", () => {
    const cursors = new PeerCursors();
    for (let i = 0; i <= MAX_LIVE_DEVICES; i++) cursors.set(`k${i}`, caret);
    expect(keys(cursors)).toHaveLength(MAX_LIVE_DEVICES + 1);
  });

  it("keeps no more carets than the site's devices may sync, dropping the oldest", async () => {
    await siteLimits.load();
    const cursors = new PeerCursors();
    for (let i = 0; i <= MAX_LIVE_DEVICES; i++) cursors.set(`k${i}`, caret);
    expect(keys(cursors)).toHaveLength(MAX_LIVE_DEVICES);
    expect(keys(cursors)).not.toContain("k0");
  });
});
