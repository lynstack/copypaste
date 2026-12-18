// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { defined } from "@copypaste/vitest-config";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  editorField,
  eventually,
  openTab,
  selectIn,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const TABLE = "| a   | b   |\n| --- | --- |\n| c   | d   |";

/** Opens the page of a clip holding `content`, the caret at `caret` in its focused text. */
async function openWith(content: string, caret: number) {
  world.clip = clipFixture({ content });
  const tab = openTab();
  await eventually(() => expect(tab.text()).toBe(content));
  const field = editorField(document.body);
  act(() => field.focus());
  selectIn(field, caret, caret);
  return { tab, field };
}

const names = (items: HTMLElement[]) => items.map((item) => item.textContent);
const disabled = (items: HTMLElement[]) =>
  items
    .filter((item) => item.getAttribute("aria-disabled") === "true")
    .map((item) => item.textContent);

describe("ClipEditor's tables", () => {
  it("inserts a table from the toolbar, the caret in its first cell", async () => {
    const { tab, field } = await openWith("", 0);
    await setupUser().click(screen.getByRole("button", { name: "Insert table" }));
    expect(tab.text()).toBe("\n|     |     |\n| --- | --- |\n|     |     |\n");
    expect(document.activeElement).toBe(field);
    // In the table now, the button opens its menu instead.
    expect(screen.queryByRole("button", { name: "Insert table" })).toBeNull();
    screen.getByRole("button", { name: "Table" });
  });

  it("opens the table's menu from the toolbar: a row's and a column's commands, and sorting", async () => {
    const { tab, field } = await openWith(TABLE, TABLE.indexOf("c") + 1);
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "Table" }));
    const menu = await screen.findByRole("menu", { name: "Table" });
    expect(names(within(menu).getAllByRole("menuitem"))).toEqual([
      "Row",
      "Column",
      "Sort by column (A to Z)",
      "Sort by column (Z to A)",
    ]);
    // One row under the header: nothing to sort.
    expect(disabled(within(menu).getAllByRole("menuitem"))).toEqual([
      "Sort by column (A to Z)",
      "Sort by column (Z to A)",
    ]);

    await user.click(within(menu).getByRole("menuitem", { name: "Row" }));
    const rows = await screen.findByRole("menuitem", { name: "Add row below" });
    const rowMenu = rows.closest<HTMLElement>("[role=menu]");
    if (!rowMenu) throw new Error("The row's commands are in no menu");
    expect(names(within(rowMenu).getAllByRole("menuitem"))).toEqual([
      "Add row above",
      "Add row below",
      "Move row up",
      "Move row down",
      "Duplicate row",
      "Delete row",
    ]);
    expect(disabled(within(rowMenu).getAllByRole("menuitem"))).toEqual([
      "Move row up",
      "Move row down",
    ]);
    expect(within(rowMenu).getAllByRole("separator")).toHaveLength(2);

    await user.click(rows);
    expect(tab.text()).toBe(`${TABLE}\n|     |     |`);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(field));
  });

  it("follows the caret from cell to cell of one table: what the header can't do, a row can", async () => {
    const { field } = await openWith(TABLE, 3);
    const user = setupUser();
    /** Whether the row of the caret's cell can be deleted, as the menu says. */
    const deletes = async () => {
      await user.click(screen.getByRole("button", { name: "Table" }));
      await user.click(await screen.findByRole("menuitem", { name: "Row" }));
      const entry = await screen.findByRole("menuitem", { name: "Delete row" });
      const can = entry.getAttribute("aria-disabled") !== "true";
      await user.keyboard("{Escape}{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
      return can;
    };
    expect(await deletes()).toBe(false);
    act(() => field.focus());
    selectIn(field, TABLE.indexOf("c") + 1, TABLE.indexOf("c") + 1);
    expect(await deletes()).toBe(true);
  });

  it("lists a column's commands, the alignment it has disabled", async () => {
    const aligned = TABLE.replace("| --- | --- |", "| :-- | --- |");
    const { tab } = await openWith(aligned, 3);
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "Table" }));
    await user.click(await screen.findByRole("menuitem", { name: "Column" }));
    const right = await screen.findByRole("menuitem", { name: "Align right" });
    const columnMenu = right.closest<HTMLElement>("[role=menu]");
    if (!columnMenu) throw new Error("The column's commands are in no menu");
    expect(names(within(columnMenu).getAllByRole("menuitem"))).toEqual([
      "Add column to the left",
      "Add column to the right",
      "Move column left",
      "Move column right",
      "Align left",
      "Align center",
      "Align right",
      "Reset column alignment",
      "Duplicate column",
      "Delete column",
    ]);
    expect(disabled(within(columnMenu).getAllByRole("menuitem"))).toEqual([
      "Move column left",
      "Align left",
    ]);
    await user.click(right);
    expect(tab.text()).toBe(TABLE.replace("| --- | --- |", "| --: | --- |"));
  });

  it("opens the table's menu where one is asked for in a cell, in place of the browser's", async () => {
    const sortable = `${TABLE}\n| a   | z   |`;
    const { tab, field } = await openWith(sortable, sortable.indexOf("c") + 1);
    // The keyboard's menu key: it points at no cell, and the caret is in one.
    expect(fireEvent.contextMenu(field, { button: 0 })).toBe(false);
    const menu = await screen.findByRole("menu", { name: "Table" });
    await setupUser().click(
      within(menu).getByRole("menuitem", { name: "Sort by column (A to Z)" }),
    );
    expect(tab.text()).toBe("| a   | b   |\n| --- | --- |\n| a   | z   |\n| c   | d   |");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(field));
  });

  it("hands focus back to the text when the menu asked for in a cell closes on no choice", async () => {
    const { tab, field } = await openWith(TABLE, 3);
    fireEvent.contextMenu(field, { button: 0 });
    await screen.findByRole("menu", { name: "Table" });
    await setupUser().keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(field));
    expect(tab.text()).toBe(TABLE);
  });

  it("opens the menu from the row over a touch screen's keyboard, which closing leaves no part of", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { tab, field } = await openWith(TABLE, TABLE.indexOf("c") + 1);
    const row = within(defined(screen.getAllByRole("toolbar", { name: "Formatting" })[1]));
    const button = row.getByRole("button", { name: "Table" });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    // A press keeps focus in the text, so the keyboard stays open until the menu shows.
    expect(fireEvent.pointerDown(button)).toBe(false);
    button.getBoundingClientRect = () => new DOMRect(40, 500, 44, 44);
    const user = setupUser();
    await user.click(button);
    const menu = await screen.findByRole("menu", { name: "Table" });
    // The menu took focus, and the row with it went: the menu is the page's, and stays.
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(screen.getAllByRole("toolbar", { name: "Formatting" })).toHaveLength(1);
    await user.click(within(menu).getByRole("menuitem", { name: "Row" }));
    await user.click(await screen.findByRole("menuitem", { name: "Duplicate row" }));
    expect(tab.text()).toBe(`${TABLE}\n| c   | d   |`);
    await eventually(() => expect(document.activeElement).toBe(field));
  });

  it("inserts a table from the row over a touch screen's keyboard", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { tab } = await openWith("", 0);
    const row = within(defined(screen.getAllByRole("toolbar", { name: "Formatting" })[1]));
    await setupUser().click(row.getByRole("button", { name: "Insert table" }));
    expect(tab.text()).toBe("\n|     |     |\n| --- | --- |\n|     |     |\n");
  });

  it("leaves the browser's menu to text outside a table", async () => {
    const { field } = await openWith(`text\n\n${TABLE}`, 2);
    expect(fireEvent.contextMenu(field, { button: 0 })).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
