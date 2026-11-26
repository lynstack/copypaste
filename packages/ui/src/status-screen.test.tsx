// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusScreen } from "./status-screen.tsx";

describe("StatusScreen", () => {
  it("names the screen with a heading that takes focus, so no one is left on a vanished button", () => {
    render(<StatusScreen icon="!" title="This clip expired" />);
    const heading = screen.getByRole("heading", { level: 1, name: "This clip expired" });
    expect(document.activeElement).toBe(heading);
  });

  it("shows what happened, what to do next and what was kept, with a decorative icon", () => {
    const { container } = render(
      <StatusScreen
        icon={<svg data-testid="icon" />}
        title="Couldn't load this clip"
        description="Check your connection."
        actions={<button type="button">Try again</button>}
      >
        <p>Your words are kept below.</p>
      </StatusScreen>,
    );
    screen.getByText("Check your connection.");
    screen.getByRole("button", { name: "Try again" });
    screen.getByText("Your words are kept below.");
    expect(screen.getByTestId("icon").parentElement?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });
});
