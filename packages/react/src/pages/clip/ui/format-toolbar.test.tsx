// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NO_FORMATS } from "#/shared/editor";
import { LocaleProvider } from "#/shared/i18n";
import { FormatButtons } from "./format-toolbar";
import { useKeyboardInset, useTypingOnTouch } from "./typing-on-touch";

function Touch() {
  return `${useTypingOnTouch()} ${useKeyboardInset()}`;
}

describe("the format buttons, rendered on the server", () => {
  it("name each shortcut as a keyboard other than Apple's spells it", () => {
    const html = renderToString(
      <LocaleProvider locale="en">
        <FormatButtons
          formats={{ ...NO_FORMATS, pressed: new Set(["bold"]) }}
          history={{ canUndo: false, canRedo: false }}
          onCommand={() => {}}
        />
      </LocaleProvider>,
    );
    expect(html).toContain('title="Bold (Ctrl+B)"');
    expect(html).toContain('aria-keyshortcuts="Control+b"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("see no typing on a touch screen and no keyboard", () => {
    expect(renderToString(<Touch />)).toBe("false 0");
  });
});
