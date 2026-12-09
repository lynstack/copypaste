// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useMatchesMedia } from "./media-query";

function Shows({ unknown }: { unknown: boolean }) {
  return <p>{String(useMatchesMedia("(min-width: 64rem)", unknown))}</p>;
}

/** A screen whose width the test sets, telling listeners as it changes. */
function stubScreen(matches: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    get matches() {
      return matches;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", () => list);
  return (next: boolean) => {
    matches = next;
    for (const listener of listeners) listener();
  };
}

describe("useMatchesMedia", () => {
  it("follows the screen as it changes", () => {
    const resize = stubScreen(false);
    render(<Shows unknown />);
    screen.getByText("false");
    act(() => resize(true));
    screen.getByText("true");
  });

  it.each([true, false])(
    "answers %s where it can't ask: on the server, and without matchMedia",
    (unknown) => {
      expect(renderToString(<Shows unknown={unknown} />)).toBe(`<p>${unknown}</p>`);
      vi.stubGlobal("matchMedia", undefined);
      render(<Shows unknown={unknown} />);
      screen.getByText(String(unknown));
    },
  );
});
