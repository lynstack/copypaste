// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider, verbatim } from "#/shared/i18n";
import { Notices, SummaryRow, SummaryRows, type Notice } from "#/shared/ui";
import { ClipPanel, ClipPanelButton, useClipPanel, WIDE_SCREEN } from "./clip-panel";
import { panelPart } from "./cross-lg";
import { EncryptionControl } from "./encryption-control";
import { NoticeHostContext } from "./notice-host";
import { PanelDraftsContext } from "./panel-drafts";

let wide = false;
const widthListeners = new Set<() => void>();

/** A screen `matchMedia` reports as wide (from `lg`) or not, which the test can change. */
function stubScreen(isWide: boolean) {
  wide = isWide;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return wide;
    },
    addEventListener: (_: string, listener: () => void) => widthListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => widthListeners.delete(listener),
  }));
}

/**
 * Gives elements a box, as a browser does: jsdom gives none, so Ark's focus trap would take
 * every control for hidden and focus the sheet itself.
 */
function layOutBoxes() {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1);
}

function resize(isWide: boolean) {
  wide = isWide;
  act(() => widthListeners.forEach((listener) => listener()));
}

function Page({
  shown = true,
  notices = [],
  onDismiss = () => {},
  hostsNotices = true,
}: {
  shown?: boolean;
  notices?: Notice[];
  onDismiss?: (id: number) => void;
  /** The page takes the sheet's element for its notices, as the clip page does. */
  hostsNotices?: boolean;
}) {
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const panel = useClipPanel(editorRef);
  // As the clip page does: its notices show in the sheet while it is open.
  const [noticeHost, setNoticeHost] = useState<HTMLElement | null>(null);
  const page = (
    <>
      <textarea ref={editorRef} aria-label="Editor" />
      {!panel.wide && <ClipPanelButton state={panel} />}
      {/* As the expiry's chip does, from outside the panel. */}
      <button type="button" onClick={panel.open}>
        Expiry chip
      </button>
      {/* From `lg` the header's buttons hold the settings, as the clip page's do. */}
      {shown && !panel.wide && (
        <ClipPanel state={panel}>
          <PanelDraftsContext value={panel.drafts}>
            <button type="button">+1h</button>
            <EncryptionControl
              disabledReason={null}
              onEnable={async () => true}
              onEnableSecretLink={async () => true}
            />
          </PanelDraftsContext>
        </ClipPanel>
      )}
      <Notices notices={notices} onDismiss={onDismiss} inside={noticeHost} />
    </>
  );
  return (
    <LocaleProvider locale="en">
      {hostsNotices ? <NoticeHostContext value={setNoticeHost}>{page}</NoticeHostContext> : page}
    </LocaleProvider>
  );
}

// Hidden from the accessibility tree while the modal sheet is open, as the page behind it is.
const openButton = () => screen.getByRole("button", { name: "Clip settings", hidden: true });
const sheet = () => screen.queryByRole("dialog", { name: "Clip settings" });
const editor = () => screen.getByRole("textbox", { name: "Editor" });

/** Opens the sheet and waits until it holds focus, as it does once it's ready for keys. */
async function openSheet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(openButton());
  await waitFor(() => expect(sheet()?.contains(document.activeElement)).toBe(true));
}

afterEach(() => {
  cleanup();
  widthListeners.clear();
});

it("takes a wide screen to start where Tailwind's lg: classes do", () => {
  const theme = readFileSync(
    createRequire(`${import.meta.dirname}/`).resolve("tailwindcss/theme.css"),
    "utf8",
  );
  const lg = /--breakpoint-lg:\s*([^;]+);/.exec(theme)?.[1];
  expect(WIDE_SCREEN).toBe(`(min-width: ${lg})`);
  // The app's own theme doesn't move it.
  expect(
    readFileSync(
      createRequire(`${import.meta.dirname}/`).resolve("@copypaste/ui/styles.css"),
      "utf8",
    ),
  ).not.toContain("--breakpoint-lg");
});

describe("ClipPanel on a wide screen", () => {
  it("opens no sheet and has no button for one, the header showing the settings", async () => {
    stubScreen(true);
    render(<Page />);
    expect(screen.queryByRole("button", { name: "Clip settings" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Expiry chip" }));
    expect(sheet()).toBeNull();
  });
});

describe("ClipPanel on a narrow screen", () => {
  it("opens the sheet from elsewhere on the page, as the expiry's chip does", async () => {
    stubScreen(false);
    layOutBoxes();
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "Expiry chip" }));
    await waitFor(() => expect(sheet()?.contains(document.activeElement)).toBe(true));
  });

  it("stays closed until its button opens it as a modal sheet", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    expect(screen.queryByRole("button", { name: "+1h" })).toBeNull();
    await openSheet(user);
    expect(sheet()?.getAttribute("aria-modal")).toBe("true");
    expect(openButton().getAttribute("aria-expanded")).toBe("true");
    screen.getByRole("button", { name: "+1h" });
  });

  it("closes on Escape, its close button or a press outside, with focus back on its button", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).toBe(openButton());
    expect(openButton().getAttribute("aria-expanded")).toBe("false");

    await openSheet(user);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());

    await openSheet(user);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(sheet()).toBeNull());
  });

  it("shows a notice raised while it is open in it, read, and reached by keyboard", async () => {
    stubScreen(false);
    layOutBoxes();
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const failed: Notice[] = [{ id: 1, tone: "error", text: verbatim("Failed") }];
    const { rerender } = render(<Page onDismiss={onDismiss} />);
    await openSheet(user);
    rerender(<Page onDismiss={onDismiss} notices={failed} />);
    // In the sheet, which keeps focus and screen readers, not on the page it hides.
    const inSheet = within(screen.getByRole("dialog", { name: "Clip settings" }));
    expect(inSheet.getByText("Failed")).toBeInstanceOf(HTMLParagraphElement);
    expect(announcedLines("assertive")).toEqual(["Failed"]);
    const dismiss = inSheet.getByRole("button", { name: "Dismiss" });
    // The last of the sheet's controls, so a Tab from the close button wraps to it.
    inSheet.getByRole("button", { name: "Close" }).focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(dismiss);
    await user.keyboard("{Enter}");
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith(1);
    expect(sheet()).not.toBeNull();

    // Closed, the notice is back over the page, not read again.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(sheet()).toBeNull());
    expect(screen.getByText("Failed", { selector: "p" })).toBeInstanceOf(HTMLParagraphElement);
    expect(announcedLines("assertive")).toEqual(["Failed"]);
  });

  it("opens on a page that takes no element for its notices, which stay on the page", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    const failed: Notice[] = [{ id: 1, tone: "error", text: verbatim("Failed") }];
    render(<Page hostsNotices={false} notices={failed} />);
    await openSheet(user);
    const notice = screen.getByText("Failed", { selector: "p" });
    expect(sheet()?.contains(notice)).toBe(false);
  });

  it("lets Escape in the secret link's confirm cancel only the confirm", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
    expect(sheet()).not.toBeNull();
  });

  it("moves focus to the editor when the screen grows to `lg` with the sheet open", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    resize(true);
    await waitFor(() => expect(document.activeElement).toBe(editor()));
    resize(false);
    expect(sheet()).toBeNull();
  });

  it("moves focus to the editor and resets its button when the clip ends with the sheet open", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    const { rerender } = render(<Page />);
    await openSheet(user);
    rerender(<Page shown={false} />);
    await waitFor(() => expect(document.activeElement).toBe(editor()));
    await waitFor(() => expect(openButton().getAttribute("aria-expanded")).toBe("false"));
  });
});

/** A page that shows the panel's row "b" from a button of its own, as the header does. */
function RowsPage() {
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const panel = useClipPanel(editorRef);
  return (
    <LocaleProvider locale="en">
      <textarea ref={editorRef} aria-label="Editor" />
      <button type="button" onClick={() => panel.showRow("b")}>
        Show B
      </button>
      <button type="button" onClick={() => panel.showRow("devices")}>
        Show devices
      </button>
      {!panel.wide && <ClipPanelButton state={panel} />}
      <output aria-label="Open setting">{panel.openRow}</output>
      {!panel.wide && (
        <ClipPanel state={panel}>
          <SummaryRows open={panel.openRow} onOpenChange={panel.setOpenRow}>
            <SummaryRow value="a" icon="A" title="Alpha">
              <button type="button">First control</button>
            </SummaryRow>
            <SummaryRow value="b" icon="B" title="Beta">
              <button type="button">Second control</button>
            </SummaryRow>
            {/* A setting the header draws no panel for here, as when live sync's badge is gone. */}
            <SummaryRow value="devices" icon="D" title="Devices">
              <div {...panelPart("devices")}>
                <button type="button">Device control</button>
              </div>
            </SummaryRow>
          </SummaryRows>
        </ClipPanel>
      )}
    </LocaleProvider>
  );
}

describe("ClipPanel showing a row", () => {
  const betaLine = () => screen.getByRole("button", { name: /^Beta/ });

  it("opens it for the header to show, opening no sheet, from `lg`", async () => {
    stubScreen(true);
    const user = userEvent.setup();
    render(<RowsPage />);
    await user.click(screen.getByRole("button", { name: "Show B" }));
    expect(screen.getByRole("status", { name: "Open setting" }).textContent).toBe("b");
    expect(sheet()).toBeNull();
  });

  it("opens the sheet with it open and its line focused, all closed once the user closes it", async () => {
    stubScreen(false);
    layOutBoxes();
    const user = userEvent.setup();
    render(<RowsPage />);
    await user.click(screen.getByRole("button", { name: "Show B" }));
    await waitFor(() => expect(document.activeElement).toBe(betaLine()));
    expect(betaLine().getAttribute("aria-expanded")).toBe("true");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(sheet()).toBeNull());
    await openSheet(user);
    expect(betaLine().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("ClipPanel crossing `lg`", () => {
  // Found too while a sheet leaving the page still hides the rest from the accessibility tree.
  const openSetting = () =>
    screen.getByRole("status", { name: "Open setting", hidden: true }).textContent;

  it("closes what the header showed when the screen shrinks, the sheet closed", async () => {
    stubScreen(true);
    const user = userEvent.setup();
    render(<RowsPage />);
    await user.click(screen.getByRole("button", { name: "Show B" }));
    expect(openSetting()).toBe("b");
    resize(false);
    expect(openSetting()).toBe("");
    expect(sheet()).toBeNull();
  });

  it("opens nothing in the header when the screen grows with a row of the sheet open", async () => {
    stubScreen(false);
    layOutBoxes();
    const user = userEvent.setup();
    render(<RowsPage />);
    await user.click(screen.getByRole("button", { name: "Show B" }));
    await waitFor(() => expect(sheet()).not.toBeNull());
    resize(true);
    expect(openSetting()).toBe("");
  });

  it("closes a setting carried to the header that draws no panel for it, focus going on", async () => {
    stubScreen(false);
    layOutBoxes();
    const user = userEvent.setup();
    render(<RowsPage />);
    await user.click(screen.getByRole("button", { name: "Show devices" }));
    const control = await screen.findByRole("button", { name: "Device control" });
    control.focus();
    resize(true);
    expect(openSetting()).toBe("devices");
    await waitFor(() => expect(openSetting()).toBe(""));
    expect(document.activeElement).toBe(editor());
  });

  it("leaves focus where it is when nothing that held it left", () => {
    stubScreen(true);
    render(<RowsPage />);
    const show = screen.getByRole("button", { name: "Show B" });
    show.focus();
    resize(false);
    expect(document.activeElement).toBe(show);
  });

  it("moves focus on to the editor when what held it leaves with the header's buttons", () => {
    stubScreen(true);
    render(<RowsPage />);
    (document.activeElement as HTMLElement | null)?.blur();
    resize(false);
    expect(document.activeElement).toBe(editor());
  });
});

describe("ClipPanel opened again", () => {
  const field = () => screen.getByPlaceholderText<HTMLInputElement>("Passphrase");

  it("starts afresh when opened again as it closes, before its forms leave", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.type(field(), "half typed");
    const close = screen.getByRole("button", { name: "Close" });
    act(() => {
      close.click();
      openButton().click();
    });
    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(field().value).toBe("");
  });

  it("starts afresh once the user closes the sheet", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.type(field(), "half typed");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());
    await openSheet(user);
    expect(field().value).toBe("");
  });
});
