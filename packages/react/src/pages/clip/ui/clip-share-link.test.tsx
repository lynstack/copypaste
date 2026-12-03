// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { eventually, openTab, setupClipEditorTests, setupUser } from "../test/clip-editor-tabs";

setupClipEditorTests();

describe("the clip's link", () => {
  it.each([
    ["", "http://localhost:3000/clip#my-clip"],
    ["/paste", "http://localhost:3000/paste/clip#my-clip"],
  ])(
    "is the clip's link, its name in the fragment, in the app mounted under %j",
    async (basePath, link) => {
      setClientConfig({ basePath });
      const user = setupUser();
      const writeText = vi.spyOn(navigator.clipboard, "writeText");
      const tab = openTab();
      await eventually(() => expect(tab.text()).toBe("hello"));
      const [copy] = tab.shareButtons().filter((button) => button.textContent === "Copy link");
      if (!copy) throw new Error("No Copy link button");
      await user.click(copy);
      expect(writeText).toHaveBeenCalledExactlyOnceWith(link);
      // The share menu shows the same link it encodes in its QR code.
      const [share] = tab.shareButtons().filter((button) => button.textContent === "Share");
      if (!share) throw new Error("No Share button");
      await user.click(share);
      const menu = await screen.findByRole("dialog", { name: "Share this clip" });
      expect(within(menu).getAllByText(link)).toHaveLength(1);
    },
  );
});
