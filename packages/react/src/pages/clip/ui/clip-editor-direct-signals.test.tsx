// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { clipInTab } from "../model/session/clip-in-tab";
import { eventually, openTab, setupClipEditorTests } from "../test/clip-editor-tabs";
import { inAnotherTab } from "../test/fake-crypto";
import { world } from "../test/fake-world";

setupClipEditorTests();

/** The transfers of the clip in the browser tab `tab`, as its pages share them. */
function transfersIn(tab: object) {
  const current = world.tab;
  world.tab = tab;
  try {
    return clipInTab("my-clip").transfers;
  } finally {
    world.tab = current;
  }
}

describe("ClipEditor carrying a direct transfer", () => {
  it("sends its signals to the device it invites over the clip's channel, naming each end", async () => {
    // Nothing connects until the receiver takes the file, so no WebRTC runs here.
    vi.stubGlobal("RTCPeerConnection", class {});
    const senderTab = world.tab;
    const a = openTab();
    let receiverTab: object = {};
    inAnotherTab(() => {
      receiverTab = world.tab;
      return openTab();
    });
    await eventually(() => expect(world.members.size).toBe(2));
    await a.findText(/Live · 2 devices/);
    const receiverKey = defined([...world.members][1]).key;

    await act(() => transfersIn(senderTab).send(receiverKey, new File(["hi"], "notes.txt")));
    const receiving = await eventually(() => defined(transfersIn(receiverTab).list[0]));
    expect(receiving).toMatchObject({
      role: "receiving",
      peerName: "Test browser",
      file: { name: "notes.txt" },
      state: { phase: "waiting" },
    });

    act(() => transfersIn(receiverTab).act(receiving.id, { do: "decline" }));
    await eventually(() =>
      expect(transfersIn(senderTab).list[0]).toMatchObject({
        peerName: "Test browser",
        state: { phase: "ended", reason: "declined" },
      }),
    );
    expect(world.directSent.map((s) => s.event)).toEqual(["direct-invite", "direct-end"]);
  });
});
