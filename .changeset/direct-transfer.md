---
"@lynstack/copypaste": minor
---

Send a file of any size straight to another device on a clip: Send directly, beside Attach,
asks which device on the clip to send it to, and a file too large to attach offers it at once
(or, where it can't go directly, says why).
The device asked takes it or not, both people compare a six-digit code, and the file goes over a
direct connection between the two browsers, saved to the receiver's Downloads as it arrives. Each
device keeps a history of what it sent and took on the clip, until the clip goes. Nothing is stored, and neither device learns the other's IP address before both
confirmed the code. It needs live sync, and isn't offered on a clip that burns after reading.

Two devices on different networks connect only through a STUN server: set
`NEXT_PUBLIC_STUN_URLS` (e.g. `stun:stun.cloudflare.com:3478`) and build again. Unset, a file goes
directly only between devices on one network, which the page says.
