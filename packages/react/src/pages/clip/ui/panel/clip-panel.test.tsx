// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { ClipPanel, ClipPanelButton, PanelSection, useClipPanel, WIDE_SCREEN } from "./clip-panel";
import { EncryptionControl } from "./encryption-control";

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

function Page({ shown = true }: { shown?: boolean }) {
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const panel = useClipPanel(editorRef);
  return (
    <LocaleProvider locale="en">
      <textarea ref={editorRef} aria-label="Editor" />
      {!panel.wide && <ClipPanelButton state={panel} />}
      {shown && (
        <ClipPanel state={panel}>
          <PanelSection title="Expiry">
            <button type="button">+1h</button>
          </PanelSection>
          <PanelSection title="Privacy">
            <EncryptionControl
              encrypted={false}
              disabledReason={null}
              onEnable={async () => true}
              onEnableSecretLink={async () => true}
              onDisable={async () => true}
            />
          </PanelSection>
        </ClipPanel>
      )}
    </LocaleProvider>
  );
}

// Hidden from the accessibility tree while the modal sheet is open, as the page behind it is.
const openButton = () => screen.getByRole("button", { name: "This clip", hidden: true });
const sheet = () => screen.queryByRole("dialog", { name: "This clip" });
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
  it("is a column beside the text, named with its sections, with no button to open it", () => {
    stubScreen(true);
    render(<Page />);
    screen.getByRole("complementary", { name: "This clip" });
    screen.getByRole("region", { name: "Expiry" });
    expect(screen.queryByRole("button", { name: "This clip" })).toBeNull();
    expect(sheet()).toBeNull();
  });

  it("moves focus to the editor when the clip ends while the column holds it", () => {
    stubScreen(true);
    const { rerender } = render(<Page />);
    screen.getByRole("button", { name: "+1h" }).focus();
    rerender(<Page shown={false} />);
    expect(document.activeElement).toBe(editor());
  });
});

describe("ClipPanel on a narrow screen", () => {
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

  it("lets Escape in the passphrase form cancel only the form", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(screen.getByPlaceholderText("Passphrase"), "half typed{Escape}");
    await waitFor(() => expect(screen.queryByPlaceholderText("Passphrase")).toBeNull());
    expect(sheet()).not.toBeNull();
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

  it("becomes the column, with focus kept on the page, when the screen grows to `lg`", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    resize(true);
    await waitFor(() => expect(document.activeElement).toBe(editor()));
    screen.getByRole("complementary", { name: "This clip" });
    resize(false);
    expect(sheet()).toBeNull();
  });

  it("opens as a sheet, with focus where it was, when the column becomes one while holding it", async () => {
    stubScreen(true);
    layOutBoxes();
    render(<Page />);
    screen.getByRole("button", { name: "+1h" }).focus();
    resize(false);
    await waitFor(() => expect(sheet()).not.toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "+1h" })),
    );
  });

  it("stays closed when the column becomes a sheet while not holding focus", () => {
    stubScreen(true);
    render(<Page />);
    resize(false);
    expect(sheet()).toBeNull();
  });
});

describe("ClipPanel crossing `lg`", () => {
  const field = () => screen.getByPlaceholderText<HTMLInputElement>("Passphrase");

  it("keeps a half-typed form, and its focus, when the sheet becomes the column", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(field(), "half typed");
    field().setSelectionRange(4, 4);
    resize(true);
    expect(field().value).toBe("half typed");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 4]);
  });

  it("keeps a half-typed form, and its focus, when the column becomes a sheet", async () => {
    stubScreen(true);
    layOutBoxes();
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(field(), "half typed");
    field().setSelectionRange(4, 4);
    resize(false);
    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(field().value).toBe("half typed");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    // Where the caret was, not the whole passphrase selected for the next key to replace.
    expect([field().selectionStart, field().selectionEnd]).toEqual([4, 4]);
  });

  it("starts afresh once the user closes the sheet", async () => {
    stubScreen(false);
    const user = userEvent.setup();
    render(<Page />);
    await openSheet(user);
    await user.click(screen.getByRole("button", { name: /encrypt with passphrase/i }));
    await user.type(field(), "half typed");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());
    await openSheet(user);
    expect(screen.queryByPlaceholderText("Passphrase")).toBeNull();
  });
});
