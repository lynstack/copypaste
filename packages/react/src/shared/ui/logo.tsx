/**
 * The CopyPaste mark: a clipboard holding a link's slash and a text cursor, in the primary color.
 * The host's favicon (`apps/host-next/app/icon.svg`) draws the same shape (a test keeps the SVGs
 * equal); the PNG and ICO icons were rendered from it by hand, and are rendered again when the mark
 * or the primary color changes.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect x="3" y="5" width="26" height="26" rx="6.5" className="fill-primary" />
      <rect
        x="10.5"
        y="2"
        width="11"
        height="6.5"
        rx="2.5"
        strokeWidth={2}
        className="fill-primary-foreground stroke-primary"
      />
      <g fill="none" strokeLinecap="round" className="stroke-primary-foreground">
        <path d="M9.8 25.5L14.6 14" strokeWidth={3.2} />
        <path d="M20.2 14.5V25" strokeWidth={2.8} />
      </g>
    </svg>
  );
}
