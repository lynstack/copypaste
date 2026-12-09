// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import { useFocusFallback } from "./focus-fallback.ts";

function Box({
  shown,
  busy = false,
  titled = true,
}: {
  shown: boolean;
  busy?: boolean;
  titled?: boolean;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepsFocus = useFocusFallback(() => headingRef.current);
  return (
    <>
      <section {...keepsFocus}>
        {titled && (
          <h2 ref={headingRef} tabIndex={-1}>
            Heading
          </h2>
        )}
        {shown && (
          <button type="button" disabled={busy}>
            Leaving
          </button>
        )}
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

  it("gives focus to the fallback when the focused element was disabled before it left", () => {
    const { rerender } = render(<Box shown />);
    act(() => leaving().focus());
    rerender(<Box shown busy />);
    // Chrome and Firefox blur a focused element once it is disabled; jsdom at no fixed moment.
    act(() => leaving().blur());
    expect(document.activeElement).toBe(document.body);
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(heading());
  });

  it("leaves focus alone once the disabled element left while focus was elsewhere", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Box shown />);
    act(() => leaving().focus());
    rerender(<Box shown busy />);
    act(() => leaving().blur());
    const outside = screen.getByRole("button", { name: "Outside" });
    await user.click(outside);
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(outside);

    act(() => outside.blur());
    rerender(<Box shown={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus on the body when the fallback left too", () => {
    const { rerender } = render(<Box shown />);
    act(() => leaving().focus());
    rerender(<Box shown={false} titled={false} />);
    expect(document.activeElement).toBe(document.body);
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
