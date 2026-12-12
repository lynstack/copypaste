---
"@lynstack/copypaste": patch
---

The cleanup reads the file store's answer to a batch delete in time linear in its length: an
answer with many unclosed `<Error>`, `<Key>` or `<Code>` tags could take seconds to read.
