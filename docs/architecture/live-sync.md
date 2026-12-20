# Live sync

This page is for a developer who changes how devices on one clip hear of each other's changes, or
who runs a realtime server. It says which channels a clip has, who is admitted to them, what goes
over them, and how a device recovers when it isn't live.

Every device open on a clip sees changes as they are typed, with each device's caret, who is
typing, and which device is the clip's creator. Up to 10 devices sync live by default
(`LIVE_SYNC_MAX_DEVICES`); more still open and save the clip, and catch up when looked at.

Live sync is an enhancement: without it, pages still save and load through the API.

## Realtime servers

`NEXT_PUBLIC_REALTIME_DRIVER` picks one realtime server, among the drivers the host installs. The
one choice serves both sides: the browser's transport (`RealtimeTransport`) and the server's
announcements (`RealtimeDriver`).

- The host hands the server's drivers to `createDrivers`.
- The host hands the browser's transports to the root layout (`createRealtimeClients`).
- Each is an `import()` loaded only once chosen, so a page downloads one transport.

The CLI reaches any site, so it carries both transports (`@copypaste/realtime/live-sync`).

| Driver      | Server                                                                         |
| ----------- | ------------------------------------------------------------------------------ |
| `supabase`  | The Supabase project's Realtime                                                |
| `copypaste` | Our own, `apps/realtime-node`, at `NEXT_PUBLIC_REALTIME_URL` (`pnpm realtime`) |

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

A host runs live sync only by naming its driver: `NEXT_PUBLIC_REALTIME_DRIVER` unset, or `none`
(`NO_LIVE_SYNC`), runs without. A host made with `--realtime none` installs no realtime driver
and says `none`. The server then reaches no
realtime server, refuses channel tokens (`503 liveSyncUnavailable`) and announces nothing. The
page knows from its settings: it downloads no transport, asks for no token, still saves, and
catches up whenever its tab is looked at or the person presses Check for changes, at the end of
the text's footer beside when it last loaded the clip. The home page then promises no live sync.
The CSP names no realtime origin, and `GET /api/live-sync` says null, so the CLI's watch asks
again every few seconds instead. No page polls: each load renews a clip
kept while in use, so a page polling would keep its clip from ever expiring.

A host that names a driver runs live sync, and is set up wrong without that driver's settings
or the two secrets. Without the settings its page connects by, the page
reports `LiveSyncSetupError` to the host's error reporter and shows live sync as not set up.
Without a secret, a grant fails where the secret is read, so the page shows live sync off and
tries again, and each announcement that fails is logged (`announce_error`). Saving and loading
still work.

## Channels

Each clip has three private channels, named by an HMAC so a channel name can't be traced back to
its clip:

- `clip-<HMAC>`: devices talk here (typed changes, carets, presence);
- `clip-events-<HMAC>`: devices only listen here; the server announces saves and changes;
- a notice channel, `clip-events-<HMAC>` too: of an encrypted clip, the server announces the same
  there without its text (`noticeOf`), for the devices proving none of its key.

The HMAC is keyed by `REALTIME_TOPIC_SECRET` over the clip's ID, its burn-after-read setting, its
key's ID (or that it has none), the sorted IDs of its read-only links, and its name
(`clipTopics`); the notice channel's over its ID and name alone, the same whether it burns and
under every key. A name with no clip yet has a channel of its own, keyed by the name alone.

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

A token admits only the channels of what the name held when it was granted. Each key of a clip,
the clip while unencrypted, and each set of its read-only links has channels of its own
(`clipTopics`). So a token never admits what the name holds after, when it was taken:

- on a free name;
- on a clip deleted since;
- on a normal clip that then turns burn-after-read;
- on a clip whose key changed since: turned on, changed, removed, or a secret link revoked;
- on a clip whose read-only links changed since: one given, replaced or turned off.

A device a new key cut off hears nothing sent on the new channels, whether its token has expired
or not. Neither does a read-only link's holder once the link is turned off or replaced.

A device must join again, with a new token and a catch-up load, when:

- the clip it knows of changes, its key included;
- a clip it was granted the notices of alone turns unencrypted;
- the clip, as loaded, names other channels (`channel`) than those the device joined
  (`forClip.channel`). A load after the change's announcement tells it, or the response to its own
  save.

Until the device has joined again, what it types still goes over the channels it is on, which the
cut-off device may still hear. That lasts a moment: the time the announcement takes to reach it,
and a load. If the announcement is lost, it lasts until the response to its next save.

A read-only link's holder watches again when a load names other channels. The notice channel is
the same under every key and set of links, so a device waiting for one hears each change.

## What goes over it

- **Before a clip exists**, a tab on the name joins the name's channel, where the server
  announces the create. It then shows the clip at once and joins the clip's own channels.
- **Typed changes** go over the channel as Yjs updates, encrypted like the text.
- **Direct transfers** set up over the clip's channel, with `direct-*` events that every device
  hears and only the two ends act on ([Direct transfer](direct-transfer.md)).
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
  of its update, its snapshot and a reveal's `revealed` (`noticeOf`). A device that can apply a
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

At most `LIVE_SYNC_MAX_DEVICES` devices stay, ordered by when each was granted its token: the
grant's response says when it was issued (`issuedAt`), and each device publishes that time in its
presence, which every device sorts by (`isPastDeviceLimit`). The time is the device's own
report, not a signed claim, so a device that lies can put itself first.

- **Who leaves.** On every sync, the newest device past the limit leaves. It shows "Live sync
  full", sends nothing, and loads the clip when its tab is looked at.
- **When it retries.** While shown, it tries again after 15–30 s, doubling up to 5 minutes.
- **A dropped channel.** A device whose channel dropped or never joined ("Live sync off") does the
  same, and also rejoins at once when its tab is looked at.
- **A limit of the server's.** A device our server stopped at one of its own limits shows "Live
  sync paused" ([What our server holds](#what-our-server-holds)).
- **Try again.** Once live sync has been down for 5 seconds (`LIVE_SYNC_RETRY_AFTER_MS`), the page
  offers Try again, which joins at once.
- **A read-only link's page** recovers the same way (`useRecoveryWhileNotLive`, which it shares
  with the editor). While it isn't following live it says why and offers Check for changes. It loads the
  clip again when its tab is looked at, and watches anew then and
  after the same waits, unless the server has no live sync.

A server without live sync shows no warning, as nothing is wrong and joining again can't bring it
([Without live sync](#without-live-sync)). The page offers Check for changes instead, which loads
the clip again at once and says "Nothing new" when the server found it as the page held it. Two devices open side by side never look away, so neither would catch up
otherwise. A free name another device may create the clip under offers the same. A reader's load
can't tell the clip unchanged, so a read-only link's page never says "Nothing new".

Clients enforce the limit, on either server. It keeps one clip from using up a Supabase project's
connections.

## Rates

- While another device listens, typed changes and caret moves are broadcast 0.12 s after a pause
  and then at most every 0.5 s; a change over 200 KB, such as a large paste, goes only
  through the save.
- Devices send the typing indicator at most every 2 s, as a broadcast rather than presence,
  which Supabase Free caps at 20 messages per second per project.
- A device asks owners to prove themselves at most 5 times a second, and answers at most 2
  such challenges a second, however often an owner's presence changes: with the text and the
  typing indicator, well within what our server takes of one connection
  ([What our server holds](#what-our-server-holds)).
- A device sends at most 10 direct transfers' signals a second (`MAX_DIRECT_SIGNALS_PER_SECOND`);
  a transfer sends a few, and an ICE restart one every 5 s while it lasts.
- A tab shown again sends a heartbeat and reconnects if none gets a reply within 3 s. A hidden,
  frozen or back-forward-cached tab's connection can die silently, which Realtime alone notices
  only after 25–50 s.
- A tab put to sleep (Edge's sleeping tabs, after 15 minutes by default) keeps its socket open
  while frozen, and the browser still answers websocket pings. So on our server it stays one of
  the clip's devices until its token expires, at most an hour later
  (`REALTIME_TOKEN_TTL_SECONDS`).
- Edge closes that socket as the tab wakes, and the close event usually reaches the page after the
  reconnect that showing the tab starts. A patch to `@supabase/phoenix` keeps the channels joining
  the new socket ([Patched dependency](../../packages/realtime/README.md#patched-dependency)). On
  our server, a tab shown while its socket is closing waits for that close, which alone says
  whether the server ended the connection for good, and then reconnects at once.
- A dropped connection reconnects after 1–2 s, then waits up to twice as long each time in a
  row, up to 5–10 s, at a random point of each range, so tabs a restart dropped come back spread
  out rather than in the same second.

## What our server holds

Our realtime server bounds what one connection can cost it and the devices beside it. The first
two are the protocol's, which every server speaking it keeps (`@copypaste/protocol/wire`); the
others are settings of ours ([Configuration](../configuration.md#our-realtime-server)).

- **Frames.** A connection may send 100 frames at once and 20 a second after that, and 1 MB of
  them at once and 512 KB a second after that (`FRAME_BUDGET`). One that sends more is closed for
  good (`CLOSE_CODES.rateExceeded`), before the frame is read as a message. A page sends a few
  frames a second, and of text at most 200 KB twice a second ([Rates](#rates)), so it stays
  within both. A websocket ping counts as a frame.
- **Presence.** A connection's presence is at most 2 KB (`MAX_PRESENCE_BYTES`); a page's is a
  few hundred bytes. A larger one is refused, and what the connection tracked before stays.
- **Channels.** A connection joins only the channels its token names, three at most. One
  channel holds `REALTIME_MAX_CHANNEL_MEMBERS` connections (200 by default): one more is refused
  the channel until a member leaves.
- **Connections.** The server holds `REALTIME_MAX_CONNECTIONS` at once (2,000 by default),
  signed in or not. One more is refused as it connects, with a 503.
- **Each address, and all of them together.** With a limit set, the server counts the connections
  each client address holds, and the bytes sent in a UTC day on each one's account and in all
  ([Limits and abuse](../limits.md#what-live-sync-may-send-in-a-day)). What a device sends to
  the others on a channel, and what its coming and going tells them, is on its own account; what
  the app's server announces, on that of each device it reaches. The server ends the connections
  of an address, or every one, as its day runs out, and may pass the amount by that last message.
- **Slow and closed connections.** One that reads slower than it is sent to is dropped rather
  than queued for without end. One the server closed is dropped a second later unless it closed
  its end, and nothing it sends meanwhile is handled.

A page closed or refused this way still saves, and shows live sync off, or paused at a limit on an
address or a day (below). It joins again as one
whose channel dropped does, after 15–30 s and then longer, or at once when its tab is looked at
([Device limit](#device-limit)); one refused as it connects tries again within seconds
([Rates](#rates)).

A browser isn't told why its upgrade is refused, so a connection past an address's limit or a
spent day is opened, then closed with the limit's own code (`LiveSyncLimit` in
`@copypaste/protocol/wire`), up to 10 of a network at once; past those it gets the 503. The page
then shows "Live sync paused", says which limit and, for a day, when it ends, and offers Check for
changes. It joins again as above, and at once on Try again, offered only for an address's
connections, as closing another page makes room.

The server counts what it refused in its `realtime_stats`
line ([Operations](../operations.md#logs)).

The server doesn't limit how fast an address opens connections: that is the reverse proxy's job ([Limits and abuse](../limits.md#rate-limit)). Supabase's Realtime holds
quotas of its own, per project.

## Where the code is

- The client: `packages/react/src/shared/realtime` and
  `packages/react/src/pages/clip/model/session/use-clip-channel.ts`, on the transports of
  `@copypaste/realtime`.
- The server's side: `packages/server/src/realtime-access.ts` (the grant), `announce.ts`, and
  `live-sync/` (the channel names, the owner badge and the broadcast).
