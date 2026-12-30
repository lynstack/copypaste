---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

The app is drawn with [Gốm](https://github.com/lynstack/gom), our design system
(`@lynstack/gom-react`, installed with the package): its buttons, fields, menus, panels, sheets and
notices, its corners, its icons and its colors in the violet theme. The layout stays as it was.

- The tooltips of the text's toolbar draw each format's shortcut key by key.
- A notice raised while the clip's settings are open on a phone stands over them, and a button
  closes every notice when there are several.
- The QR code of a clip's link has the full quiet zone that scanners are made for.

A host no longer installs `@ark-ui/react` for the app: remove it from its `package.json` unless it
uses it itself.

A new site loads the typeface Be Vietnam Pro in place of Inter and Geist Mono. A host that exists
keeps the typeface it loads: to take the new one, load `Be_Vietnam_Pro` in `ui/fonts.ts`, at the
weights 400, 500 and 600, and name it in `--ui-font-sans` in `ui/globals.css`. Code is now shown in
the system's monospaced font, so `--ui-font-mono` does nothing: remove it, and the font it names.
