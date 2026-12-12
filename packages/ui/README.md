# @copypaste/ui

Generic React components built on Tailwind CSS and Ark UI, with design tokens in shadcn/ui's
structure: buttons, badges, inputs, popovers, notices, icons and more. They hold no business logic
and no words (every label is a prop), so any app, in any language, can use them.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```tsx
import "@copypaste/ui/styles.css"; // Tailwind, the tokens (light and dark) and base styles
import { CopyButton } from "@copypaste/ui/copy-button";

<CopyButton
  label="Copy link"
  copiedLabel="Copied"
  failedLabel="Couldn't copy"
  value={url}
  icon={null}
/>;
```

Your Tailwind builds the stylesheet, so import it from your own CSS:
`@import "@copypaste/ui/styles.css";`.

## Exports

Each component has its own path, `@copypaste/ui/<name>`:

| Group    | Names                                                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Controls | `button`, `copy-button`, `share-button`, `confirm-delete-button`, `input`, `password-input`, `switch`, `segmented-control`, `choice-card`                      |
| Display  | `avatar`, `badge`, `banner`, `card`, `icons`, `notices`, `skeleton`, `status-screen`, `summary-rows`, `reveal`                                                 |
| Overlays | `popover`, `radio-menu`, `sheet`, `floating-panel` (a panel's classes), `layers` (z-index layers)                                                              |
| Behavior | `error-boundary`, `use-file-drop`, `focus-fallback`, `live-announcer` (words read to screen readers, past a modal)                                             |
| Styles   | `styles.css`: the tokens and base styles                                                                                                                       |
| Colors   | `color` (a color's contrast with another, and whether it is one the tokens can be), `brand` (the style that puts a site's brand color in place of the primary) |
| Tests    | `testing`: checks for recipe conflicts and unlisted recipes, the tokens and the surfaces text is drawn on, and raw colors                                      |

## Notes

- Peer dependencies: `react` and `react-dom` 19.2+, `@ark-ui/react` 5.40+ and `tailwindcss` 4.3+.
- Colors are tokens in shadcn/ui's structure (`bg-card`, `text-muted-foreground`, …), plus tokens
  of our own named for their use (`identity-1` to `identity-5`), each with a light and a dark value.
- Classes that depend on props come from `@lynstack/class-recipe` recipes.
- The rules a change follows (tokens, raw colors, recipes, Ark UI):
  [Interface](../../docs/interface.md#components).

## See also

- [Development](../../docs/development.md)
- [CONTRIBUTING.md](../../CONTRIBUTING.md)
