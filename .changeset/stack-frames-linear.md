---
"@lynstack/copypaste": patch
---

The server reads an error's stack for its log in time linear in its length: a stack built with
many `@` or `: ` could take seconds to log.
