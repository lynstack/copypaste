import { PANEL_ROW } from "./panel-rows";

/**
 * Marks the controls of one setting, drawn alike in the sheet and in the header's panel, by the
 * setting they belong to (a `PANEL_ROW`): what lets focus find the same control across `lg`.
 */
export const panelPart = (owner: string) => ({ "data-panel-part": owner });

/** Marks the sheet's row of a setting (a `PANEL_ROW`), whose line is its first button. */
export const settingsRow = (row: string) => ({ "data-settings-row": row });

const PART = "data-panel-part";
const ROW = "data-settings-row";
const FOCUSABLE = "button, input, textarea, select, a[href], [tabindex]";

/** Where focus was in the clip's settings: `owner`'s control at that index, or its row's line. */
export type FocusInSettings = { owner: string; at: number | "line" };

/**
 * Where `element`, which held focus, sat in the clip's settings: among a setting's controls, or on
 * the line of the row open (`openRow`); null anywhere else.
 */
export function focusInSettings(element: Element, openRow: string | null): FocusInSettings | null {
  const part = element.closest(`[${PART}]`);
  const owner = part?.getAttribute(PART);
  if (part && owner) return { owner, at: [...part.querySelectorAll(FOCUSABLE)].indexOf(element) };
  const row = element.closest(`[${ROW}]`);
  const line = row?.querySelector("button") === element ? row?.getAttribute(ROW) : null;
  return line && line === openRow ? { owner: line, at: "line" } : null;
}

/** The settings the sheet opens a row for; the header has a panel for each. */
const SHEET_ROWS: readonly string[] = [
  PANEL_ROW.encryption,
  PANEL_ROW.readLink,
  PANEL_ROW.writeLink,
  PANEL_ROW.devices,
  PANEL_ROW.delete,
];

/** The settings the sheet shows with no row to open, each a panel of the header's. */
const SHEET_SHOWS: readonly string[] = [PANEL_ROW.burn, PANEL_ROW.expiry];

/**
 * What the screen crossing `lg` (to `wide` or not) opens in the new place for the setting focus
 * was in (`from`): the row or panel to open (`row`, null for none: the sheet alone below `lg`), and
 * the control to focus there. Null where the new place has nothing for it (the share menu, the
 * sheet's line of a row it hadn't open), so nothing opens.
 */
export function carriedAcross(
  from: FocusInSettings | null,
  wide: boolean,
): { row: string | null; focus: FocusInSettings } | null {
  if (!from) return null;
  const { owner } = from;
  if (wide) {
    if (!SHEET_ROWS.includes(owner) && !SHEET_SHOWS.includes(owner)) return null;
    return { row: owner, focus: from.at === "line" ? { owner, at: 0 } : from };
  }
  // The header's More holds Delete clip, the sheet's row of its own.
  if (owner === PANEL_ROW.more)
    return { row: null, focus: { owner: PANEL_ROW.delete, at: "line" } };
  if (SHEET_ROWS.includes(owner)) return { row: owner, focus: from };
  if (SHEET_SHOWS.includes(owner)) return { row: null, focus: from };
  return null;
}

/** The control `focus` names, once its setting shows on the page; null until it does. */
export function findInSettings({ owner, at }: FocusInSettings): HTMLElement | null {
  const escaped = CSS.escape(owner);
  if (at === "line") return document.querySelector<HTMLElement>(`[${ROW}="${escaped}"] button`);
  const part = document.querySelector(`[${PART}="${escaped}"]`);
  const controls = part?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [];
  return controls[at] ?? controls[0] ?? null;
}
