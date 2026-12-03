// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import { useFocusFallback } from "./focus-fallback.ts";

function Box({ shown }: { shown: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepsFocus = useFocusFallback(() => headingRef.current);
  return (
    <>
      <section {...keepsFocus}>
        <h2 ref={headingRef} tabIndex={-1}>
          Heading
        </h2>
        {shown && <button type="button">Leaving</button>}
      </section>
      <button type="button">Outside</button>
    </>
  );
}

const heading = () => screen.getByRole("heading", { name: "Heading" });
const leaving = () => screen.getByRole("button", { name: "Leaving" });

describe("useFocusFallback", () => {
  it("gives focus to the fallback when the focused element leaves", () => {
    const { rerender } = render(<Box shown />);
    act(() => leaving().focus());
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(heading());
  });

  it("leaves focus the user moved out before the element left", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Box shown />);
    act(() => leaving().focus());
    act(() => leaving().blur());
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(document.body);

    rerender(<Box shown />);
    act(() => leaving().focus());
    await user.click(screen.getByRole("button", { name: "Outside" }));
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Outside" }));
  });
});
