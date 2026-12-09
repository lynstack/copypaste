import {
  BROADCAST_MAX_BYTES,
  MAX_SEALED_CURSOR_BYTES,
  MAX_SNAPSHOT_BYTES,
} from "@copypaste/core/limits";
import { NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { noticeOf, PEER_EVENTS, parseClipMessage, SERVER_EVENTS } from "./clip-message.ts";

describe("parseClipMessage", () => {
  it("accepts typed changes and saves", () => {
    expect(parseClipMessage("update", { update: "AQID", root: 7, encrypted: false })).toEqual({
      event: "update",
      payload: { update: "AQID", root: 7, encrypted: false },
    });
    expect(parseClipMessage("saved", { encrypted: true, version: 4, createdAt: "c" })).toEqual({
      event: "saved",
      payload: { encrypted: true, version: 4, createdAt: "c" },
    });
  });

  it("carries a saved doc's snapshot, base64 only", () => {
    const saved = { encrypted: false, version: 4, createdAt: "c" };
    expect(parseClipMessage("saved", { ...saved, snapshot: "AQID" })).toEqual({
      event: "saved",
      payload: { ...saved, snapshot: "AQID" },
    });
    expect(parseClipMessage("saved", { ...saved, snapshot: "not base64!" })).toBeNull();
    expect(
      parseClipMessage("saved", { ...saved, snapshot: "A".repeat(MAX_SNAPSHOT_BYTES + 4) }),
    ).toBeNull();
  });

  it("carries a caret, alone or with the typing it follows, base64 and bounded", () => {
    const caret = { from: "key-1", cursor: "AQID", root: 7, encrypted: false };
    expect(parseClipMessage("cursor", caret)).toEqual({ event: "cursor", payload: caret });
    expect(parseClipMessage("cursor", { ...caret, cursor: null })).toEqual({
      event: "cursor",
      payload: { ...caret, cursor: null },
    });
    const typed = { update: "AQID", root: 7, encrypted: false, from: "key-1", cursor: "AQID" };
    expect(parseClipMessage("update", typed)).toEqual({ event: "update", payload: typed });

    expect(parseClipMessage("cursor", { ...caret, cursor: "not base64!" })).toBeNull();
    const tooLarge = "A".repeat(MAX_SEALED_CURSOR_BYTES + 4);
    expect(parseClipMessage("cursor", { ...caret, cursor: tooLarge })).toBeNull();
    expect(parseClipMessage("cursor", { ...caret, from: "" })).toBeNull();
    expect(parseClipMessage("cursor", { ...caret, from: "k".repeat(65) })).toBeNull();
  });

  it("drops what a payload carries beyond the message", () => {
    expect(parseClipMessage("changed", { anything: 1 })).toEqual({ event: "changed", payload: {} });
    expect(parseClipMessage("cursors-wanted", { root: 1 })).toEqual({
      event: "cursors-wanted",
      payload: {},
    });
    expect(parseClipMessage("deleted", { revealed: true })).toEqual({
      event: "deleted",
      payload: { revealed: true },
    });
    expect(parseClipMessage("deleted", { revealed: "yes" })).toEqual({
      event: "deleted",
      payload: {},
    });
    expect(parseClipMessage("deleted", null)).toEqual({ event: "deleted", payload: {} });
  });

  it.each([
    ["update", null],
    ["update", { update: null, root: 1, encrypted: false }],
    ["update", { update: "AQID", encrypted: false }],
    ["update", { update: "AQID", root: -1, encrypted: false }],
    ["update", { update: "AQID", root: 2 ** 32, encrypted: false }],
    ["saved", { encrypted: false }],
    ["saved", { encrypted: "no", version: 1 }],
    ["saved", { encrypted: false, version: 1.5 }],
    ["saved", { encrypted: false, version: "2" }],
  ] as const)("rejects a malformed %s message", (event, payload) => {
    expect(parseClipMessage(event, payload)).toBeNull();
  });
});

it("spells every channel event in kebab-case", () => {
  for (const event of [...PEER_EVENTS, ...SERVER_EVENTS]) expect(event).toMatch(NAME_CASE.kebab);
});

it("hears what devices may send only from devices, and the rest only from the server", () => {
  expect([...PEER_EVENTS].sort()).toEqual(["cursor", "cursors-wanted", "update"]);
  expect([...SERVER_EVENTS].sort()).toEqual(["changed", "deleted", "entries-changed", "saved"]);
});

it("carries an appended save's stored update, bounded as one message, of a clip it names", () => {
  const saved = { encrypted: false, version: 4, createdAt: "c" };
  expect(parseClipMessage("saved", { ...saved, update: "AQID" })).toMatchObject({
    payload: { update: "AQID" },
  });
  const tooLarge = { ...saved, update: "A".repeat(BROADCAST_MAX_BYTES + 4) };
  expect(parseClipMessage("saved", tooLarge)).toBeNull();
  expect(parseClipMessage("saved", { encrypted: false, version: 4 })).toBeNull();
});

describe("noticeOf", () => {
  const saved = { createdAt: "2026-01-01T00:00:00.000Z", version: 3, encrypted: true };

  it.each([
    ["a save's update", { event: "saved", payload: { ...saved, update: "AQ==" } }],
    ["a whole save's snapshot", { event: "saved", payload: { ...saved, snapshot: "AQID" } }],
  ] as const)("tells a save without %s, at its version", (_, message) => {
    expect(noticeOf(message)).toEqual({ event: "saved", payload: saved });
  });

  it("tells a deletion without whether a reveal burned it", () => {
    const opened = { event: "deleted", payload: { revealed: true } } as const;
    expect(noticeOf(opened)).toEqual({ event: "deleted", payload: {} });
  });

  it("tells that the clip's entries changed, as it is", () => {
    const sent = { event: "entries-changed", payload: {} } as const;
    expect(noticeOf(sent)).toEqual(sent);
    expect(parseClipMessage("entries-changed", { seq: 4 })).toEqual(sent);
  });

  it("tells a change as it is", () => {
    const changed = { event: "changed", payload: {} } as const;
    expect(noticeOf(changed)).toEqual(changed);
  });
});
