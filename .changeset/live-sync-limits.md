---
"@lynstack/copypaste": minor
"@lynstack/copypaste-cli": minor
"@lynstack/create-copypaste": minor
---

The realtime server can hold each client address to a number of connections and to what it sends
in a day, and itself to what it sends in all, so a script can't run up its host's bandwidth bill.
Past a limit, a page says live sync is paused and when it starts again, still saves, and offers
Check for changes; `copypaste watch` says so and checks every few seconds.

A server without these settings holds no one to them, as before. To set them, update the realtime
server's image and give it `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`,
`REALTIME_ADDRESS_DAILY_MB` and `REALTIME_DAILY_MB` (docs/configuration.md, "What live sync may send
in a day"). Update the app first: an older page shows live sync off, without the reason.
