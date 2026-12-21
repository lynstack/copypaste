// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SummaryInfoRow, SummaryRow, SummaryRows, SummarySwitchRow } from "./summary-rows.tsx";

function Example({ onToggle = () => {} }: { onToggle?: (on: boolean) => void }) {
  const [on, setOn] = useState(false);
  return (
    <SummaryRows>
      <SummaryRow value="a" icon="A" title="Alpha" summary="Off">
        <button type="button">First control</button>
      </SummaryRow>
      <SummarySwitchRow
        checked={on}
        onCheckedChange={(next) => {
          setOn(next);
          onToggle(next);
        }}
        icon="S"
        title="Switchy"
        summary="Does a thing"
      />
      <SummaryRow value="b" icon="B" title="Beta" summary="Two">
        <button type="button">Second control</button>
      </SummaryRow>
      <SummaryInfoRow icon="I" title="Info" summary="Just so" />
    </SummaryRows>
  );
}

const line = (name: RegExp) => screen.getByRole("button", { name });
const control = (name: string) => screen.queryByRole("button", { name });

describe("SummaryRows", () => {
  it("shows each row's line, named by its title and summary, with every row closed", () => {
    render(<Example />);
    expect(line(/^Alpha\s*Off$/).getAttribute("aria-expanded")).toBe("false");
    expect(line(/^Beta\s*Two$/).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Just so")).not.toBeNull();
    expect(control("First control")).toBeNull();
  });

  it("opens one row at a time, and closes the open one when its line is pressed again", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(line(/^Alpha/));
    expect(line(/^Alpha/).getAttribute("aria-expanded")).toBe("true");
    expect(control("First control")).not.toBeNull();

    await user.click(line(/^Beta/));
    expect(control("First control")).toBeNull();
    expect(control("Second control")).not.toBeNull();

    await user.click(line(/^Beta/));
    expect(control("Second control")).toBeNull();
  });

  it("opens a row from the keyboard, its line controlling its controls", async () => {
    const user = userEvent.setup();
    render(<Example />);
    line(/^Beta/).focus();
    await user.keyboard("{Enter}");
    const controls = line(/^Beta/).getAttribute("aria-controls");
    expect(screen.getByRole("button", { name: "Second control" }).parentElement?.id).toBe(controls);
  });

  it("toggles a switch row from its line, its summary read with the switch", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<Example onToggle={onToggle} />);
    const toggle = screen.getByRole<HTMLInputElement>("switch", { name: "Switchy" });
    expect(toggle.getAttribute("aria-describedby")).toBe(
      screen.getByText("Does a thing").getAttribute("id"),
    );
    await user.click(screen.getByText("Does a thing"));
    expect(onToggle).toHaveBeenLastCalledWith(true);
    expect(toggle.checked).toBe(true);
  });
});

describe("SummaryRows held by the caller", () => {
  function Held() {
    const [open, setOpen] = useState<string | null>("b");
    return (
      <>
        <button type="button" onClick={() => setOpen("a")}>
          Open Alpha from elsewhere
        </button>
        <SummaryRows open={open} onOpenChange={setOpen}>
          <SummaryRow value="a" icon="A" title="Alpha">
            <button type="button">First control</button>
          </SummaryRow>
          <SummaryRow value="b" icon="B" title="Beta">
            <button type="button">Second control</button>
          </SummaryRow>
        </SummaryRows>
      </>
    );
  }

  it("opens the row the caller names, and tells it of a row the user opens", async () => {
    const user = userEvent.setup();
    render(<Held />);
    expect(control("Second control")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Open Alpha from elsewhere" }));
    expect(control("First control")).not.toBeNull();
    expect(control("Second control")).toBeNull();
    await user.click(line(/^Alpha/));
    expect(control("First control")).toBeNull();
  });
});

describe("SummaryRow's focus", () => {
  function Leaving() {
    const [done, setDone] = useState(false);
    return (
      <SummaryRows>
        <SummaryRow value="a" icon="A" title="Alpha">
          {done ? (
            <p>Done</p>
          ) : (
            <button type="button" onClick={() => setDone(true)}>
              Finish
            </button>
          )}
        </SummaryRow>
      </SummaryRows>
    );
  }

  it("goes to the row's line when the control holding it leaves", async () => {
    const user = userEvent.setup();
    render(<Leaving />);
    await user.click(line(/^Alpha/));
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(document.activeElement).toBe(line(/^Alpha/));
  });
});

describe("Summary rows on their own", () => {
  it("refuses a row outside any list, which would have nothing to open it", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render(
        <SummaryRow value="a" icon="A" title="Alone">
          <button type="button">Hidden control</button>
        </SummaryRow>,
      ),
    ).toThrow(/belongs in SummaryRows/);
  });

  it("puts the data attributes it is given on the switch row", () => {
    render(
      <SummarySwitchRow
        checked={false}
        onCheckedChange={() => {}}
        icon="S"
        title="Burn"
        data-panel-part="burn"
      />,
    );
    const toggle = screen.getByRole("switch", { name: "Burn" });
    expect(toggle.closest("[data-panel-part]")?.getAttribute("data-panel-part")).toBe("burn");
  });

  it("names a switch row by its title alone when it has no summary", () => {
    render(<SummarySwitchRow checked={false} onCheckedChange={() => {}} icon="S" title="Bare" />);
    const toggle = screen.getByRole("switch", { name: "Bare" });
    expect(toggle.hasAttribute("aria-describedby")).toBe(false);
  });

  it.each([
    ["its summary, without a description", { summary: "Off" }, "Off"],
    [
      "its description over its summary",
      { summary: "Off", description: "Deleted once read" },
      "Deleted once read",
    ],
    ["its description alone", { description: "Deleted once read" }, "Deleted once read"],
  ])("reads a switch row with %s", (_, words, read) => {
    render(
      <SummarySwitchRow
        checked={false}
        onCheckedChange={() => {}}
        icon="S"
        title="Burn"
        {...words}
      />,
    );
    screen.getByRole("switch", { name: "Burn", description: read });
  });
});
