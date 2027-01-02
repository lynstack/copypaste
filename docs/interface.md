# Interface

This page is for anyone who changes what a person sees: the words, the checklist every screen
meets, and how it is styled. The styling rules hold for every package that draws a screen:
`@copypaste/react`, `@copypaste/next`, `@copypaste/host`, `@copypaste/ui` and `apps/host-next`.

## Words

- The interface speaks English and Vietnamese: short, plain words a non-technical user
  understands. Say what happened and what to do next ("Couldn't save. Retrying when you're back
  online."), never an error code alone.
- Every word a person sees comes from the catalogs in `packages/react/src/shared/i18n/messages`:
  add it to the page's file under `en/` and `vi/` (`site.ts` for words every page shows) in the
  same change, never as a literal in a component (ESLint `react/jsx-no-literals`, and
  `no-restricted-syntax` for words in shown attributes and picked by a condition; only punctuation
  is allowed).
- Code that shows words later (a notice, a refusal) holds a `Message`, not a string.
- The API's `error` stays English, for developers; a refusal a person can meet also gets a `code`
  the page words.

## Checklist

Every screen is checked against this list when it is built or changed, in a real browser, light
and dark, at phone and desktop width:

- **Mobile first.** Works at 360 px wide with no horizontal scroll, and at desktop width. Touch
  targets are at least 44 px. Pasting, dropping and picking files all work on a phone.
- **Every state is designed**: loading (skeleton matching the final layout, no layout jump),
  empty, saving, saved, offline, error, expired, deleted, burn-after-read sealed, encrypted and
  locked, and an upload in progress, failed or canceled.
- **Accessible, WCAG 2.2 AA.** Text contrast at least 4.5:1, control borders 3:1, in both
  themes. Everything works with the keyboard, focus is always visible and lands somewhere sensible
  after a screen changes. Status changes reach screen readers without interrupting typing:
  where a modal (the clip's sheet) can be open over them, through the announcer
  (`useAnnouncement`, `@copypaste/ui/live-announcer`), as a modal hides the page's own live
  regions. Color is never the only signal. Motion respects `prefers-reduced-motion`.
- **Fast to use.** The first action needs no setup; a clip opens with no extra round trip where
  a prefetch can avoid it. Changes apply optimistically and roll back with a message if the
  server refuses.
- **Honest.** The interface never claims a save, a deletion or encryption that did not happen.
  Destructive or irreversible actions (delete, reveal a burn-after-read clip, turn encryption
  off) say so before they run.

## Components

The controls are those of [Gốm](https://github.com/lynstack/gom) (`@lynstack/gom-react`), our design
system: its components, tokens, typeface (Be Vietnam Pro) and corners. `@copypaste/ui` hands them on
by the app's own names, and adds what a design system has no reason to hold: a button that copies. It holds no business logic and no words, every label a prop (ESLint
`react/jsx-no-literals` there too). The app wraps a control with words in `@copypaste/react`'s
`shared/ui`, giving it the catalogs'.

- A control Gốm has is Gốm's: never drawn again here, nor its look changed by a `className`. What
  it lacks and any app would need is asked for there.
- An icon is one of Gốm's, imported by its own path (`@lynstack/gom-react/icons/copy`), and is 16 px:
  14 px (`size-3.5`) in an `xs` button, a badge or a line of small text. A `Banner` and a
  `StatusScreen` size theirs, and a `CopyButton` takes the icon itself, not drawn.
- Gốm tests its own components. The tests here cover what this library adds or maps, and what the
  app does with a control.
- A button whose work is in flight, and those beside it, take `Button`'s `busy`, never `disabled`:
  Chrome and Firefox drop the focus of a focused button once it is disabled. `disabled` is for a
  button with nothing to do yet (an empty field).
- A field the server renders can be typed in before the page's scripts run, and React then erases
  it. It keeps what was typed through `useTypedBeforeHydration` (`shared/lib`), with
  `autoComplete="off"`, and its form takes `method="dialog"`, whose submit does nothing until then.

## Colors

Styling uses Tailwind with Gốm's tokens, in its teal theme, named in shadcn/ui's structure
(`bg-card`, `text-muted-foreground`, …), each with a value for both light and dark.

A site may replace the primary color in each theme (`BRAND_COLOR_LIGHT` and `BRAND_COLOR_DARK`,
[Configuration](configuration.md#site)), which its build checks against the surfaces primary
text is drawn on, and the primary's own tints under it. Text in a token drawn on a new surface goes
into `TEXT_ON` (`@copypaste/ui/testing`), and a new opacity of the primary under text into
`PRIMARY_TINTS` or `PRIMARY_HOVER`, and a surface a tint is laid on into `TINTED_SURFACES`: the token test and that check read the same lists.

A raw color appears only where its purpose fixes it (`THEME_COLORS`, a
scrim, the flags, the app icon, the lock page): each package's `raw-colors.test.ts` lists those in
its files and fails on any other; the component library has none.

## Classes

Classes that depend on props or state come from recipes (`cva`, `sva`, `cx` from
`@lynstack/class-recipe`), never from a lookup object or a ternary.

Classes are joined without tailwind-merge, so every recipe is conflict-free: each CSS property of
an element is set in one place, and a caller's `className` only adds properties the recipe leaves
alone (layout, margins, width). To change one it sets, add an option. A new recipe goes into the
`recipes.test.ts` of its slice (or of the component library), created beside it when the slice
has none: the test compiles every selection with Tailwind and fails when two classes set one
property. Nothing adds a recipe to that list for you, and one left out is never checked.
