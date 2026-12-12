---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

A site can have its own color: `BRAND_COLOR_LIGHT` and `BRAND_COLOR_DARK` (read at build, in hex
or OKLCH) replace the primary color of each theme, its buttons, links and focus ring, with white
or near-black text on it, whichever reads best, on every page the password page included. Text in the color must read 4.5:1 on its theme's
background, card and secondary surfaces and on its own light tints over them, and an OKLCH color
must be one sRGB holds, or the build fails saying where, by how much and which way to move. Unset,
the app's own colors.

To use them in a host that exists, add
`brand: { light: env("BRAND_COLOR_LIGHT"), dark: env("BRAND_COLOR_DARK") }` to `site` in
`copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument
for each in `compose.yml`.
