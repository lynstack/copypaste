// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { Activity } from "react";
import { describe, expect, it, vi } from "vitest";
import { Banner } from "./banner.tsx";
import { announcedLines } from "./live-announcer.ts";

describe("Banner", () => {
  it.each([
    ["a neutral banner", {}, null],
    ["a danger banner", { tone: "danger" as const }, null],
    ["a banner naming its region", { tone: "danger" as const, labelledBy: "t" }, "region"],
  ])("gives %s (%j) the role %j, never an alert's", (_case, props, role) => {
    const { container } = render(
      <>
        <span id="t">Title</span>
        <Banner {...props}>Message</Banner>
      </>,
    );
    const message = within(container).getByText("Message");
    expect(message.closest("[role]")?.getAttribute("role") ?? null).toBe(role);
    expect(announcedLines("assertive")).toEqual([]);
  });

  it("reads nothing while closed, and its words as it opens", () => {
    const shown = (open: boolean) => (
      <Banner tone="muted" layout="strip" open={open} reads="Retrying">
        Retrying
      </Banner>
    );
    const { container, rerender } = render(shown(false));
    expect(within(container).queryByText("Retrying")).toBeNull();
    expect(announcedLines("assertive")).toEqual([]);
    rerender(shown(true));
    within(container).getByText("Retrying");
    expect(announcedLines("assertive")).toEqual(["Retrying"]);
    rerender(shown(false));
    expect(within(container).queryByText("Retrying")).toBeNull();
  });

  it("reads its words as it shows and as they change, never its controls", () => {
    const shown = (words: string) => (
      <Banner tone="danger" reads={words}>
        <span>{words}</span>
        <button type="button">Copy my changes</button>
      </Banner>
    );
    const { rerender } = render(shown("Couldn't save."));
    rerender(shown("Couldn't save."));
    rerender(shown("The clip was deleted."));
    // Read past a modal over the page, which would hide an alert in it.
    expect(announcedLines("assertive")).toEqual(["Couldn't save.", "The clip was deleted."]);
  });

  it("reads nothing again when its page is hidden and shown again, as Activity does", () => {
    const page = (mode: "hidden" | "visible") => (
      <Activity mode={mode}>
        <Banner tone="danger" reads="Deleted">
          Deleted
        </Banner>
      </Activity>
    );
    const { rerender } = render(page("visible"));
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(announcedLines("assertive")).toEqual(["Deleted"]);
  });

  it("is named by the text it is labelled by", () => {
    render(
      <>
        <span id="t">Unlock</span>
        <Banner labelledBy="t">Form</Banner>
      </>,
    );
    screen.getByRole("region", { name: "Unlock" });
  });

  it("closes by its button, named as given, and shows none without one", async () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<Banner dismiss={{ label: "Dismiss", onDismiss }}>Saved</Banner>);
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledOnce();
    rerender(<Banner>Saved</Banner>);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows its actions under the message", () => {
    render(<Banner actions={<button type="button">Copy</button>}>Not saved.</Banner>);
    const action = screen.getByRole("button", { name: "Copy" });
    expect(action.parentElement?.previousElementSibling?.textContent).toBe("Not saved.");
  });
});
