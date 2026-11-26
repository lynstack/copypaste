// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  eventually,
  openTab,
  settle,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";

// A control on the editor's screen that fails to render.
vi.mock("./panel/share-menu", () => ({
  ShareMenu: () => {
    throw new Error("render failed");
  },
}));

setupClipEditorTests();

describe("ClipEditor when its screen fails to render", () => {
  it("offers the clip's text to copy instead of losing it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the caught error
    openTab();
    const page = within(document.body);
    await eventually(() => page.getByRole("heading", { name: /something went wrong/i }));

    await setupUser().click(page.getByRole("button", { name: "Copy my text" }));
    expect(await settle(navigator.clipboard.readText())).toBe("hello");
  });
});
