# Clip Page — Agent Instructions

Scoped to `packages/react/src/pages/clip/`. The root `AGENTS.md` applies too. Read
[The clip page](../../../../../docs/architecture/clip-page.md) first: its terms, its model and its test
doubles.

- This page broke most where the pages of one tab share state and where a write's response is lost:
  use `ClipInTab` and its outbox for both. Extend them; never go around them.
- Use the page's terms in new comments. When you edit a comment that uses an older phrasing ("goes
  again", "in plain", "words" for text), rewrite it in these terms as part of the change.
  Identifiers keep their names (`rescuedWords`, `turnOnAnswerLost`) unless renamed on purpose.
- When you change a rule the fake server restates, change the fake in the same commit. The general
  rules for tests are in the
  [copypaste-testing](../../../../../.claude/skills/copypaste-testing/SKILL.md) skill.
