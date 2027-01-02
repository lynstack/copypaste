"use client";

import { createContext, use, type ComponentType, type ReactNode } from "react";
import { isPageShown, pushLocation } from "./location";

/** How the page moves to another of its paths. */
export type Router = {
  /** Shows `path`, adding it to the history, unless it is the address shown. */
  push: (path: string) => void;
  /** Loads what `path` needs ahead of a `push`, where the host can. */
  prefetch: (path: string) => void;
};

/** A link to one of the page's paths, as the host renders one. */
export type LinkProps = { href: string; className?: string; children: ReactNode };

/** The host's navigation: its router, as a hook, and its link. */
export type Navigation = { useRouter: () => Router; Link: ComponentType<LinkProps> };

const browserRouter: Router = {
  push: (path) => window.location.assign(path),
  prefetch: () => {},
};

/** The browser's own: a page load for each move, and plain anchors. */
const BROWSER: Navigation = {
  useRouter: () => browserRouter,
  Link: ({ href, className, children }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
};

const NavigationContext = createContext<Navigation>(BROWSER);

/** Gives the page below it the host's navigation; without one, the browser's. */
export function NavigationProvider({
  navigation,
  children,
}: {
  navigation: Navigation;
  children: ReactNode;
}) {
  return <NavigationContext value={navigation}>{children}</NavigationContext>;
}

/**
 * The host's router, but for a path of the page already shown (`isPageShown`), as from one clip to
 * another: that moves by `pushLocation`, as a host's router may tell nobody that the fragment
 * changed (Next.js's fires no event), and the page would go on showing what it did.
 */
export function useRouter(): Router {
  const host = use(NavigationContext).useRouter();
  return {
    push: (path) => (isPageShown(path) ? pushLocation(path) : host.push(path)),
    prefetch: (path) => host.prefetch(path),
  };
}

/** A link to one of the page's paths, as the host renders one. */
export function Link(props: LinkProps) {
  const { Link: HostLink } = use(NavigationContext);
  return <HostLink {...props} />;
}
