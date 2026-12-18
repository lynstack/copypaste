# Direct transfer

This page is for a developer changing how a file goes straight from one device to another, and for
anyone who wants to know what such a transfer reveals and to whom. It says how the two ends make
sure each reached the other and no one in between, how the file moves, and what ends a transfer.

A direct transfer moves a file between two devices open on the same clip, over a WebRTC data
channel, while both stay open. Nothing is stored: not on the server, not in the object store, and
not in the receiving browser's memory, which saves the file to its Downloads folder as it arrives.
It is a mechanism apart from [attached files](../file-storage.md), meant for files larger than a
clip holds, and it has no size limit of its own.

## Where it is offered

The files card under the text has a column of its own for it, beside the attached files
(`DirectFiles`): its heading's Send directly lets the person pick files, then the device to send
them to, among those on the clip (the only one, chosen already); alone on the clip, the card shows
how to open it on another device, which then shows there. A device's row in the Devices list
offers to send it a file too. A file attached, dropped or pasted past the site's largest
attachment opens the same card instead of failing, and the files that fit are attached as usual.
It is offered only on a clip that exists, where live sync runs now, that this tab may write to,
and that doesn't burn after reading (a transfer would go around its one read). The column shows
wherever the site runs live sync, for a tab that may write, on a clip that doesn't burn
(`DirectTransfers.shown`); while sending isn't offered there, its button waits and its note says
why: the clip isn't saved yet, live sync is down, or the browser has no WebRTC
(`DirectTransfers.blocked`). A read-only or write-only link's holder sees no devices, so is never
offered one; a browser without WebRTC says so under the Devices list too. Where it isn't
offered, a file too large to attach fails as before, and the page says why it can't go directly
either (`whyNotDirect`).

A device shows 3 invites unanswered at most (`MAX_WAITING_INVITES`); one past it is dropped
unheard, so a device that sends invites again and again can't flood another.

The receiver's browser must save a file as it arrives, through the download worker
(`saveAsItArrives`). One that can't (a private window of Firefox, say) declines with
`unsupported`, and both devices say why: there is no fallback that holds the file in memory.

## The handshake

The devices find each other through the clip's channel ([Live sync](live-sync.md)), which every
device on the clip hears, and which the realtime server relays. So neither the channel nor the
server is trusted with the transfer: the two people compare a code instead. The signals are the
`direct-*` events of `@copypaste/protocol/api` (`DirectSignal`).

1. The sender invites one device by its presence key (`direct-invite`). On an encrypted clip, what
   the invite says of the file (its name, size and type) is sealed under the clip's key, bound to
   the transfer's id (`describeFile`).
2. When its person accepts, the receiver makes a key share (ECDH P-256) and a DTLS certificate for
   this transfer alone, and sends a commitment to both under a random nonce (`commitTo`), before
   it has seen anything of the sender's (`direct-accept`).
3. The sender answers with its own key share and its session description, which names its
   certificate's fingerprints (`direct-offer`).
4. The receiver answers with its key share, its description and the nonce (`direct-answer`). The
   sender checks they are what the receiver committed to (`isCommitmentTo`); the receiver checked
   that its description names exactly the committed fingerprints.
5. Each end shows a six-digit code made from everything both sent (`codeOf`). A relay that swapped
   one side's values had to fix what it showed the sender before it learned the receiver's, so the
   two codes match only by chance, 1 time in 10^6 for each attempt. The sender's person picks the
   receiver's code among three; the receiver's person says whether its code is the one the sender
   has.
6. Once a person confirms the code, what that end sends about the transfer goes in boxes sealed
   under a key made from the two key shares, one each way (`boxKeys`, `sealBox`), which no third
   device can open, nor a relay that swapped a share. Each box has a number its reader takes only
   past the last it took, so one sent again or replayed is dropped, and one the channel lost is
   skipped (`boxReader`).

`@copypaste/crypto/direct-handshake` holds the commitment, the code and the box, with known
answers in its tests: the two ends of a transfer may run different versions of the page.

Messages are addressed by an id each tab draws once and keeps across its pages, as a
language switch mounts a new page under a new presence key. Each end tells the other its new
presence key in a sealed `here` box, so the sender knows whether the receiver is still on the
clip ([The clip page](clip-page.md): `TabTransfers` in `ClipInTab`).

## What it reveals

- **Before a person confirms**, nothing at that end gathers an address: its browser makes its
  description without setting it, which starts no ICE gathering and asks no STUN server. The
  descriptions sent over the channel carry no candidate (`withoutCandidates`).
- **Once both confirmed**, each device's IP addresses go to the other, sealed. The STUN server the
  host names (`NEXT_PUBLIC_STUN_URLS`, [Configuration](../configuration.md)) learns each device's
  public address when it is asked.
- **The channel** hears that a transfer happens, between which presence keys, and, on an
  unencrypted clip, the file's name, size and type. On an encrypted clip it hears the invite
  sealed.
- **The file's bytes** go only over the data channel, under DTLS with the certificates the code
  covers.

An unsealed `direct-end` from the channel ends a transfer only while its person hasn't confirmed:
anyone could send one. Past that, a sealed `end` box or the data channel ends it.

## History

Each transfer that ended joins the history of the clip it was sent on, on this device: the file's
name and size, the other device's name, when, and whether it went; never its bytes. A transfer of a
clip the tab no longer shows joins no history. The files card's column shows it under the
transfers still going, five at first, and a screen reader hears each transfer that ends while the page shows. It is
kept in local storage under a key that names no clip (`clipStorageKey`), sealed under an encrypted
clip's key as its text is; a tab that doesn't hold the key neither keeps nor shows it. It goes at
the clip's expiry, or for a clip kept while in use as long after it was last shown as such a clip
lasts, both on the server's clock (`serverNow`): each load of a history removes every one that
went, whatever clip it was for. Until the page knows when it goes, nothing is kept: what ended
stays in the tab, and is kept once it knows. An older clip
under the name, or Clear history, removes it too (a tab still on an older clip neither removes nor
writes over a newer one's), and under a new key the history starts afresh (one under the old key
stays for a tab that holds it, until a transfer ends under the new one). The tabs of one browser
share it: each adds what it records to what is kept, one tab's read and write after another
(Web Locks, under the history's hashed key), and loads it again as another tab changes it while it
shows the clip. What storage can't keep stays in the tab that
recorded it. It keeps the newest 50 (`MAX_HISTORY`).

## The connection

There is no relay server (TURN): two devices connect only where a direct route exists. Without a
STUN server, that is two devices on one network, and the page says so under the Devices list and
when a transfer finds no route. A transfer waits `CONNECT_MS` (15 s) for a route once both people
confirmed, then ends as `noRoute`.

A dropped connection is restored on the same connection by an ICE restart, again every
`RESTART_EVERY_MS` (5 s) while it stays down, as the new network is often not up at the drop; it
keeps the certificates the code covers and the data channel. Down `RECOVER_MS` (60 s), it ends as
`lost`.

## The file

The sender sends 64 KiB messages (`CHUNK_BYTES`), never more than `WINDOW_BYTES` (8 MiB) past what
the receiver acknowledged handing to the save (`ack`), nor while the channel buffers 2 MiB. The
receiver takes exactly the size the connection announced, which must be the invite's; past it,
the transfer fails. The receiver says `done` once the save read every byte, and the sender shows
it sent the file only then. A save canceled before its last byte fails the transfer.

The sender holds the bytes while the receiver isn't listed on the clip's channel, or while this
device's live sync is down; held `RECOVER_MS`, it ends as `peerLeft`. While a transfer is active,
closing the tab asks first, and while a file moves the screen stays on where the browser lets a
page keep it on (a wake lock): a phone whose screen turns off stops the page.

## What ends one

`TransferEnd` names every reason: those either end gives (`declined`, `unsupported`, `canceled`,
`mismatch`, `failed`) and those one end finds (`noRoute`, `lost`, `peerLeft`, which the other end
hears as `failed`). A browser step that fails ends it as `failed` (`TransferLife.run`).

## Where the code is

- `packages/react/src/shared/direct-transfer`: the engine (`sendDirect`, `receiveDirect`), with a
  stand-in for WebRTC in its `test` folder that behaves as Chromium, Firefox and Safari did.
- `packages/react/src/pages/clip/model/transfer`: the tab's transfers (`TabTransfers`) and their
  history (`TabHistory`, `transfer-history.ts`).
- `packages/react/src/pages/clip/ui/transfer`: the toolbar's button, the card that picks the
  device, the prompts, the rows and the history.
- `apps/host-next/e2e/direct-transfer.spec.ts`: two browsers sending a file end to end.
