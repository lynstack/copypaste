# Live sync

Every device open on a clip sees changes as they are typed, with each device's caret, who is
typing, and which device is the clip's creator. Up to 10 devices sync live by default
(`LIVE_SYNC_MAX_DEVICES`); more still open and save the clip, and catch up when looked at.

Live sync is an enhancement: without it, pages still save and load through the API.

The client is `packages/react/src/shared/realtime` and
`packages/react/src/pages/clip/model/session/use-clip-channel.ts`, on the transports of
`@copypaste/realtime`. The server's side is `packages/server/src/realtime-access.ts` (the grant),
`announce.ts`, and `live-sync/` (the channel names, the owner badge and the broadcast).

## Realtime servers

`NEXT_PUBLIC_REALTIME_DRIVER` picks one, for the browser's transport (`RealtimeTransport`) and
the server's announcements (`RealtimeDriver`) alike, of those the host installs: it hands the
server's to `createDrivers` and the browser's to the root layout (`createRealtimeClients`), each
an `import()` loaded only once chosen, so a page downloads one transport. The CLI, which reaches
any site, carries both (`@copypaste/realtime/live-sync`).

| Driver               | Server                                                                         |
| -------------------- | ------------------------------------------------------------------------------ |
| `supabase` (default) | The Supabase project's Realtime                                                |
| `copypaste`          | Our own, `apps/realtime-node`, at `NEXT_PUBLIC_REALTIME_URL` (`pnpm realtime`) |

Ours is one Node process using `ws`, keeping channels and presence in memory, so it runs as one
instance. It speaks the JSON protocol in `@copypaste/protocol`, accepts the same tokens, and
admits a token to a channel by the same rules as Supabase's policies (one table of cases,
`@copypaste/protocol/topic-cases`, runs against both). The app's server posts announcements to its
`POST /broadcast` with `REALTIME_SERVER_SECRET`. As Supabase's does, it sends a joining
connection the channel's whole presence once, then only what changed (`presence-diff`), so a
change costs each member its own size, not the whole channel's.

Clients other than the page, such as the CLI, learn how to reach live sync from
`GET /api/live-sync`.

## Without live sync

With `REALTIME_SIGNING_KEY` and `REALTIME_TOPIC_SECRET` both unset, the server refuses channel
tokens (`503 liveSyncUnavailable`) and announces nothing. The page says live sync isn't set up,
never retries, still saves, and catches up whenever its tab is looked at.

## Channels

Each clip has three private channels, named by an HMAC so a channel name can't be traced back to
its clip:

- `clip-<HMAC>`: devices talk here (typed changes, carets, presence);
- `clip-events-<HMAC>`: devices only listen here; the server announces saves and changes;
- a notice channel, `clip-events-<HMAC>` too: of an encrypted clip, the server announces the same
  there without its text (`noticeOf`), for the devices proving none of its key.

The HMAC is keyed by `REALTIME_TOPIC_SECRET` over the clip's ID, its burn-after-read setting, its
key's ID (or that it has none) and its name; the notice channel's over its ID and name alone, the
same whether it burns and under every key. A name with no clip yet has a channel of its own, keyed
by the name alone.

`POST /api/clip/realtime` grants a one-hour ES256 token, signed with
`REALTIME_SIGNING_KEY`, whose claims name the one channel it may talk on and the one events
channel it may listen on. A token without the first claim admits the events channel alone, to
follow what happens to a clip without reading or writing it: the grant gives one (`topic: null`)
to a device proving no key of an encrypted clip (a page locked on it), which may sync only
with that key. Its events channel is the clip's notice channel, one per clip whether or not it
burns after reading, which the grant doesn't tell either (`forClip.burnAfterRead` null): it
hears the clip saved, changed or ended (`noticeOf` in `@copypaste/protocol/api`), never a
save's update or snapshot, whether a reveal ended it, nor its devices' typing. Once it holds the
key, it joins again with a token for the clip's channel and its events. The realtime server
enforces both on join. Ours verifies tokens with
the key's public half alone (`REALTIME_PUBLIC_KEY`), so it can't sign one.

A token may also name a clip's channel it may only watch (`clip_watch_topic`, a read-only link's):
it hears the broadcasts there (typed changes, carets), never the channel's presence, and sends
nothing, so its holder follows the clip live unseen. Supabase's policies admit it to broadcasts
alone; ours tells it no presence state or change (`mayReceive` in `@copypaste/protocol/claims`,
by the shared `TOPIC_CASES`).

On Supabase, the token's role is `copypaste_live_sync`, not `authenticated`: Realtime runs the
policies on `realtime.messages` as that role, which holds nothing else. Anyone can get a token,
so it must never pass a host's own `to authenticated` policies (Storage's among them) in a
project the app shares. `authenticated` may take the role on, as whatever role Supabase's
Realtime logs in as can only through it, but inherits none of its rights.

A token admits only the channels of what the name held when it was granted. A token taken on a free
name, on a clip deleted since, on a normal clip that then turns burn-after-read, or on a clip whose
key changed since (turned on, changed, removed, or a secret link revoked), or whose read-only links
changed since (one given, replaced or turned off) never admits what the name holds after: each key
of a clip, the clip while unencrypted, and each set of its read-only links has channels of its own
(`clipTopics`). A device a new key cut off, or a read-only link's holder once the link is turned
off or replaced, hears nothing sent on the new channels, its token unexpired or not. A device joins
again, with a new token and a catch-up load, when the clip it knows of changes (its key included),
when a clip it was granted the notices of alone turns unencrypted, and when the clip, as loaded,
names other channels (`channel`) than those it joined (`forClip.channel`): a load after the
change's announcement, or the response to its own save, tells it. Until it has, what it types
still goes over the channels it is on, which the cut-off device may still hear: a moment, the
announcement's way to it and a load, or, with the announcement lost, until its next save's
response. A read-only link's holder watches again when a load names other channels. The notice
channel is the same under every key and set of links, so a device waiting for one hears each
change.

## What goes over it

- **Before a clip exists**, a tab on the name joins the name's channel, where the server
  announces the create. It then shows the clip at once and joins the clip's own channels.
- **Typed changes** go over the channel as Yjs updates, encrypted like the text.
- **Burn-after-read clips** send no text over a channel. Their tabs treat every message as a
  notice to load the clip through the API.
- **Announcements.** After each write, the server announces it on the events channel of the clip
  as it was when the write committed, before the change
  ([Concurrency](concurrency.md)): a text save with its version, an append with the update it
  stored, and a whole save with its snapshot (each left out past 200 KB, and on a
  burn-after-read clip); any other change (burn, encryption, expiry, files, deletion, a new clip)
  as a notice to load; and a change of the entries write-only links' holders sent in (one sent,
  some merged or dropped) as `entries-changed`, a notice to fetch them, as sending one moves no
  version a load would show. An encrypted clip's announcement goes to its notice channel too, stripped
  of its update, its snapshot and a reveal's `opened` (`noticeOf`). A device that can apply a
  save moves to its version without a load; one that missed something loads the clip, as every
  device does each time it joins.

## Carets

While its editor has focus, each device sends where its caret and selection are (Yjs relative
positions, encrypted like the text). Other devices draw it in the device's color, with its name
above for 2 s after it moves (below it on the first line). Screen readers skip carets and hear who
is here from the devices list. On a free name's channel, which anyone may join, no caret is sent.
A device sends its caret again when another joins, and asks the others for theirs when it joins
itself, again too: a page that unlocks the clip joins again with its key, which no other device
sees as a device joining.

## Presence and the owner

Presence lists the devices on the channel: each one's browser and OS, when it joined, and a
per-tab ECDSA public key whose private key never leaves Web Crypto.

The creator's token includes an owner badge: a server signature over the channel, its presence
key, that device key and an expiry. Other devices show "Creator" only after the badge verifies and
that device answers a random challenge signed with its device key, so a copied badge can't pass.
A presence key held by two connections never shows as owner.

## Device limit

At most `LIVE_SYNC_MAX_DEVICES` devices stay, ordered by the join time the server stamps into
their tokens. On every sync, the newest past the limit leaves: it shows "Live sync full", sends
nothing, loads the clip when its tab is looked at, and while shown tries again after 15–30 s,
doubling up to 5 minutes. A device whose channel dropped or never joined ("Live sync off") does
the same, and also rejoins at once when its tab is looked at. Either badge shows in the warning's
color and opens what it means; once live sync has been down for 5 seconds
(`LIVE_SYNC_RETRY_AFTER_MS`) Try again beside it joins at once. Both stay beside the clip's name,
so the text below never moves while the person types. A server without live sync gets the muted
badge and its hint alone, as nothing the person does brings it. On a phone the badge is a chip in
the header's one row of chips, its hint and Try again only in what it opens, so the row never
wraps.

While live sync runs, the header says so quietly ("Live · 2 devices", on a phone "Live · 2"), so
its going down is seen as a change; pressing it shows the devices in the clip's panel.

Clients enforce the limit, on either server. It keeps one clip from using up a Supabase project's
connections.

## Rates

- While another device listens, typed changes and caret moves are broadcast 0.12 s after a pause
  and then at most every 0.5 s; a change over 200 KB, such as a large paste, goes only
  through the save.
- Devices send the typing indicator at most every 2 s, as a broadcast rather than presence,
  which Supabase Free caps at 20 messages per second per project.
- A tab shown again sends a heartbeat and reconnects if none gets a reply within 3 s. A hidden,
  frozen or back-forward-cached tab's connection can die silently, which Realtime alone notices
  only after 25–50 s.
- A tab put to sleep (Edge's sleeping tabs, after 15 minutes by default) has its socket closed
  while frozen, and the close event reaches the page after the reconnect that showing it starts.
  Unpatched, `@supabase/phoenix` 0.4.5 then leaves the channels believing they are joined, so
  they never join the new socket, and a late close can disarm the new socket's own close handler.
  `patches/@supabase__phoenix@0.4.5.patch`, adapted from phoenix 1.8.17, errors the channels of a
  socket when it is torn down before its close is heard, and ignores that socket's close
  afterwards, clearing its heartbeat timers at teardown instead; `supabase/client-wake.test.ts`
  keeps each. A patch applies only in this workspace, so `@lynstack/copypaste` and the CLI build
  realtime-js and the patched phoenix in (`BUILT_IN_NPM`), and their tests check they did. A
  version bump leaves the patch unused, which pnpm refuses: check then whether the release fixes
  this, and drop or port the patch.
- A dropped connection reconnects after 1–2 s, then waits up to twice as long each time in a
  row, up to 5–10 s, at a random point of each range, so tabs a restart dropped come back spread
  out rather than in the same second.
