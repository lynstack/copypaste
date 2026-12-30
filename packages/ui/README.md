# @copypaste/ui

The app's React components: those of [Gốm](https://github.com/lynstack/gom), our design system, by
the app's own names for their looks and sizes, and the generic ones it has no reason to hold. They
hold no business logic and no words: every label is a prop.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```tsx
import "@copypaste/ui/styles.css"; // Tailwind, Gốm's tokens (light and dark) and base styles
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

| Group    | Names                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Controls | `button`, `copy-button`, `share-button`, `confirm-delete-button`, `password-input`, `switch`, `segmented-control`, `toolbar`                                                   |
| Display  | `avatar`, `badge`, `banner`, `card`, `icons`, `format-icons`, `notices`, `skeleton`, `status-screen`, `summary-rows`, `reveal`                                                 |
| Overlays | `popover`, `radio-menu`, `action-menu`, `sheet`                                                                                                                                |
| Behavior | `error-boundary`, `use-file-drop`, `focus-fallback`, `live-announcer` (words read to screen readers, past a modal)                                                             |
| Styles   | `styles.css`: Gốm's tokens and base styles                                                                                                                                     |
| Colors   | `color` (a color's contrast with another, and whether it is one the tokens can be), `brand` (the style that puts a site's brand color in place of the primary)                 |
| Tests    | `testing`: checks for recipe conflicts and unlisted recipes, the tokens and the surfaces text is drawn on, and raw colors; `testing/announcer`: the announcer of a test's page |

## Notes

- Peer dependencies: `react` and `react-dom` 19.2+ and `tailwindcss` 4.3+.
- A host loads the typeface, Be Vietnam Pro at 400, 500 and 600, and names it in `--ui-font-sans`.
- Colors are Gốm's tokens, in its violet theme (`bg-card`, `text-muted-foreground`, …).
- Classes that depend on props come from `@lynstack/class-recipe` recipes.
- The rules a change follows (tokens, raw colors, recipes, Gốm):
  [Interface](../../docs/interface.md#components).

## See also

- [Development](../../docs/development.md)
- [CONTRIBUTING.md](../../CONTRIBUTING.md)
