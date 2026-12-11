---
"@lynstack/copypaste": minor
---

The server logs when a limit on an address or on the whole site refuses requests (`limit_refused`),
and when a request that an address's amount holds has no address in the header
`CLIENT_ADDRESS_HEADER` names (`client_address_unknown`), each at most once a minute. The realtime
server's `realtime_stats` line counts the connections that held none (`realtime.connections_without_address`).
