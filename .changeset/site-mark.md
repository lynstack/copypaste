---
"@lynstack/copypaste": minor
---

A site can show its own mark and install icons. `createRootLayout` takes `logo` (an `<svg>` or
`<img>`), which the header and footer show before the site's name in place of CopyPaste's. An
installed app shows the host's `icon-192.png`, `icon-512.png` and `icon-maskable-512.png` when
`public/` holds them (below the base path, if any); without them, the app's own, as before.

Nothing to change in a host that keeps CopyPaste's mark.
