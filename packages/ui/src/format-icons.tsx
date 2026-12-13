import { Icon } from "./icon.tsx";

// Text formats' icons, as an editor's toolbar shows them.

export const BoldIcon = () => (
  <Icon>
    <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
  </Icon>
);

export const ItalicIcon = () => (
  <Icon>
    <path d="M19 4h-9M14 20H5M15 4 9 20" />
  </Icon>
);

export const StrikethroughIcon = () => (
  <Icon>
    <path d="M4 12h16" />
    <path d="M16 6.5A4 4 0 0 0 12.5 5h-1A3.5 3.5 0 0 0 8 8.5c0 1.4.8 2.5 2.5 3.1" />
    <path d="M8 17.5a4 4 0 0 0 3.5 1.5h1a3.5 3.5 0 0 0 3.5-3.5c0-.6-.1-1.1-.4-1.6" />
  </Icon>
);

/** Code within a line: two angle brackets. */
export const CodeIcon = () => (
  <Icon>
    <path d="m9 8-4 4 4 4M15 8l4 4-4 4" />
  </Icon>
);

export const HeadingIcon = () => (
  <Icon>
    <path d="M6 5v14M18 5v14M6 12h12" />
  </Icon>
);

const QUOTE_MARKS = "M10 7H6a1 1 0 0 0-1 1v4h5zM19 7h-4a1 1 0 0 0-1 1v4h5z";
export const QuoteIcon = () => (
  <Icon tint={<path d={QUOTE_MARKS} />}>
    <path d={QUOTE_MARKS} />
    <path d="M10 12c0 3-1.5 5-4 6M19 12c0 3-1.5 5-4 6" />
  </Icon>
);

export const ListIcon = () => (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Icon>
);

export const ListOrderedIcon = () => (
  <Icon>
    <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.5 14.5a1.5 1.5 0 1 1 2.5 1.2L3.5 19h3" />
  </Icon>
);

const TASK_BOXES = (
  <>
    <rect x="3" y="4" width="6" height="6" rx="1.5" />
    <rect x="3" y="14" width="6" height="6" rx="1.5" />
  </>
);
/** A list of things to do: ticked and unticked boxes. */
export const ListTodoIcon = () => (
  <Icon tint={TASK_BOXES}>
    {TASK_BOXES}
    <path d="m4.5 7 1.2 1.2L8 5.8M13 7h8M13 17h8" />
  </Icon>
);

const CODE_BOX = <rect x="3" y="4" width="18" height="16" rx="2.5" />;
/** A block of code: angle brackets in a box. */
export const CodeBlockIcon = () => (
  <Icon tint={CODE_BOX}>
    {CODE_BOX}
    <path d="m10 10-2 2 2 2M14 10l2 2-2 2" />
  </Icon>
);
