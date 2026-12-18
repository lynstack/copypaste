// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Toolbar } from "./toolbar.tsx";

function Formats({ names }: { names: readonly string[] }) {
  return (
    <>
      <button type="button">Before</button>
      <Toolbar label="Formatting">
        {names.map((name) => (
          <button key={name} type="button" aria-disabled={name === "Italic" || undefined}>
            {name}
          </button>
        ))}
      </Toolbar>
      <button type="button">After</button>
    </>
  );
}

const button = (name: string) => screen.getByRole("button", { name });

describe("Toolbar", () => {
  it("takes one Tab stop, at its first button", async () => {
    render(<Formats names={["Bold", "Italic", "Code"]} />);
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button("Bold"));
    await user.tab();
    expect(document.activeElement).toBe(button("After"));
  });

  // [key, the button focused before, the button it moves to]
  it.each([
    ["{ArrowRight}", "Bold", "Italic"],
    ["{ArrowRight}", "Code", "Bold"],
    ["{ArrowLeft}", "Italic", "Bold"],
    ["{ArrowLeft}", "Bold", "Code"],
    ["{Home}", "Code", "Bold"],
    ["{End}", "Bold", "Code"],
  ])("moves focus on %s from %s to %s, a disabled button included", async (key, from, to) => {
    render(<Formats names={["Bold", "Italic", "Code"]} />);
    button(from).focus();
    await userEvent.setup().keyboard(key);
    expect(document.activeElement).toBe(button(to));
  });

  it("keeps an arrow key from scrolling the page", () => {
    render(<Formats names={["Bold", "Italic"]} />);
    button("Bold").focus();
    expect(fireEvent.keyDown(button("Bold"), { key: "ArrowRight" })).toBe(false);
    expect(document.activeElement).toBe(button("Italic"));
  });

  it("leaves a field inside it its own arrow keys and focus", async () => {
    render(
      <Toolbar label="Search">
        <button type="button">Bold</button>
        <input aria-label="Find" />
        <button type="button">Italic</button>
      </Toolbar>,
    );
    const find = screen.getByRole("textbox", { name: "Find" });
    const user = userEvent.setup();
    await user.click(find);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(find);
    expect(button("Bold").tabIndex).toBe(0);
  });

  it("makes the first button its Tab stop once it is focused", () => {
    render(<Formats names={["Bold", "Italic", "Code"]} />);
    button("Code").focus();
    button("Bold").focus();
    expect(button("Bold").tabIndex).toBe(0);
    expect(button("Code").tabIndex).toBe(-1);
  });

  it("leaves other keys alone", async () => {
    render(<Formats names={["Bold", "Italic"]} />);
    button("Bold").focus();
    await userEvent.setup().keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(button("Bold"));
  });

  it("comes back by Tab to the button focused last", async () => {
    render(<Formats names={["Bold", "Italic", "Code"]} />);
    button("Bold").focus();
    const user = userEvent.setup();
    await user.keyboard("{ArrowRight}");
    await user.tab();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button("Italic"));
    expect(button("Bold").tabIndex).toBe(-1);
  });

  it("keeps its Tab stop on its last button when the one it was on goes", async () => {
    function Shrinking() {
      const [names, setNames] = useState(["Bold", "Italic", "Code"]);
      return (
        <>
          <Formats names={names} />
          <button type="button" onClick={() => setNames(["Bold"])}>
            Shrink
          </button>
        </>
      );
    }
    render(<Shrinking />);
    button("Code").focus();
    await userEvent.setup().click(button("Shrink"));
    expect(button("Bold").tabIndex).toBe(0);
  });

  it("skips a button a style hides at this width, for focus and its Tab stop", async () => {
    render(<Formats names={["Bold", "Italic", "Code"]} />);
    // A width's style hides it; jsdom draws no styles, so the browser's answer is stubbed.
    Object.defineProperty(button("Bold"), "checkVisibility", { value: () => false });
    Object.defineProperty(button("Code"), "checkVisibility", { value: () => false });
    fireEvent(window, new Event("resize"));
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button("Italic"));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(button("Italic"));
    expect(button("Bold").tabIndex).toBe(-1);
  });
});
