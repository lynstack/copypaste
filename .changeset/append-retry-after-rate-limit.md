---
"@lynstack/copypaste-cli": patch
---

`append` no longer exits 7 with `mayHaveLanded` when its only retries were after the site got too
many requests (429) or was busy with another change of the clip (503 `busy`), and the clip then
changed: nothing of it committed, so it reads the clip again and adds its text.
