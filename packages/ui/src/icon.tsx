import type { ReactNode, SVGProps } from "react";

/**
 * Duotone icons: a 1.75 stroke for the lines, and `tint`, the shape's body, filled in the same
 * color at low opacity. Sized by font size (1em) so they line up with adjacent text.
 */
export function Icon({ children, tint, ...props }: SVGProps<SVGSVGElement> & { tint?: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
      {...props}
    >
      {tint && (
        <g fill="currentColor" fillOpacity={0.22} stroke="none">
          {tint}
        </g>
      )}
      {children}
    </svg>
  );
}
