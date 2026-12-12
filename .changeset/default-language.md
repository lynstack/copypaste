---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

A site can speak Vietnamese first: `DEFAULT_LANGUAGE=vi` (read at build) is what a reader gets who
hasn't picked a language and whose browser's the site doesn't speak, and puts the Vietnamese home
page at `/`, the English one at `/?lang=en`. Unset, English as before.

To use it in a host that exists:

- `copypaste.config.ts`: add `language: env("DEFAULT_LANGUAGE")` to `site`.
- `next.config.ts`: pass it to the rewrites, `localeRewrites(mountedAt, config.defaultLocale())`.
- `app/global-error.tsx`: pass `defaultLocale={config.defaultLocale()}` to `GlobalErrorPage`.
- With Docker: `ARG DEFAULT_LANGUAGE` in the Dockerfile and `DEFAULT_LANGUAGE: ${DEFAULT_LANGUAGE:-}`
  in `compose.yml`'s build arguments.
