---
"@lynstack/copypaste": minor
"@lynstack/copypaste-cli": minor
---

`CLIP_MAX_TEXT_KB` now also caps the editing history a clip keeps beside its text, at four times
the limit, from 256 KB to 2 MB. On a site that lowered it, one clip could still take 2 MB of
history, stored and sent with each load. The default site keeps 2 MB, as before.

A site that set it below 512: once you deploy, a page open since before, or an older `copypaste`,
can't save a clip whose history is past the new cap, and that page doesn't say so. Copy what it
holds, then reload it, and update `copypaste`.
