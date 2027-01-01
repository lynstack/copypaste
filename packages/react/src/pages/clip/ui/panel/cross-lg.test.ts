// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { carriedAcross, findInSettings, focusInSettings, panelPart } from "./cross-lg";
import { PANEL_ROW } from "./panel-rows";

/** A setting's controls, marked as each place marks them, after a row's line. */
function drawSettings() {
  document.body.innerHTML = `
    <div data-settings-row="${PANEL_ROW.encryption}">
      <button>Encryption</button><a href="#more">More</a>
    </div>
    <div ${Object.entries(panelPart(PANEL_ROW.encryption))
      .map(([name, value]) => `${name}="${value}"`)
      .join(" ")}>
      <p>Words</p>
      <input aria-label="Passphrase" />
      <button>Generate one</button>
    </div>`;
  return {
    line: document.querySelector("[data-settings-row] button") as HTMLElement,
    field: document.querySelector("input") as HTMLElement,
    generate: document.querySelectorAll("button")[1] as HTMLElement,
  };
}

describe("focusInSettings", () => {
  it("names a setting's control by its index among them", () => {
    const { generate, field } = drawSettings();
    expect(focusInSettings(generate, null)).toEqual({ owner: PANEL_ROW.encryption, at: 1 });
    expect(focusInSettings(field, null)).toEqual({ owner: PANEL_ROW.encryption, at: 0 });
  });

  it("names the line of the row open, and of no other", () => {
    const { line } = drawSettings();
    expect(focusInSettings(line, PANEL_ROW.encryption)).toEqual({
      owner: PANEL_ROW.encryption,
      at: "line",
    });
    expect(focusInSettings(line, null)).toBeNull();
    expect(focusInSettings(document.body, PANEL_ROW.encryption)).toBeNull();
    // In the row, but not its line.
    const more = document.querySelector("a") as HTMLElement;
    expect(focusInSettings(more, PANEL_ROW.encryption)).toBeNull();
  });
});

describe("findInSettings", () => {
  it("finds the control at the index, else the setting's first, else nothing", () => {
    const { generate, field, line } = drawSettings();
    expect(findInSettings({ owner: PANEL_ROW.encryption, at: 1 })).toBe(generate);
    expect(findInSettings({ owner: PANEL_ROW.encryption, at: 9 })).toBe(field);
    expect(findInSettings({ owner: PANEL_ROW.encryption, at: "line" })).toBe(line);
    expect(findInSettings({ owner: PANEL_ROW.burn, at: 0 })).toBeNull();
  });
});

describe("carriedAcross", () => {
  const at = 2;

  it.each([
    PANEL_ROW.encryption,
    PANEL_ROW.readLink,
    PANEL_ROW.writeLink,
    PANEL_ROW.devices,
    PANEL_ROW.delete,
  ])("opens %s's row in the sheet and its panel in the header", (owner) => {
    expect(carriedAcross({ owner, at }, false)).toEqual({ row: owner, focus: { owner, at } });
    expect(carriedAcross({ owner, at }, true)).toEqual({ row: owner, focus: { owner, at } });
  });

  it.each([PANEL_ROW.burn, PANEL_ROW.expiry])(
    "shows %s in the sheet with no row open, and opens its panel in the header",
    (owner) => {
      expect(carriedAcross({ owner, at }, false)).toEqual({ row: null, focus: { owner, at } });
      expect(carriedAcross({ owner, at }, true)).toEqual({ row: owner, focus: { owner, at } });
    },
  );

  it("takes the header's More to the sheet's line for Delete clip", () => {
    expect(carriedAcross({ owner: PANEL_ROW.more, at: 0 }, false)).toEqual({
      row: null,
      focus: { owner: PANEL_ROW.delete, at: "line" },
    });
  });

  it("takes a row's line to its panel's first control", () => {
    expect(carriedAcross({ owner: PANEL_ROW.devices, at: "line" }, true)).toEqual({
      row: PANEL_ROW.devices,
      focus: { owner: PANEL_ROW.devices, at: 0 },
    });
  });

  it.each([PANEL_ROW.share, PANEL_ROW.qr, "other"])("carries nothing of %s", (owner) => {
    expect(carriedAcross({ owner, at }, false)).toBeNull();
    expect(carriedAcross({ owner, at }, true)).toBeNull();
  });

  it("carries nothing when focus was in no setting", () => {
    expect(carriedAcross(null, false)).toBeNull();
    expect(carriedAcross(null, true)).toBeNull();
  });
});
