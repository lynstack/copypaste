"use client";

import {
  createContext,
  use,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";

/**
 * Where the clip's settings show: the header's buttons from `lg` (`wide`), else the sheet. A
 * setting's form unmounts from one place and mounts in the other as the screen crosses `lg`.
 */
export type Place = "wide" | "narrow";

/**
 * A draft's key: the setting it belongs to (a `PANEL_ROW`), which owns it, then its own name.
 * Crossing `lg` keeps only the drafts of the setting the person was in.
 */
export const draftKey = (owner: string, name: string) => `${owner}/${name}`;

const ownerOf = (key: string) => key.slice(0, key.indexOf("/"));

/**
 * The forms' state in the clip's settings, held by the page rather than each form: what each has
 * typed, asked or sent (`values`), and each key's lifetime (`epochs`), which a form's unmount ends.
 */
export type DraftState = {
  place: Place;
  values: Readonly<Record<string, unknown>>;
  epochs: Readonly<Record<string, number>>;
};

const epochOf = (state: DraftState, key: string) => state.epochs[key] ?? 0;

/** `state` without the drafts `drop` names, each key's lifetime ended. */
function dropDrafts(state: DraftState, drop: (key: string) => boolean): DraftState {
  const values = Object.fromEntries(Object.entries(state.values).filter(([key]) => !drop(key)));
  const ended = Object.keys(state.values).filter(drop);
  if (ended.length === 0) return state;
  const epochs = { ...state.epochs };
  for (const key of ended) epochs[key] = epochOf(state, key) + 1;
  return { ...state, values, epochs };
}

/** `state` without `key`'s draft, its lifetime ended though it held none. */
function forget(state: DraftState, key: string): DraftState {
  const values = Object.fromEntries(Object.entries(state.values).filter(([held]) => held !== key));
  return { ...state, values, epochs: { ...state.epochs, [key]: epochOf(state, key) + 1 } };
}

/** The drafts the page holds for the clip's settings' forms (`useDraftStore`). */
export type PanelDrafts = ReturnType<typeof useDraftStore>;

/**
 * Holds the clip's settings' drafts for the page, through `PanelDraftsContext`, so a form keeps
 * what it holds while it unmounts from one place and mounts in the other (`cross`). A form that
 * unmounts within its place (closed, or no longer offered) forgets its drafts; a write that comes
 * after that, from work it had in flight, is dropped.
 */
export function useDraftStore(place: Place) {
  const [state, setState] = useState<DraftState>({ place, values: {}, epochs: {} });
  if (state.place !== place) setState({ ...state, place });
  // Forgetting waits a microtask, so a form React unmounts and mounts again at once (Strict Mode
  // in development) keeps its drafts.
  const pendingForgets = useRef(new Set<string>());
  return {
    place: state.place,
    state,
    /**
     * Sets `key`'s draft for a form mounted while its epoch was `epoch`; dropped once that form's
     * lifetime ended. Undefined clears it.
     */
    write: (key: string, epoch: number, next: (value: unknown) => unknown) =>
      setState((current) => {
        if (epochOf(current, key) !== epoch) return current;
        const value = next(current.values[key]);
        const values = { ...current.values };
        if (value === undefined) delete values[key];
        else values[key] = value;
        return { ...current, values };
      }),
    /** Marks `key` as mounted, cancelling a pending forget of it. */
    mounted: (key: string) => {
      pendingForgets.current.delete(key);
    },
    /** Forgets `key` unmounted in `from`, unless the form mounts again or the screen crossed. */
    unmounted: (key: string, from: Place) => {
      pendingForgets.current.add(key);
      queueMicrotask(() => {
        if (!pendingForgets.current.delete(key)) return;
        setState((current) => (current.place === from ? forget(current, key) : current));
      });
    },
    /** As the screen crosses `lg`, keeps only the drafts of `owner`, the setting carried across. */
    keepOnly: (owner: string | null) =>
      setState((current) => dropDrafts(current, (key) => ownerOf(key) !== owner)),
  };
}

export const PanelDraftsContext = createContext<PanelDrafts | null>(null);

/** Sets a draft to a value, or to an update of the latest. */
export type SetDraft<T> = (next: T | ((latest: T) => T)) => void;

/**
 * A form's state in the clip's settings, under `key` (`draftKey`): held by the page
 * (`PanelDraftsContext`) where there is one, so it crosses `lg` with the form; else by the form.
 * It starts at `initial` and ends as the form unmounts within its place. The setter takes the
 * next value or an update of the latest; one called after the form's lifetime ended does nothing.
 * A null key keeps it in the form, wherever it is.
 */
export function usePanelDraft<T>(key: string | null, initial: T): readonly [T, SetDraft<T>] {
  const page = use(PanelDraftsContext);
  const store = key === null ? null : page;
  const [own, setOwn] = useState(initial);
  const place = store?.place;
  const mount = useEffectEvent((mountedKey: string) => store?.mounted(mountedKey));
  const unmount = useEffectEvent((unmountedKey: string, from: Place) =>
    store?.unmounted(unmountedKey, from),
  );
  useLayoutEffect(() => {
    if (key === null || place === undefined) return;
    mount(key);
    return () => unmount(key, place);
  }, [key, place]);
  if (!store || key === null) return [own, setOwn];
  const { state, write } = store;
  const epoch = epochOf(state, key);
  const value = key in state.values ? (state.values[key] as T) : initial;
  const set: SetDraft<T> = (next) =>
    write(key, epoch, (latest) => {
      const resolved =
        typeof next === "function"
          ? (next as (latest: T) => T)(latest === undefined ? initial : (latest as T))
          : next;
      return Object.is(resolved, initial) ? undefined : resolved;
    });
  return [value, set];
}

/**
 * Runs work a form in the clip's settings sends (`send`), and says while it is in flight (`busy`):
 * a draft under `key`, so a form carried across `lg` mid-change stays busy until the work settles,
 * and offers it no second time. A failure reaches the error boundary, as a transition's does.
 */
export function usePanelWork(key: string | null) {
  const [busy, setBusy] = usePanelDraft(key, false);
  const [, startTransition] = useTransition();
  const send = (work: () => Promise<void>) => {
    setBusy(true);
    startTransition(async () => {
      try {
        await work();
      } finally {
        setBusy(false);
      }
    });
  };
  return [busy, send] as const;
}
