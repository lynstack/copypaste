---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

A site can link its privacy policy and terms of use from every page's footer: `PRIVACY_POLICY_URL`
and `TERMS_URL` (read at build), each an `https://` address or a path on the site such as
`/privacy`. They sit before Report abuse, and on a phone on a line of their own below. Unset, no
link, and the footer is as before.

To use them in a host that exists, add
`legal: { privacy: env("PRIVACY_POLICY_URL"), terms: env("TERMS_URL") }` to `site` in
`copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument
for each in `compose.yml`.
