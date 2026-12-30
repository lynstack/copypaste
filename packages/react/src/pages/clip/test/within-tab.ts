import { type BoundFunctions, queries, waitFor, within } from "@testing-library/react";

/**
 * What a page rendered in `container` shows: the page itself, and each panel or menu one of its
 * buttons has open, which gom draws at the end of the document.
 */
function shownBy(container: HTMLElement): HTMLElement[] {
  const shown = [container];
  const add = (element: HTMLElement | null) => {
    if (element && !shown.some((held) => held.contains(element))) shown.push(element);
  };
  // Grows as it goes: a panel's own buttons open panels too.
  for (const part of shown) {
    for (const button of part.querySelectorAll('[aria-expanded="true"][aria-controls]')) {
      add(document.getElementById(button.getAttribute("aria-controls") ?? ""));
    }
  }
  return shown;
}

type Query = (...args: unknown[]) => unknown;

/**
 * Testing Library's `within` for one page of several in a document: over what the page shows
 * (`shownBy`), wherever in the document it is drawn.
 */
export function withinTab(container: HTMLElement): BoundFunctions<typeof queries> {
  const bound = (name: string): Query => {
    const [, kind, all, by] = /^(get|query|find)(All)?(By.+)$/.exec(name) ?? [];
    const matches = (args: unknown[]) =>
      shownBy(container).flatMap((part) => {
        const inPart = within(part) as unknown as Record<string, (...a: unknown[]) => unknown[]>;
        return inPart[`queryAll${by}`]?.(...args) ?? [];
      });
    const get: Query = (...args) => {
      const found = matches(args);
      if (all && (found.length > 0 || kind === "query")) return found;
      if (found.length > 1) throw new Error(`${name} found ${found.length} elements in the tab`);
      if (found.length === 1) return found[0];
      if (kind === "query") return null;
      throw new Error(`${name}(${args.map(String).join(", ")}) found nothing in the tab`);
    };
    return kind === "find" ? (...args) => waitFor(() => get(...args)) : get;
  };
  return Object.fromEntries(
    Object.keys(queries).map((name) => [name, bound(name)]),
  ) as unknown as BoundFunctions<typeof queries>;
}
