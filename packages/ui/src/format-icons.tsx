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

const TURN_BACK = "M4 9h10.5a5.5 5.5 0 0 1 0 11H11";
/** The last change taken back: an arrow turning back. */
export const UndoIcon = () => (
  <Icon>
    <path d={`M9 14 4 9l5-5${TURN_BACK}`} />
  </Icon>
);

/** The change taken back made again: `UndoIcon`, mirrored. */
export const RedoIcon = () => (
  <Icon>
    <g transform="matrix(-1 0 0 1 24 0)">
      <path d={`M9 14 4 9l5-5${TURN_BACK}`} />
    </g>
  </Icon>
);

const INDENTED_LINES = "M21 5H11M21 12H11M21 19H11";
/** Lines moved in a level: an arrowhead pointing at them. */
export const IndentIcon = () => (
  <Icon>
    <path d={`${INDENTED_LINES}m-8-11 4 4-4 4`} />
  </Icon>
);

/** Lines moved out a level: an arrowhead pointing away from them. */
export const OutdentIcon = () => (
  <Icon>
    <path d={`${INDENTED_LINES}M7 8l-4 4 4 4`} />
  </Icon>
);

/** A table: a grid of two rows under a header. */
export const TableIcon = () => (
  <Icon>
    <rect x="4" y="5" width="16" height="14" rx="2" />
    <path d="M4 10h16M4 14.5h16M12 10v9" />
  </Icon>
);

/** Markdown's mark, an M beside an arrow down: the text as typed, with its syntax. */
export const MarkdownIcon = () => (
  <Icon>
    <path d="M3 16V8l3.5 4L10 8v8M17 8v8M14 13l3 3 3-3" />
  </Icon>
);

/** A keyboard with an arrow down under it: puts a touch screen's keyboard away. */
export const KeyboardHideIcon = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="11" rx="2" />
    <path d="M7 8h.01M11 8h.01M15 8h.01M8 11.5h8M9.5 18.5 12 21l2.5-2.5" />
  </Icon>
);
