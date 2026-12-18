// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { eventually, openTab, setupClipEditorTests, setupUser } from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();
afterEach(() => localStorage.clear());

describe("ClipEditor text view", () => {
  const view = (name: "Formatted" | "Source") => screen.getByRole("radio", { name });
  const inSource = () => (view("Source") as HTMLInputElement).checked;
  const codeSpans = () =>
    Array.from(document.querySelectorAll(".cm-md-code"), (el) => el.textContent);
  it("shows text formatted, and every character once the viewer asks for its Markdown", async () => {
    world.clip = clipFixture({ content: "run `make` now" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("run `make` now"));
    expect(inSource()).toBe(false);
    expect(codeSpans()).toEqual(["make"]);

    await setupUser().click(view("Source"));
    expect(inSource()).toBe(true);
    expect(codeSpans()).toEqual(["`make`"]);
    expect(a.text()).toBe("run `make` now");

    await setupUser().click(view("Formatted"));
    expect(inSource()).toBe(false);
    expect(codeSpans()).toEqual(["make"]);
  });

  it("opens data formatted too, as any text", async () => {
    world.clip = clipFixture({ content: '{"a": "`b`"}' });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe('{"a": "`b`"}'));
    expect(inSource()).toBe(false);
    expect(codeSpans()).toEqual(["b"]);
  });

  it("opens every clip in the mode this browser chose last", async () => {
    world.clip = clipFixture({ content: "run `make` now" });
    const first = openTab();
    await eventually(() => expect(first.text()).toBe("run `make` now"));
    await setupUser().click(view("Source"));
    first.close();

    world.clip = clipFixture({ content: "another `clip`" });
    const second = openTab("other-clip");
    await eventually(() => expect(second.text()).toBe("another `clip`"));
    expect(inSource()).toBe(true);
    expect(codeSpans()).toEqual(["`clip`"]);
  });
});
