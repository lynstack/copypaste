// @vitest-environment jsdom
import { PASSPHRASE_ADVISED_CHARACTERS } from "@copypaste/core/limits";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PasswordInput } from "#/shared/ui";
import {
  EMPTY_PASSPHRASE_DRAFT,
  NewPassphraseAid,
  useNewPassphrase,
  useNewPassphraseDraft,
} from "./new-passphrase";

const ADVICE = "Use 15 characters or more.";
const SHORT = "Short, so easy to guess. Use 15 or more.";
const COPY_NOW = "Copy it now: it isn't shown again.";
/** A generated passphrase: five groups of four of its alphabet. */
const GENERATED = /^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){4}$/;

/** A field for a new passphrase, as a form holds it. */
function Field() {
  const [value, setValue] = useState("");
  const fresh = useNewPassphrase(value, setValue);
  return (
    <>
      <PasswordInput
        {...fresh.field}
        aria-label="Passphrase"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <NewPassphraseAid {...fresh.aid} />
    </>
  );
}

/** The same field holding its whole draft, as a form in the clip's settings does. */
function DraftField() {
  const [draft, setDraft] = useState(EMPTY_PASSPHRASE_DRAFT);
  const fresh = useNewPassphraseDraft(draft, setDraft);
  return (
    <>
      <PasswordInput
        {...fresh.field}
        aria-label="Passphrase"
        value={draft.value}
        onChange={(e) => fresh.setValue(e.target.value)}
      />
      <NewPassphraseAid {...fresh.aid} />
    </>
  );
}

function renderWith(FieldUnder: typeof Field) {
  const user = userEvent.setup();
  render(<FieldUnder />);
  const field = screen.getByLabelText<HTMLInputElement>("Passphrase");
  /** What the field is described by: the line under it. */
  const advice = () => document.getElementById(field.getAttribute("aria-describedby") ?? "");
  const generate = () =>
    user.click(screen.getByRole("button", { name: /^Generate (one|another)$/ }));
  return { user, field, advice, generate };
}

describe.each([
  ["its text held by its form", Field],
  ["its whole draft held", DraftField],
])("a new passphrase's field, %s", (_held, FieldUnder) => {
  const renderField = () => renderWith(FieldUnder);

  it("advises a long passphrase before any is typed, warning of nothing", () => {
    const { field, advice } = renderField();
    expect(advice()?.textContent).toBe(ADVICE);
    expect(advice()?.querySelector("svg")).toBeNull();
    expect(field.type).toBe("password");
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it.each([
    ["one character", 1, SHORT, true],
    ["one under the advised count", PASSPHRASE_ADVISED_CHARACTERS - 1, SHORT, true],
    ["the advised count", PASSPHRASE_ADVISED_CHARACTERS, ADVICE, false],
  ])("of %s typed, says what its length calls for", async (_case, length, words, warns) => {
    const { user, field, advice } = renderField();
    await user.type(field, "a".repeat(length));
    expect(advice()?.textContent).toBe(words);
    // The warning has its icon too: its color is never the only sign.
    expect(advice()?.querySelector("svg") !== null).toBe(warns);
    expect(field.type).toBe("password");
  });

  it("generates a passphrase into the field, shown, and says to copy it now", async () => {
    const { field, advice, generate } = renderField();
    screen.getByRole("button", { name: "Generate one" });
    await generate();
    screen.getByRole("button", { name: "Generate another" });
    expect(field.value).toMatch(GENERATED);
    expect(field.type).toBe("text");
    expect(advice()?.textContent).toBe(COPY_NOW);
    expect(advice()?.querySelector("svg")).not.toBeNull();
  });

  it("copies the passphrase it generated", async () => {
    const { user, field, generate } = renderField();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await generate();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(field.value);
    screen.getByRole("button", { name: "Copied" });
  });

  it("generates another over the first", async () => {
    const { field, generate } = renderField();
    await generate();
    const first = field.value;
    await generate();
    expect(field.value).toMatch(GENERATED);
    expect(field.value).not.toBe(first);
    expect(field.type).toBe("text");
  });

  it("stays hidden once the person hides a generated passphrase, which is still to copy", async () => {
    const { user, field, advice, generate } = renderField();
    await generate();
    await user.click(screen.getByRole("button", { name: "Hide passphrase" }));
    expect(field.type).toBe("password");
    expect(advice()?.textContent).toBe(COPY_NOW);
    await user.click(screen.getByRole("button", { name: "Show passphrase" }));
    expect(field.type).toBe("text");
  });

  it("treats a generated passphrase the person changed as one typed", async () => {
    const { user, field, advice, generate } = renderField();
    await generate();
    await user.type(field, "x");
    expect(advice()?.textContent).toBe(ADVICE);
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    // Still shown: the person is reading what they change.
    expect(field.type).toBe("text");
  });

  it("hides what is typed over a generated passphrase, all of it replaced", async () => {
    const { user, field, advice, generate } = renderField();
    await generate();
    await user.tripleClick(field);
    await user.keyboard("mine");
    expect(field.value).toBe("mine");
    expect(field.type).toBe("password");
    expect(advice()?.textContent).toBe(SHORT);
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("reads each warning to screen readers as it appears, and plain advice never", async () => {
    const { user, field, generate } = renderField();
    expect(announcedLines("polite")).toEqual([]);
    await user.type(field, "ab");
    expect(announcedLines("polite")).toEqual([SHORT]);
    await user.type(field, "c".repeat(PASSPHRASE_ADVISED_CHARACTERS));
    expect(announcedLines("polite")).toEqual([SHORT]);
    await generate();
    expect(announcedLines("polite")).toEqual([SHORT, COPY_NOW]);
    // Another passphrase is another to copy.
    await generate();
    expect(announcedLines("polite")).toEqual([SHORT, COPY_NOW, COPY_NOW]);
  });

  it("lets the person show an empty field again once a generated passphrase was cleared", async () => {
    const { user, field, generate } = renderField();
    await generate();
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Show passphrase" }));
    expect(field.type).toBe("text");
    await user.type(field, "typed");
    expect(field.type).toBe("text");
  });

  it("hides what is typed after a generated passphrase is cleared", async () => {
    const { user, field, advice, generate } = renderField();
    await generate();
    await user.clear(field);
    expect(field.type).toBe("password");
    expect(advice()?.textContent).toBe(ADVICE);
    await user.type(field, "typed");
    expect(field.type).toBe("password");
    expect(advice()?.textContent).toBe(SHORT);
  });

  it("keeps what the person chose to show while the field is empty", async () => {
    const { user, field } = renderField();
    await user.click(screen.getByRole("button", { name: "Show passphrase" }));
    await user.type(field, "a");
    await user.clear(field);
    expect(field.type).toBe("text");
  });
});
