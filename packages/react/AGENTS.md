# Screens — Agent Instructions

Scoped to `packages/react`. The root `AGENTS.md` applies too, and so do packages/ui/AGENTS.md's
styling rules (tokens, raw colors, recipes, Ark UI). The clip page has rules of its own:
src/pages/clip/AGENTS.md.

## Words

- The interface speaks English and Vietnamese: short, plain words a non-technical user
  understands. Say what happened and what to do next ("Couldn't save. Retrying when you're back
  online."), never an error code alone.
- Every word a person sees comes from the catalogs in `src/shared/i18n/messages`: add it to the
  page's file under `en/` and `vi/` (`site.ts` for words every page shows) in the same change,
  never as a literal in a component (ESLint `react/jsx-no-literals`, and `no-restricted-syntax`
  for words in shown attributes and picked by a condition; only punctuation is allowed). Code
  that shows words later (a notice, a refusal) holds a `Message`, not a string. The API's
  `error` stays English, for developers; a refusal a person can meet also gets a `code` the page
  words.

## UI and UX checklist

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
