import type { ReactNode, SVGProps } from "react";

/**
 * Duotone icons: a 1.75 stroke for the lines, and `tint`, the shape's body, filled in the same
 * color at low opacity. Sized by font size (1em) so they line up with adjacent text.
 */
function Icon({ children, tint, ...props }: SVGProps<SVGSVGElement> & { tint?: ReactNode }) {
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

const ROUND = <circle cx="12" cy="12" r="9" />;

export const CopyIcon = () => (
  <Icon tint={<rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2.5" />}>
    <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2.5" />
    <path d="M5 15.5h-.5A1.5 1.5 0 0 1 3 14V4.5A1.5 1.5 0 0 1 4.5 3H14a1.5 1.5 0 0 1 1.5 1.5V5" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

const QR_BOXES = (
  <>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
  </>
);
export const QrCodeIcon = () => (
  <Icon tint={QR_BOXES}>
    {QR_BOXES}
    <path d="M14 14h3v3h-3zM20.5 14v7M14 20.5h3" />
  </Icon>
);

export const LinkIcon = () => (
  <Icon>
    <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
    <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
  </Icon>
);

const LOCK_BODY = <rect x="4" y="10.5" width="16" height="10.5" rx="3" />;
export const LockIcon = () => (
  <Icon tint={LOCK_BODY}>
    {LOCK_BODY}
    <path d="M8 10.5v-3a4 4 0 0 1 8 0v3M12 15v2" />
  </Icon>
);

const FLAME = "M12 2.5c1 4 6 6 6 11.5a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-6 1-8.5Z";
export const FlameIcon = () => (
  <Icon tint={<path d={FLAME} />}>
    <path d={FLAME} />
  </Icon>
);

export const ClockIcon = () => (
  <Icon tint={ROUND}>
    {ROUND}
    <path d="M12 7.5V12l3 2" />
  </Icon>
);

/** Two arrows going round: a clip kept while in use, renewed by each use. */
export const RenewIcon = () => (
  <Icon>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M8 16H3v5" />
  </Icon>
);

export const TrashIcon = () => (
  <Icon tint={<path d="M5.5 6h13l-1 13.5A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5Z" />}>
    <path d="M3.5 6h17M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M5.5 6l1 13.5A1.5 1.5 0 0 0 8 21h8a1.5 1.5 0 0 0 1.5-1.5l1-13.5" />
  </Icon>
);

export const PaperclipIcon = () => (
  <Icon>
    <path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" />
  </Icon>
);

const KNOBS = (
  <>
    <circle cx="14" cy="7" r="3" />
    <circle cx="10" cy="17" r="3" />
  </>
);
export const SlidersIcon = () => (
  <Icon tint={KNOBS}>
    <path d="M4 7h7M17 7h3M4 17h3M13 17h7" />
    {KNOBS}
  </Icon>
);

export const UnlinkIcon = () => (
  <Icon>
    <path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 4 8M8 12h3M3 3l18 18" />
  </Icon>
);

const SUN = <circle cx="12" cy="12" r="4" />;
export const SunIcon = () => (
  <Icon tint={SUN}>
    {SUN}
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Icon>
);

const MOON =
  "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401";
export const MoonIcon = () => (
  <Icon tint={<path d={MOON} />}>
    <path d={MOON} />
  </Icon>
);

const SCREEN = <rect x="2.5" y="3.5" width="19" height="13" rx="2.5" />;
export const MonitorIcon = () => (
  <Icon tint={SCREEN}>
    {SCREEN}
    <path d="M8 20.5h8M12 16.5v4" />
  </Icon>
);

export const ChevronDownIcon = () => (
  <Icon>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);

export const ChevronRightIcon = () => (
  <Icon>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);

export const DownloadIcon = () => (
  <Icon>
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
    <path d="M5 20h14" />
  </Icon>
);

export const FileIcon = () => (
  <Icon tint={<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8h-5z" />}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </Icon>
);

export const XIcon = () => (
  <Icon>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);

export const HelpIcon = () => (
  <Icon tint={ROUND}>
    {ROUND}
    <path d="M9.6 9.2a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.6M12 17h.01" />
  </Icon>
);

export const AlertIcon = () => (
  <Icon tint={ROUND}>
    {ROUND}
    <path d="M12 8v4M12 16h.01" />
  </Icon>
);

export const Spinner = () => (
  <svg
    viewBox="0 0 24 24"
    width="1em"
    height="1em"
    aria-hidden="true"
    className="shrink-0 animate-spin"
  >
    <circle
      cx="12"
      cy="12"
      r="9"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      opacity="0.25"
    />
    <path
      d="M21 12a9 9 0 0 0-9-9"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

export const ShareIcon = () => (
  <Icon tint={<path d="M5 13h14v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />}>
    <path d="M12 3v11M7.5 7.5 12 3l4.5 4.5" />
    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </Icon>
);

/** Two arrows, one each way: something sent straight between two devices. */
export const TransferIcon = () => (
  <Icon>
    <path d="M4 8h15M15 4l4 4-4 4" />
    <path d="M20 16H5M9 12l-4 4 4 4" />
  </Icon>
);

const TRAY = "M4 14h4.5a3.5 3.5 0 0 0 7 0H20v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z";
export const InboxIcon = () => (
  <Icon tint={<path d={TRAY} />}>
    <path d="M12 3v8M8.5 7.5 12 11l3.5-3.5" />
    <path d={TRAY} />
  </Icon>
);

const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z";
export const EyeIcon = () => (
  <Icon tint={<path d={EYE} />}>
    <path d={EYE} />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);

export const EyeOffIcon = () => (
  <Icon>
    <path d="M3 3l18 18" />
    <path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </Icon>
);

export const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon tint={<circle cx="11" cy="11" r="7" />}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icon>
);

export const InfoIcon = () => (
  <Icon tint={ROUND}>
    {ROUND}
    <path d="M12 11v5M12 7.8h.01" />
  </Icon>
);

/** Fetch again: one arrow around, unlike `RenewIcon`'s two. */
export const RefreshIcon = () => (
  <Icon>
    <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
    <path d="M20 3.5v5h-5" />
  </Icon>
);

/** Report something: a flag on its pole. */
export const FlagIcon = () => (
  <Icon tint={<path d="M5 4h13l-2.5 4.5L18 13H5z" />}>
    <path d="M5 21V4h13l-2.5 4.5L18 13H5" />
  </Icon>
);

export const MailIcon = () => (
  <Icon tint={<rect x="3" y="5" width="18" height="14" rx="2.5" />}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m3.5 7 8.5 6 8.5-6" />
  </Icon>
);
