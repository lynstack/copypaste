// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { describe, expect, it, vi } from "vitest";
import type * as SharedConfig from "#/shared/config";
import { eventually, openTwoTabs, setupClipEditorTests } from "../test/clip-editor-tabs";
import { serverText } from "../test/fake-server-text";
import { world } from "../test/fake-world";

// Every snapshot is past this cap.
vi.mock("#/shared/config", async (importOriginal) => ({
  ...(await importOriginal<typeof SharedConfig>()),
  MAX_SNAPSHOT_BYTES: 8,
}));

setupClipEditorTests();

describe("ClipEditor appends past the snapshot's cap", () => {
  it("sends the update without its snapshot, and the other device still gets the words", async () => {
    const { a, b } = await openTwoTabs();
    a.type("hello!");
    await eventually(() => expect(serverText()).toBe("hello!"));
    const [body] = world.bodies;
    expect(body).toMatchObject({ mustExist: true, expectKeyId: null });
    expect(body).toHaveProperty("update");
    expect(body).not.toHaveProperty("snapshot");
    await eventually(() => expect(b.text()).toBe("hello!"));
  });
});
