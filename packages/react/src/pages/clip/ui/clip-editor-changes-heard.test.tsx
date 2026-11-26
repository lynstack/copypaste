// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatExpiry } from "./panel/expiry";
import { eventually, openTwoTabs, setupClipEditorTests } from "../test/clip-editor-tabs";
import { ATTACHED_FILE, clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

/** Each change a device makes but its text, which reaches the others by the server's word. */
describe("ClipEditor, hearing another device's change", () => {
  it("shows the expiry another device added time to", async () => {
    const { a, b } = await openTwoTabs();
    const later = new Date(Date.now() + 2 * 3_600_000).toISOString();
    await a.addTime("+1h");
    await eventually(() => expect(world.expiryRequests).toHaveLength(1));
    act(() => defined(world.expiryRequests[0]).answer(later));
    await eventually(async () =>
      expect(await b.expiryShown()).toBe(`Expires at ${formatExpiry(later, "en")}`),
    );
  });

  it("shows the file another device attached", async () => {
    world.storageAnswers = true;
    const { a, b } = await openTwoTabs();
    a.paste(new File(["hi"], "a.txt"));
    await eventually(() => expect(world.clip?.files).toHaveLength(1));
    await b.findText("upload-1");
  });

  it("stops showing the file another device removed", async () => {
    world.clip = clipFixture({ files: [ATTACHED_FILE] });
    const { a, b } = await openTwoTabs();
    await b.findText(ATTACHED_FILE.name);
    await a.removeFile();
    await eventually(() => expect(world.clip?.files).toEqual([]));
    await eventually(() => expect(b.queryText(/notes\.txt/)).toBeNull());
  });
});
