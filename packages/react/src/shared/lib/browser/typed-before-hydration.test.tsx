// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useTypedBeforeHydration } from "./typed-before-hydration";

const take = vi.fn();

function Field({ renders }: { renders: number }) {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  useTypedBeforeHydration(field, (typed) => {
    take(typed);
    setText(typed);
  });
  return (
    <input
      ref={field}
      value={text}
      data-renders={renders}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

/** Hydrates the server's render of the field once `typed` is in it, then renders it again. */
function hydrateOver(typed: string) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<Field renders={1} />);
  screen.getByRole<HTMLInputElement>("textbox").value = typed;
  const { rerender } = render(<Field renders={1} />, { container, hydrate: true });
  rerender(<Field renders={2} />);
  return screen.getByRole<HTMLInputElement>("textbox");
}

describe("useTypedBeforeHydration", () => {
  it("hands over what the field held as it hydrated, which then stays", () => {
    expect(hydrateOver("typed early").value).toBe("typed early");
    expect(take).toHaveBeenCalledExactlyOnceWith("typed early");
  });

  it("hands over nothing from a field still empty", () => {
    expect(hydrateOver("").value).toBe("");
    expect(take).not.toHaveBeenCalled();
  });
});
