---
"@lynstack/copypaste": minor
---

A clip kept while in use is renewed by a write as by a load: at most once a day, once less than
its window less a day is left. Such a clip now expires its set number of days after it was last
used, give or take a day, and a busy one writes the database less.

Update your host: run `pnpm db:migrate` before you deploy.
