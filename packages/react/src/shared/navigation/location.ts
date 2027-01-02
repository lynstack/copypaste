const listeners = new Set<() => void>();

/**
 * Calls `onChange` each time the page's location may have changed without a page of its own:
 * Back and Forward (`popstate`), a fragment edited by hand (`hashchange`), and `pushLocation` or
 * `replaceLocation`, whose history calls fire neither event. Returns what stops it.
 */
export function subscribeToLocation(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("popstate", onChange);
  window.addEventListener("hashchange", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("hashchange", onChange);
  };
}

/**
 * Whether `path` is another address of the page shown: its pathname, with any other query or
 * fragment. False for the very address shown, where there is nowhere to move.
 */
export function isPageShown(path: string): boolean {
  const { href, pathname } = window.location;
  const to = new URL(path, href);
  return to.pathname === pathname && to.href !== href;
}

function tellListeners() {
  for (const listener of listeners) listener();
}

/**
 * Moves the page to `path` without loading another, adding it to the history, and tells every
 * `subscribeToLocation` listener: for a path the page already shows, as a clip address's fragment.
 * Next.js takes native history calls into its router.
 */
export function pushLocation(path: string): void {
  window.history.pushState(null, "", path);
  tellListeners();
}

/** As `pushLocation`, but replaces the current history entry: Back never returns to it. */
export function replaceLocation(path: string): void {
  window.history.replaceState(null, "", path);
  tellListeners();
}
