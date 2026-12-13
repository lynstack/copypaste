---
"@lynstack/copypaste": minor
---

**Breaking** The API refuses with 400 a delete, a reveal, a change of a clip's expiry or lifetime,
a rekey, a key slot added and a file registered when the request carries no `Idempotency-Key`
header, as it already refused a link given or an entry sent without one: a copy sent again could
otherwise commit twice. A save (`PUT /api/clip`) takes the header as before, optional. The page
and the CLI send it on each of these writes, so only a client of your own that calls the API
directly needs to send it.
