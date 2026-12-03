// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Reveal } from "./reveal.tsx";

/** One running animation per element asked, finishing when `finish` is called. */
function fakeAnimations() {
  let finish = () => {};
  let cancel = () => {};
  const finished = new Promise<void>((resolve, reject) => {
    finish = resolve;
    cancel = () => reject(new DOMException("Canceled", "AbortError"));
  });
  const getAnimations = vi.fn(() => [{ finished } as unknown as Animation]);
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    value: getAnimations,
    configurable: true,
  });
  const settled = () =>
    act(async () => {
      await Promise.allSettled([finished]);
    });
  return {
    finish: async () => {
      finish();
      await settled();
    },
    cancel: async () => {
      cancel();
      await settled();
    },
  };
}

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
});

const shown = (open: boolean) => (
  <Reveal open={open}>
    <button type="button">Inside</button>
  </Reveal>
);

/** Whether the element opens from nothing as it shows: `reveal`'s `appear`. */
const opensWithMotion = () =>
  screen.getByRole("button").closest(".grid")?.className.includes("starting:grid-rows-[0fr]");

describe("Reveal", () => {
  it.each([
    ["open as the page loaded, with appear off", true, false, false],
    ["open as the page loaded, with appear on", true, true, true],
    ["opened later, with appear off", false, false, true],
  ])("when %s, opens from nothing: %j", (_case, openFirst, appear, moves) => {
    const at = (open: boolean) => (
      <Reveal open={open} appear={appear}>
        <button type="button">Inside</button>
      </Reveal>
    );
    const { rerender } = render(at(openFirst));
    rerender(at(true));
    expect(opensWithMotion()).toBe(moves);
  });

  it("opens from nothing again once closed, even with appear off", () => {
    const at = (open: boolean) => (
      <Reveal open={open} appear={false}>
        <button type="button">Inside</button>
      </Reveal>
    );
    const { rerender } = render(at(true));
    expect(opensWithMotion()).toBe(false);
    rerender(at(false));
    rerender(at(true));
    expect(opensWithMotion()).toBe(true);
  });

  it("shows its children while open, and nothing while closed from the start", () => {
    const { rerender } = render(shown(false));
    expect(screen.queryByRole("button")).toBeNull();
    rerender(shown(true));
    screen.getByRole("button", { name: "Inside" });
  });

  it("takes its children away at once when nothing animates", () => {
    const { rerender } = render(shown(true));
    rerender(shown(false));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps its children, inert, until the closing motion ends", async () => {
    const motion = fakeAnimations();
    const { rerender } = render(shown(true));
    rerender(shown(false));
    const button = screen.getByRole("button", { hidden: true });
    expect(button.closest("[inert]")).not.toBeNull();
    await motion.finish();
    expect(screen.queryByRole("button", { hidden: true })).toBeNull();
  });

  it("takes them away at once while they hold focus, so focus can move on", () => {
    fakeAnimations();
    const { rerender } = render(shown(true));
    screen.getByRole("button").focus();
    rerender(shown(false));
    expect(screen.queryByRole("button", { hidden: true })).toBeNull();
  });

  it("stays when opened again before the closing motion ends", async () => {
    const motion = fakeAnimations();
    const { rerender } = render(shown(true));
    rerender(shown(false));
    rerender(shown(true));
    await motion.finish();
    const button = screen.getByRole("button", { name: "Inside" });
    expect(button.closest("[inert]")).toBeNull();
  });

  it("leaves when its closing motion is cut short", async () => {
    const motion = fakeAnimations();
    const { rerender } = render(shown(true));
    rerender(shown(false));
    await motion.cancel();
    expect(screen.queryByRole("button", { hidden: true })).toBeNull();
  });
});
