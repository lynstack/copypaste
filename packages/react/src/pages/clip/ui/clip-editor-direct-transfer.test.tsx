// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it, vi } from "vitest";
import { eventually, openTwoTabs, setupClipEditorTests } from "../test/clip-editor-tabs";
import { world } from "../test/fake-world";

setupClipEditorTests();

describe("ClipEditor sending a file directly", () => {
  it("invites the device picked over the clip's channel, which shows it and answers", async () => {
    // Nothing connects until the receiver takes the file, so no WebRTC runs here.
    vi.stubGlobal("RTCPeerConnection", class {});
    const { a, b } = await openTwoTabs();
    await a.findText(/Live · 2 devices/);
    await a.sendFileTo("Test browser", new File(["hello"], "notes.txt"));

    await b.findText("Take this file directly?");
    await b.findText((_, el) => el?.tagName === "P" && el.textContent === "From Test browser");
    expect(world.directSent.map((s) => s.event)).toEqual(["direct-invite"]);
    await b.answerTransfer("Decline");
    await a.findText("Test browser didn't take it");
    await eventually(() =>
      expect(world.directSent.map((s) => s.event)).toEqual(["direct-invite", "direct-end"]),
    );
  });
});
