// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { AccordionSwitch } from "#/shared/ui";
import { SettingsRow, SettingsRows } from "./settings-rows";

/** Alpha and Beta, each on a button: Alpha's leaves once pressed. */
function Rows({ first = null }: { first?: string | null }) {
  const [open, setOpen] = useState(first);
  const [done, setDone] = useState(false);
  return (
    <SettingsRows openRow={open} onOpenRowChange={setOpen}>
      <SettingsRow value="a" title="Alpha" detail="Off">
        {done ? (
          <p>Done</p>
        ) : (
          <button type="button" onClick={() => setDone(true)}>
            Finish
          </button>
        )}
      </SettingsRow>
      <AccordionSwitch label="Switchy" checked={false} onCheckedChange={() => {}} />
      <SettingsRow value="b" title="Beta">
        <button type="button">Second control</button>
      </SettingsRow>
    </SettingsRows>
  );
}

const line = (name: RegExp) => screen.getByRole("button", { name });
const control = (name: string) => screen.queryByRole("button", { name, hidden: true });

describe("SettingsRows", () => {
  it("opens one row at a time, a closed one's controls off the page", async () => {
    const user = userEvent.setup();
    render(<Rows />);
    expect(control("Finish")).toBeNull();
    await user.click(line(/^Alpha\s*Off$/));
    await waitFor(() => expect(control("Finish")).not.toBeNull());

    await user.click(line(/^Beta/));
    await waitFor(() => expect(control("Second control")).not.toBeNull());
    await waitFor(() => expect(control("Finish")).toBeNull());

    await user.click(line(/^Beta/));
    await waitFor(() => expect(control("Second control")).toBeNull());
  });

  it("keeps a closing row's controls, inert, until gom hides them, shut", async () => {
    const user = userEvent.setup();
    // As a browser's, which slides before it hides. In a sheet: gom clears the element's own.
    render(
      <>
        <style>{"[role=region] { animation-name: slide }"}</style>
        <Rows />
      </>,
    );
    await user.click(line(/^Beta/));
    const region = await screen.findByRole("region", { name: /^Beta/ });
    await user.click(line(/^Beta/));
    // Set by gom once it waits for the slide to end.
    await waitFor(() => expect(region.style.animationFillMode).toBe("forwards"));
    const closing = screen.getByRole("button", { name: "Second control", hidden: true });
    expect(closing.closest("[inert]")).not.toBeNull();

    fireEvent.animationEnd(region);
    await waitFor(() => expect(control("Second control")).toBeNull());
  });

  it("takes a closing row's controls away at once while they hold focus", async () => {
    const rows = (openRow: string | null) => (
      <SettingsRows openRow={openRow} onOpenRowChange={() => {}}>
        <SettingsRow value="a" title="Alpha">
          <button type="button">Inside</button>
        </SettingsRow>
      </SettingsRows>
    );
    const { rerender } = render(rows("a"));
    line(/^Inside/).focus();
    rerender(rows(null));
    expect(control("Inside")).toBeNull();
    expect(document.activeElement).toBe(line(/^Alpha/));
  });

  it("hands focus to the row's line when the control holding it leaves", async () => {
    const user = userEvent.setup();
    render(<Rows first="a" />);
    await user.click(line(/^Finish/));
    screen.getByText("Done");
    expect(document.activeElement).toBe(line(/^Alpha/));
  });
});
