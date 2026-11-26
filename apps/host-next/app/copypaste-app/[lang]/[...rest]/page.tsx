export { UnknownPage as default } from "@lynstack/copypaste/next/routes";

// It only ever calls notFound(), so it has no UI for Next's dev-only instant-navigation check
// to validate.
export const instant = false;
