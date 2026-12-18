"use client";

import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

/** The keys that move focus in a toolbar: where each goes from the button at `i` of `n`. */
const MOVES: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * Of a toolbar's `buttons`, those drawn: one a style hides at this width (shown in a
 * menu instead) takes no focus. A browser without `checkVisibility` takes them all.
 */
const drawn = (buttons: Iterable<HTMLButtonElement> = []) =>
  [...buttons].filter((button) => button.checkVisibility?.() ?? true);

/**
 * A row of buttons that takes one Tab stop, as WAI-ARIA's toolbar pattern has it: the arrow keys,
 * Home and End move focus among its buttons, and Tab comes back to the one focused last (the
 * first until then). A button that reads as disabled (`aria-disabled`) stays reachable, as the
 * pattern advises; one that isn't drawn (`display: none` at this width) is skipped.
 */
export function Toolbar({
  label,
  className,
  style,
  children,
}: {
  label: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  /**
   * For each of its buttons, in turn: makes the one at `at` (or the last, past the end) its one
   * Tab stop.
   */
  const stopAt =
    (at: number) => (button: HTMLButtonElement, i: number, all: readonly HTMLButtonElement[]) => {
      last.current = Math.min(at, all.length - 1);
      button.tabIndex = i === last.current ? 0 : -1;
    };
  // Every render, and as the window's width changes which of them are drawn.
  const setStop = () => {
    const all = ref.current?.querySelectorAll("button");
    // A hidden button keeps no Tab stop of its own: only the drawn ones share the one.
    all?.forEach((button) => (button.tabIndex = -1));
    drawn(all).forEach(stopAt(last.current));
  };
  useLayoutEffect(setStop);
  useEffect(() => {
    window.addEventListener("resize", setStop);
    return () => window.removeEventListener("resize", setStop);
  });
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      className={className}
      style={style}
      onFocus={(event) => {
        const all = drawn(event.currentTarget.querySelectorAll("button"));
        // A focus event's target is what took focus, any element inside.
        const target: EventTarget = event.target;
        const at = all.findIndex((button) => button === target);
        if (at >= 0) all.forEach(stopAt(at));
      }}
      onKeyDown={(event) => {
        const all = drawn(event.currentTarget.querySelectorAll("button"));
        const target: EventTarget = event.target;
        const at = all.findIndex((button) => button === target);
        const move = MOVES[event.key];
        if (!move || at < 0) return;
        event.preventDefault();
        all[move(at, all.length)]?.focus();
      }}
    >
      {children}
    </div>
  );
}
