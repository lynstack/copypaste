// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "#/shared/api";
import {
  eventually,
  openPanelRows,
  openShareMenu,
  openTab,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { world } from "../test/fake-world";
import { holdAt } from "../test/held-requests";
import { WIDE_SCREEN } from "./panel/clip-panel";

setupClipEditorTests();

let wide = true;
const widthListeners = new Set<() => void>();

beforeEach(() => {
  wide = true;
  widthListeners.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === WIDE_SCREEN && wide;
    },
    // Only the width's: CodeMirror listens for printing too.
    addEventListener: (_: string, listener: () => void) => {
      if (query === WIDE_SCREEN) widthListeners.add(listener);
    },
    removeEventListener: (_: string, listener: () => void) => widthListeners.delete(listener),
  }));
  // A box, as a browser gives: without one, Ark's focus trap takes no control for one to focus.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1);
});

/** The window crosses `lg`, to wide or not. */
function resize(isWide: boolean) {
  wide = isWide;
  act(() => widthListeners.forEach((listener) => listener()));
}

const sheet = () => within(screen.getByRole("dialog", { name: "Clip settings" }));
const headerPanel = (name: string) => within(screen.getByRole("dialog", { name }));
const focused = () => document.activeElement;
/** The sheet's line that opens Delete clip, not the button that deletes. */
const deleteLine = () =>
  sheet()
    .getAllByRole("button", { name: /^Delete clip/ })
    .find((button) => button.hasAttribute("aria-expanded")) as HTMLElement;

async function openClip() {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  return a;
}

async function openSheet() {
  await setupUser().click(screen.getByRole("button", { name: /^Clip settings/ }));
  return eventually(() => sheet());
}

describe("ClipEditor's settings crossing `lg`", () => {
  it("keeps a passphrase half typed in the header as the screen shrinks, in the sheet's row", async () => {
    await openClip();
    await openPanelRows("Encryption");
    const user = setupUser();
    await user.type(headerPanel("Encryption").getByPlaceholderText("Passphrase"), "half typed");

    resize(false);
    const field = await eventually(() => sheet().getByPlaceholderText("Passphrase"));
    expect((field as HTMLInputElement).value).toBe("half typed");
    expect(
      sheet()
        .getByRole("button", { name: /^Encryption/ })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await eventually(() => expect(focused()).toBe(field));
  });

  it("keeps a passphrase half typed in the sheet as the screen grows, in the header's panel", async () => {
    wide = false;
    await openClip();
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await user.type(await eventually(() => sheet().getByPlaceholderText("Passphrase")), "half");

    resize(true);
    const field = await eventually(() =>
      headerPanel("Encryption").getByPlaceholderText("Passphrase"),
    );
    expect((field as HTMLInputElement).value).toBe("half");
    expect(screen.queryByRole("dialog", { name: "Clip settings" })).toBeNull();
    await eventually(() => expect(focused()).toBe(field));
  });

  it("keeps a generated passphrase showing, and focus on the button that generated it", async () => {
    await openClip();
    await openPanelRows("Encryption");
    await setupUser().click(
      headerPanel("Encryption").getByRole("button", { name: "Generate one" }),
    );
    const generated = (
      headerPanel("Encryption").getByPlaceholderText("Passphrase") as HTMLInputElement
    ).value;
    const button = headerPanel("Encryption").getByRole("button", { name: /^Generate/ });
    button.focus();

    resize(false);
    const field = await eventually(() => sheet().getByPlaceholderText("Passphrase"));
    expect((field as HTMLInputElement).value).toBe(generated);
    expect(field.getAttribute("type")).toBe("text");
    await eventually(() =>
      expect(focused()).toBe(sheet().getByRole("button", { name: /^Generate/ })),
    );
  });

  it("keeps the secret link's confirm open, focus on its button", async () => {
    await openClip();
    await openPanelRows("Encryption");
    const turnOn = () => headerPanel("Encryption").getByRole("button", { name: "Turn on" });
    await setupUser().click(turnOn());
    // The confirm's own Turn on, in place of the button that asked it.
    const confirm = await eventually(() => {
      const shown = turnOn();
      expect(shown).toBe(focused());
      return shown;
    });
    expect(confirm.closest('[role="group"]')).not.toBeNull();

    resize(false);
    await eventually(() => {
      const group = focused()?.closest('[role="group"]');
      expect(
        sheet()
          .getByRole("button", { name: /^Encryption/ })
          .getAttribute("aria-expanded"),
      ).toBe("true");
      expect(group?.textContent).toBe(confirm.closest('[role="group"]')?.textContent);
    });
  });

  it("keeps delete asked again in the header's More, in the sheet's row", async () => {
    await openClip();
    await openPanelRows("More");
    const user = setupUser();
    await user.click(headerPanel("More").getByRole("button", { name: /^Delete clip/ }));
    const cancel = headerPanel("More").getByRole("button", { name: "Cancel" });
    cancel.focus();

    resize(false);
    await eventually(() => expect(deleteLine().getAttribute("aria-expanded")).toBe("true"));
    await eventually(() => expect(focused()).toBe(sheet().getByRole("button", { name: "Cancel" })));
  });

  it("goes from the header's More to the sheet's line for Delete clip", async () => {
    await openClip();
    await openPanelRows("More");
    headerPanel("More")
      .getByRole("button", { name: /^Delete clip/ })
      .focus();

    resize(false);
    await eventually(() => expect(focused()).toBe(deleteLine()));
    expect(focused()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the expiry's choices open, from the header's chip to the sheet's card", async () => {
    await openClip();
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: /^Expiry/ }));
    await user.click(headerPanel("Expiry").getByRole("button", { name: "Change" }));
    const done = headerPanel("Expiry").getByRole("button", { name: "Done" });
    done.focus();

    resize(false);
    await eventually(() => expect(focused()).toBe(sheet().getByRole("button", { name: "Done" })));
    expect(focused()?.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens burn after read's panel as the screen grows with focus on the sheet's switch", async () => {
    wide = false;
    await openClip();
    await openSheet();
    sheet()
      .getByRole("switch", { name: /^Burn after read/ })
      .focus();

    resize(true);
    await eventually(() =>
      expect(focused()).toBe(
        headerPanel("Burn after read").getByRole("switch", { name: /^Burn after read/ }),
      ),
    );
  });

  it("opens nothing for the share menu as the screen shrinks, focus going to the text", async () => {
    const a = await openClip();
    await openShareMenu();
    await eventually(() =>
      expect(screen.getByRole("dialog", { name: "Share this clip" }).contains(focused())).toBe(
        true,
      ),
    );

    resize(false);
    expect(screen.queryByRole("dialog", { name: "Clip settings" })).toBeNull();
    await eventually(() => expect(a.field().contains(focused())).toBe(true));
  });

  it("drops what another setting held, carrying only the one focus was in", async () => {
    wide = false;
    await openClip();
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await user.type(await eventually(() => sheet().getByPlaceholderText("Passphrase")), "dropped");
    sheet().getByRole("button", { name: "Change" }).focus();

    resize(true);
    await eventually(() => headerPanel("Expiry"));
    await eventually(() => expect(screen.queryByRole("dialog", { name: "Encryption" })).toBeNull());
    await openPanelRows("Encryption");
    expect(
      (headerPanel("Encryption").getByPlaceholderText("Passphrase") as HTMLInputElement).value,
    ).toBe("");
  });

  it("keeps focus on a control after the first, in a panel the screen growing opens", async () => {
    wide = false;
    await openClip();
    await openSheet();
    const added = () =>
      within(screen.getByRole("group", { name: "Add time" })).getAllByRole("button");
    (added()[1] as HTMLElement).focus();

    resize(true);
    await eventually(() => headerPanel("Expiry"));
    await eventually(() => expect(focused()).toBe(added()[1]));
  });

  it("never hands focus to the text on the way from the sheet to the header's panel", async () => {
    wide = false;
    const a = await openClip();
    // Found now: the sheet hides the page behind it from the accessibility tree.
    const text = a.field();
    await openSheet();
    await setupUser().click(sheet().getByRole("button", { name: /^Encryption/ }));
    const field = await eventually(() => sheet().getByPlaceholderText("Passphrase"));
    field.focus();
    const tookFocus = vi.fn();
    text.addEventListener("focusin", tookFocus);

    resize(true);
    await eventually(() =>
      expect(focused()).toBe(headerPanel("Encryption").getByPlaceholderText("Passphrase")),
    );
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(tookFocus).not.toHaveBeenCalled();
  });

  it("keeps a delete in flight busy as the screen shrinks, deleting once", async () => {
    await openClip();
    const remove = vi.spyOn(api, "remove");
    await openPanelRows("More");
    const user = setupUser();
    await user.click(headerPanel("More").getByRole("button", { name: /^Delete clip/ }));
    const release = holdAt("removeGate");
    await user.click(
      headerPanel("More")
        .getAllByRole("button", { name: /^Delete clip/ })
        .at(-1) as HTMLElement,
    );
    expect(remove).toHaveBeenCalledOnce();

    resize(false);
    await eventually(() => expect(deleteLine().getAttribute("aria-expanded")).toBe("true"));
    const deleteAgain = sheet()
      .getAllByRole("button", { name: /^Delete clip/ })
      .find((button) => !button.hasAttribute("aria-expanded")) as HTMLElement;
    expect(deleteAgain.getAttribute("aria-disabled")).toBe("true");
    expect(sheet().getByRole("button", { name: "Cancel" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    await user.click(deleteAgain);
    expect(remove).toHaveBeenCalledOnce();

    await release();
    await eventually(() => expect(world.clip).toBeNull());
  });

  it("keeps a secret link being turned on busy as the screen grows, until it is on", async () => {
    wide = false;
    await openClip();
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await user.click(await eventually(() => sheet().getByRole("button", { name: "Turn on" })));
    const release = holdAt("settingGate");
    await user.click(await eventually(() => sheet().getByRole("button", { name: "Turn on" })));

    resize(true);
    const turnOn = await eventually(() =>
      headerPanel("Encryption").getByRole("button", { name: "Turn on" }),
    );
    expect(turnOn.getAttribute("aria-disabled")).toBe("true");

    await release();
    await eventually(() => expect(world.clip?.keyId).not.toBeNull());
    await eventually(() =>
      expect(headerPanel("Encryption").queryByRole("button", { name: "Turn on" })).toBeNull(),
    );
  });

  it("opens the header's panel of the row whose line held focus, focus on its first control", async () => {
    wide = false;
    await openClip();
    await openSheet();
    const user = setupUser();
    await user.click(sheet().getByRole("button", { name: /^Encryption/ }));
    await eventually(() => sheet().getByPlaceholderText("Passphrase"));
    sheet()
      .getByRole("button", { name: /^Encryption/ })
      .focus();

    resize(true);
    await eventually(() =>
      expect(focused()).toBe(headerPanel("Encryption").getByPlaceholderText("Passphrase")),
    );
  });

  it("focuses as usual what opens after the setting carried took focus", async () => {
    await openClip();
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: /^Expiry/ }));
    const added = () =>
      within(screen.getByRole("group", { name: "Add time" })).getAllByRole("button");
    (added()[1] as HTMLElement).focus();
    resize(false);
    await eventually(() => expect(focused()).toBe(added()[1]));
    // The frames the sheet may still ask for the control in, which a person takes longer than.
    await act(() => vi.advanceTimersByTimeAsync(100));

    await user.click(sheet().getByRole("button", { name: "Close" }));
    await eventually(() =>
      expect(screen.queryByRole("dialog", { name: "Clip settings" })).toBeNull(),
    );
    await openSheet();
    // The sheet itself, as whenever it opens, not the control carried into it before.
    await eventually(() =>
      expect(focused()).toBe(screen.getByRole("dialog", { name: "Clip settings" })),
    );
  });

  it("keeps a passphrase being set busy as the screen shrinks, until it is set", async () => {
    await openClip();
    await openPanelRows("Encryption");
    const user = setupUser();
    await user.type(
      headerPanel("Encryption").getByPlaceholderText("Passphrase"),
      "a long passphrase",
    );
    const release = holdAt("settingGate");
    await user.click(headerPanel("Encryption").getByRole("button", { name: "Encrypt" }));

    resize(false);
    const encrypt = await eventually(() => sheet().getByRole("button", { name: "Encrypt" }));
    expect(encrypt.getAttribute("aria-disabled")).toBe("true");

    await release();
    await eventually(() => expect(world.clip?.keyId).not.toBeNull());
  });
});
