---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

A site can name itself: `SITE_NAME` (read at build, at most 40 characters) replaces CopyPaste in the
header and footer, every tab's title, link previews and the installed app. Unset, the site is still
called CopyPaste.

To use it in a host that exists, add `name: env("SITE_NAME")` to `site` in `copypaste.config.ts`,
and, if you build with Docker, `ARG SITE_NAME` before `ARG SITE_URL` in the Dockerfile
and `SITE_NAME: ${SITE_NAME:-}` in `compose.yml`'s build arguments.
