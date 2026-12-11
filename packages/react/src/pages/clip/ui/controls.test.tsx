// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MESSAGES, verbatim } from "#/shared/i18n";
import {
  LockedDraftBanner,
  LockedDraftStatus,
  RescueBanner,
  RevealButton,
  SaveIndicator,
} from "./controls";
import type { SaveState } from "../model/text/autosave";
import { rescue } from "../model/text/rescued";

describe("RevealButton", () => {
  it("keeps focus while the clip is revealed, asking once however often it is pressed", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    const onReveal = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<RevealButton onReveal={onReveal} />);
    const reveal = screen.getByRole("button", { name: "Reveal clip" });
    await user.click(reveal);
    await user.click(reveal);
    expect(onReveal).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(reveal);
    await act(async () => finish());
  });
});

describe("LockedDraftBanner", () => {
  const show = () =>
    render(<LockedDraftBanner shown onUnlock={async () => false} onDiscard={vi.fn()} />);

  it("is a region named by what it says, not an alert holding a form", () => {
    show();
    expect(screen.queryByRole("alert")).toBeNull();
    screen.getByRole("region", { name: /encrypted with an earlier passphrase/ });
  });

  it("renders nothing while not shown, so a status screen's room for banners stays hidden", () => {
    const { container } = render(
      <LockedDraftBanner shown={false} onUnlock={async () => false} onDiscard={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("asks for the earlier passphrase in a field of its own that no password manager fills", () => {
    show();
    expect(screen.getByLabelText("Earlier passphrase").getAttribute("autocomplete")).toBe("off");
  });
});

describe("RescueBanner", () => {
  it("reads why the words weren't saved, never its buttons, and each new reason", () => {
    const banner = (reason: string) => (
      <RescueBanner rescued={rescue("my words", verbatim(reason), "plain")} onDismiss={vi.fn()} />
    );
    const { rerender } = render(banner("Couldn't save."));
    rerender(banner("Couldn't save."));
    rerender(banner("This clip was deleted."));
    expect(announcedLines("assertive")).toEqual(["Couldn't save.", "This clip was deleted."]);
  });
});

describe("LockedDraftStatus", () => {
  it("tells screen readers when the banner shows, through the announcer", () => {
    const { rerender } = render(<LockedDraftStatus shown={false} />);
    expect(announcedLines("polite")).toEqual([]);
    rerender(<LockedDraftStatus shown />);
    expect(announcedLines("polite")).toEqual([MESSAGES.en.clip.lockedDraft.body]);
  });
});

describe("SaveIndicator", () => {
  const indicator = (state: SaveState, tooLarge = false, onRetry = vi.fn(), notCreated = false) => (
    <SaveIndicator state={state} notCreated={notCreated} tooLarge={tooLarge} onRetry={onRetry} />
  );

  it.each([
    ["a clip not created yet", true, [MESSAGES.en.clip.editor.notSavedYet]],
    ["a clip that exists", false, []],
  ])("before any save of %s, says %j, unread", (_case, notCreated, shown) => {
    const { container } = render(indicator("idle", false, vi.fn(), notCreated));
    expect(container.textContent ? [container.textContent] : []).toEqual(shown);
    expect(announcedLines("polite")).toEqual([]);
  });

  it("announces only outcomes, not every keystroke", () => {
    const { rerender } = render(indicator("idle"));
    rerender(indicator("pending"));
    rerender(indicator("saving"));
    expect(announcedLines("polite")).toEqual([]);
    rerender(indicator("saved"));
    rerender(indicator("pending"));
    rerender(indicator("saved"));
    expect(announcedLines("polite")).toEqual(["Saved", "Saved"]);
    // What's drawn is there to browse to as well.
    expect(screen.getByText("Saved", { selector: "span" })).toBeInstanceOf(HTMLSpanElement);
  });

  it.each(["error", "held"] as const)("offers a retry once saving is %s", async (state) => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(indicator("saving", false, onRetry));
    rerender(indicator(state, false, onRetry));
    expect(announcedLines("polite")).toEqual(["Not saved"]);
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says text too large isn't saved, with nothing to retry", () => {
    const { rerender } = render(indicator("pending"));
    rerender(indicator("idle", true));
    expect(announcedLines("polite")).toEqual(["Not saved: the text is too large"]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
