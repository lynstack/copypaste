import { notFound } from "next/navigation";

/** Any path but the home and clip pages: every page path is rewritten under a language. */
export function UnknownPage(): never {
  notFound();
}
