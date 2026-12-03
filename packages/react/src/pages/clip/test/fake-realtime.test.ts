import { SAVE_CASE } from "@copypaste/protocol/cases";
import { channelSplitMismatches, type SubjectClip } from "@copypaste/protocol/topic-cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeKeyChanges } from "./fake-key-changes";
import { channelOf, FREE_CHANNEL, noticeChannelOf, serverAnnounce } from "./fake-realtime";
import { channelMarkOf, clipFixture, resetWorld, world } from "./fake-world";

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers();
});

describe("channelOf", () => {
  // Like `clipTopics`, by the table the server's topics run too.
  it("splits the subjects of the shared cases as the server's topics do", () => {
    const clipOf = (clip: SubjectClip | null) =>
      clip &&
      clipFixture({
        createdAt: clip.made === "first" ? "2026-01-01T00:00:00.000Z" : "2026-01-02T00:00:00.000Z",
        burnAfterRead: clip.burnAfterRead,
        encrypted: clip.keyId !== null,
        keyId: clip.keyId,
        channel: channelMarkOf(clip.links.map((l) => ({ linkId: l.id, kind: l.kind }))),
      });
    const noticeOf = (clip: SubjectClip | null) => {
      const made = clipOf(clip);
      return made ? noticeChannelOf(made) : FREE_CHANNEL;
    };
    expect(channelSplitMismatches((clip) => channelOf(clipOf(clip)), noticeOf)).toEqual([]);
  });
});

describe("serverAnnounce", () => {
  const saved = { createdAt: clipFixture().createdAt, version: 2, encrypted: true };
  const message = { event: "saved", payload: { ...saved, update: "AQ==" } } as const;

  // Like `broadcastToClip`, which sends an encrypted clip's notice alone beside its events.
  it.each([
    ["an encrypted clip", true, [{ event: "saved", payload: saved }]],
    ["a plain clip", false, []],
  ] as const)("tells the notice channel of %s: %j", (_, encrypted, heard) => {
    const before = clipFixture({ encrypted, keyId: encrypted ? "keyidkeyidkeyid0" : null });
    const onMessage = vi.fn();
    world.eventListeners.add({ channel: noticeChannelOf(before), onMessage });
    serverAnnounce(message, before);
    vi.runOnlyPendingTimers();
    expect(onMessage.mock.calls.map(([m]: unknown[]) => m)).toEqual(heard);
  });
});

describe("the fake's rekey", () => {
  it("tells the notices of the encrypted clip it turned plain, as the server's does", async () => {
    const before = clipFixture({ isOwner: true, ...caseClipKey({ encrypted: true }) });
    world.clip = before;
    holdCaseProof({ provesKey: true });
    const onMessage = vi.fn();
    world.eventListeners.add({ channel: noticeChannelOf(before), onMessage });
    const body = {
      baseVersion: before.version,
      expectKeyId: SAVE_CASE.keyId,
      expectSlotIds: before.keySlots.map((slot) => slot.slotId),
      key: null,
      content: "plain",
      saveId: SAVE_CASE.saveId,
      links: [],
    };
    const named = { idempotencyKey: "case-key" as SharedApi.IdempotencyKey };
    await fakeKeyChanges(SharedApi).rekey(before, body, named);
    vi.runOnlyPendingTimers();
    expect(world.clip?.encrypted).toBe(false);
    expect(onMessage.mock.calls.map(([m]: unknown[]) => m)).toEqual([
      { event: "changed", payload: {} },
    ]);
  });
});
