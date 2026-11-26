# Component Library and Styling — Agent Instructions

Scoped to `packages/ui`. The root `AGENTS.md` applies too. The styling rules here (tokens, raw
colors, recipes, Ark UI) hold for every package that draws a screen: `@copypaste/react`,
`@copypaste/next`, `@copypaste/host` and `apps/host-next`.

- `@copypaste/ui` is a generic component library, meant to serve every lynstack app: no business
  logic and no words, every label a prop (ESLint `react/jsx-no-literals` here too). The app wraps
  a control with words in `@copypaste/react`'s `shared/ui`, giving it the catalogs'.
- Styling uses Tailwind with the tokens in this package's `styles.css`, named and written (OKLCH)
  in shadcn/ui's structure (`bg-card`, `text-muted-foreground`, …). A new color is a new token,
  named for what it is for (`identity-1`), with a value for both light and dark. A raw color
  appears only where its purpose fixes it (the QR code's quiet zone, `THEME_COLORS`, a scrim, the
  flags, the app icon, the lock page): each package's `raw-colors.test.ts` lists those in its
  files and fails on any other; this package's allows only its tokens.
- Classes that depend on props or state come from recipes (`cva`, `sva`, `cx` from
  `@lynstack/class-recipe`), never from a lookup object or a ternary. Classes are joined without
  tailwind-merge, so every recipe is conflict-free: each CSS property of an element is set in one
  place, and a caller's `className` only adds properties the recipe leaves alone (layout,
  margins, width). To change one it sets, add an option. Follow the package's skill (the root's
  References). Each recipe is listed in its slice's (or this library's) `recipes.test.ts`, which
  compiles every selection with Tailwind and fails when two classes set one property.
- Popovers, dialogs and sheets come from Ark UI (`@ark-ui/react`), imported per component
  (`@ark-ui/react/dialog`). Use only what Ark v6 keeps or what its codemods migrate, so the
  upgrade stays mechanical. `asChild` is fine. Avoid what needs migrating by hand: Ark's data
  attributes in JavaScript or in selectors that don't pair scope and part, `portalled` (use
  `Portal`), a `z-index` left to zag (set our own on positioners and backdrops), and parts the Ark
  docs mark Preview (Drawer).
