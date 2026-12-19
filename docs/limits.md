# Limits and abuse

This page is for whoever opens a site to people they don't know. It says what can be spent on a
site, what holds each part of it, what to set before you open one, and what every limit leaves open.
[Configuration](configuration.md#limits) has each setting's default and bounds.

## What holds what

A script can spend a site in two ways: by how often it asks, and by how much it stores or is sent.
How often is the host's to hold, before a request reaches the app and costs anything. How much is
the app's, as only it knows what a request writes or reads.

| What is spent                                             | Held by                | Set by                                                                        | Until you set it      |
| --------------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------- | --------------------- |
| Requests, and guesses at clip names and the site password | Your proxy or platform | [Its rate limit](#rate-limit)                                                 | **Nothing holds it**  |
| What one clip holds                                       | The app                | `CLIP_MAX_…`, `CLIP_LIFETIMES`                                                | Held, at the defaults |
| What one address stores and is sent in a day              | The app                | [`ADDRESS_DAILY_…_MB`](#what-one-address-may-store-in-a-day)                  | **Nothing holds it**  |
| What everyone is sent of clips in a day                   | The app                | [`SITE_DAILY_READS_MB`](#what-the-site-may-send-in-a-day)                     | **Nothing holds it**  |
| The database's size, the files' size                      | The app                | [`DATABASE_SIZE_LIMIT_MB`, `FILE_STORAGE_LIMIT_MB`](#how-much-the-site-holds) | **Nothing holds it**  |
| One live-sync connection, one channel                     | Our realtime server    | [Built in](architecture/live-sync.md#what-our-server-holds)                   | Held                  |
| Live sync of one address, and of everyone, in a day       | Our realtime server    | [`REALTIME_…_MB`](#what-live-sync-may-send-in-a-day)                          | **Nothing holds it**  |
| Files downloaded, and uploads sent again on one link      | Your file store        | [A proxy in front of it](#files)                                              | **Nothing holds it**  |

## Before you open a site

1. **Set a [rate limit](#rate-limit)** in your proxy, for the app and for the realtime server.
2. **Hold each address to [a day's amounts](#what-one-address-may-store-in-a-day)**, and name
   [the header](#the-clients-address) your proxy writes its address in (`CLIENT_ADDRESS_HEADER`),
   which they need. A site generated for Vercel alone, and one `pnpm selfhost:init` made, come with
   the header named; the amounts are yours to set.
3. **Set [how much the site holds](#how-much-the-site-holds)** to what your plan or disk allows.
4. **On a plan that counts what the database sends**, cap
   [what the site may send in a day](#what-the-site-may-send-in-a-day).
5. **On our realtime server**, where the host bills for bandwidth, set
   [what live sync may send](#what-live-sync-may-send-in-a-day).
6. **Give `ABUSE_CONTACT_EMAIL`**, so people can report a clip, and use a long `SITE_PASSWORD` if the
   site is only for some.
7. **Watch the log** for `limit_refused`, `client_address_unknown`, `database_near_limit` and
   `file_storage_near_limit` ([Operations](operations.md#logs)).

On small and free plans, start from these:

| Plan                                | Set                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Any site open to strangers          | `ADDRESS_DAILY_CLIPS_MB=50`, `ADDRESS_DAILY_REWRITES_MB=150`, and with files `ADDRESS_DAILY_FILES_MB=500`      |
| Supabase Free                       | `DATABASE_SIZE_LIMIT_MB=500`, `SITE_DAILY_READS_MB=120`, leaving `ADDRESS_DAILY_READS_MB` unset: a tenth of it |
| Cloudflare R2's free 10 GB          | `FILE_STORAGE_LIMIT_MB=8000`                                                                                   |
| Vercel Hobby                        | One Firewall rule: 600 requests in 10 minutes an address, on every path                                        |
| A small host of the realtime server | `REALTIME_ADDRESS_MAX_CONNECTIONS=30`, `REALTIME_ADDRESS_DAILY_MB=300`, `REALTIME_DAILY_MB=2000`               |

## Rate limit

The app counts no requests: your proxy or platform does, and answers 429 before the app runs. A page
that meets one keeps its text and tries again.

1,000 requests a minute an address, to anything under `/api/`, leaves room for an office of devices
behind one. Start there, and raise it if people are refused.

**Vercel.** One Vercel Firewall rule. On Hobby, which includes a million function invocations a month,
hold each address to 600 requests in 10 minutes instead, on every path, as the proxy runs on each: at
1,000 a minute, one address spends the month in 17 hours. The rule stops a flood, not a slow drain:
watch usage, and turn on attack mode (`vercel firewall attack-mode`) under attack.

**nginx.** A save can take 4.5 MB, over nginx's own limit of 1 MB for a body:

```nginx
limit_req_zone $binary_remote_addr zone=copypaste:10m rate=1000r/m;

server {
  # listen, server_name and the certificate, as for any site
  client_max_body_size 5m;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;

  location / {
    proxy_pass http://127.0.0.1:27100;
  }
  location /api/ {
    limit_req zone=copypaste burst=100 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:27100;
  }
}
```

**Caddy**, built with the [caddy-ratelimit](https://github.com/mholt/caddy-ratelimit) module (by
`xcaddy`):

```
paste.example.com {
	request_body {
		max_size 5MB
	}
	rate_limit {
		zone api {
			match {
				path /api/*
			}
			key {remote_host}
			window 1m
			events 1000
		}
	}
	reverse_proxy 127.0.0.1:27100
}
```

**Cloudflare** in front of either: a rate limiting rule on `/api/`, by IP. The free plan counts over
10 seconds: allow 200.

Below a base path, limit `<base path>/api/` in place of `/api/`. nginx and Caddy count each IPv6
address on its own, where one subscriber has a whole /64: the amounts below count the /64.

**The realtime server** belongs behind the same proxy, limiting how many connections each address
opens a minute. The server bounds the rest
([What our server holds](architecture/live-sync.md#what-our-server-holds)).

## The client's address

`CLIENT_ADDRESS_HEADER` names the request header your reverse proxy writes each client's address in.
Every amount below that holds an address needs it, on the app and on the realtime server, each naming
the header of the proxy before it: one set without it is refused, on the app by every request that
stores or reads a clip, and on the realtime server at its start. Named alone, it holds no one to
anything. Name one no client can write itself:

| In front of the app           | Header                                                            |
| ----------------------------- | ----------------------------------------------------------------- |
| Vercel                        | `x-forwarded-for`                                                 |
| Caddy (the self-hosted stack) | `x-forwarded-for`: Caddy drops the one a client sends             |
| nginx                         | `x-real-ip`, set by `proxy_set_header X-Real-IP $remote_addr`     |
| Cloudflare before any of them | `cf-connecting-ip`, with the server reachable by Cloudflare alone |

The server reads the header's last entry, which is the proxy's own. With another proxy or a CDN
in front of that one, the last entry is the CDN's address, and every visitor shares a few
budgets: name the header the first proxy writes instead. A request without the header, or with a
value that is no address, spends from one budget every such request shares, and, where an amount
holds it, the server logs it (`client_address_unknown`). Two mistakes it can't see, as the header
then holds an address:

- **A proxy's address, not the visitor's.** A CDN's, or, for an `x-forwarded-for` your proxy doesn't
  write, the proxy's own, which Next.js fills in on a Node server. Everyone is then refused early in
  the day (`limit_refused`).
- **An address the client wrote**, where the proxy passes the header on untouched, as nginx does with
  one it isn't told to set. No one is then held to anything. Send a request with the header made up,
  and see in the proxy's configuration that it is written over.

**What is stored.** For each address and day, a hash of the two and the bytes spent of each
amount, those it was sent among them, deleted by the cleanup once the day is over. No row names a
clip. The hash keeps the address out of the table, but whoever reads the database can find an
address by hashing each in turn.

## What one address may store in a day

A cap on the site says how much it holds, not who fills it: without more, one visitor can take all
of it with a few large clips or uploads. Three amounts a day (UTC) hold each address, read from
[the header](#the-clients-address), and a write past one is refused (`addressBudgetSpent`) until the
next day. Each holds nothing until you set it:

- **`ADDRESS_DAILY_FILES_MB`**: its uploads, each by the size it registers, uploaded or not. An
  upload withdrawn or failed is not given back.
- **`ADDRESS_DAILY_CLIPS_MB`**: what its writes add to what clips store in the database. A new
  clip spends its text and state, and 1 KB for its row; an update appended, or an entry sent by a
  write-only link, its own size; a save of the whole text or an encryption change, what it makes
  the clip larger by; a file registered, its name and type, and 1 KB. The page saves what is
  typed as updates, so an address past its day saves no more typing, deletions included, until
  the next day.
- **`ADDRESS_DAILY_REWRITES_MB`**: all its saves of a clip's whole text write, whether or not the
  clip grows. The database keeps each version a save replaced until it is vacuumed, so one clip
  saved again and again at one size would fill it. A save that deletes text, a fold of the updates
  and an encryption change each write the whole text and its history. 150, as advised above,
  takes about 40 such saves of the largest clip of the default site, and over 300 of a short text
  with the longest history. Past it, text added is still saved until the clip holds as many
  updates as it may, and text deleted isn't, nor what is typed after it on that page, until the
  next day.

The page says so, and keeps text it couldn't save in the editor.

**What it leaves open.**

- Devices behind one address (an office, a mobile carrier) share its budget.
- An IPv6 address counts by its /64. Someone who holds many addresses has as many budgets, so the
  [caps](#how-much-the-site-holds) still decide how much the site holds.
- Each amount counts the bytes a write stores, not the write: an update of a few bytes, a setting
  changed or a link given each make a row for next to nothing spent. How many writes an address
  makes is still the [rate limit](#rate-limit)'s, which is the host's.
- An amount below the site's largest file, or its largest clip, refuses that file or clip from
  everyone.

## What the site may send in a day

A database host counts what the database sends, and a clip opened again and again spends it: the
largest clip of the default site is 3.3 MB a load, so some 1,500 loads send the 5 GB a Supabase
Free organization may send in a month. Past it, Supabase may refuse the API of every project of
the organization until its next billing cycle. Two amounts count clips as they are sent, by day
(UTC), each read by [the client's address](#the-clients-address):

- **`ADDRESS_DAILY_READS_MB`**: what one address may be sent. Past it, it opens no clip until the
  next day (`addressReadsSpent`). Unset, no limit, or a tenth of the site's amount below when that
  is set. 150 keeps one address within Supabase Free's month.
- **`SITE_DAILY_READS_MB`**: what every address together may be sent. Past it, **no one opens a
  clip** until the next day (`siteReadsSpent`): a day lost, rather than the rest of the month. Unset,
  the site has no cap. On Supabase Free, set 120, which leaves a quarter of the month for what isn't
  counted.

An address's amount must be below the site's, or one visitor would close the site to everyone: a
request that stores or reads a clip fails while it is not.
An address counts toward the site's up to its own, whatever more it is sent, so with the default
share it takes ten that each spend their day to close the site until the next.

**What counts.** All of a clip the database sends for a request: its text and history, its files'
names, its row. A load, by its name or a read-only link; a reveal, which reads the clip twice; what a
save brings back of the changes others made; and the entries a write-only link sent. A save, a
deletion, or a load of a clip unchanged since the page last loaded it (304) reads the clip without
its text, a kilobyte or a few, which counts too but is refused differently, below.

**What a person meets.** A clip that doesn't open says why. One already open stays on screen, and is
still saved and deleted: the site's day never refuses that, and an address's only past four times
its amount. A save that others' changes came before is refused, as it would bring them back: its
text is held unsaved, as any the site has no room for
([Saving](architecture/saving.md#no-room-for-now)). A burn-after-read clip isn't burned by a reveal
that is refused; a reader whose response was lost may ask three times for what they burned, whatever
was spent. `copypaste watch` ends.

**What it leaves open.**

- Someone with many addresses: each may be sent four times its amount in clips without their text,
  the site's day spent or not. The [rate limit](#rate-limit) slows them.
- A new clip, which its creator is sent back as they sent it: `ADDRESS_DAILY_CLIPS_MB` bounds it.
- Files, which the store sends on its own links, and live sync, which the realtime server relays.
- Loads at the same moment from several addresses may pass the site's amount by what they send.
- Each load counts toward the site's day with the address's amount as it was when it was sent: a
  site that lowers `ADDRESS_DAILY_READS_MB` during a day keeps what was counted before.

## What live sync may send in a day

What one device types goes to every other on its clip, so a script with a few connections can make
the server send gigabytes a minute. Where the host charges for bandwidth, set all four; unset, as by
default, the server holds no one to any.

- **`CLIENT_ADDRESS_HEADER`**: the request header the proxy before the realtime server writes each
  client's address in, which no client can write itself: `fly-client-ip` on Fly.io (whose
  `x-forwarded-for` ends in the app's own address), else as for the app
  ([Which header](#the-clients-address)). The two limits on an address need it. An IPv6 address
  counts by its /64, and requests without the header count as one address.
- **`REALTIME_ADDRESS_MAX_CONNECTIONS`**: the connections one address may hold at once. Each page
  open on a clip is one, so an office or a mobile carrier behind one address shares them.
- **`REALTIME_ADDRESS_DAILY_MB`**: the MB (1,000,000 bytes) sent in a UTC day on one address's
  account. It must be below the next.
- **`REALTIME_DAILY_MB`**: the MB the server sends in a UTC day in all, which bounds the bill. Past
  it, **no one has live sync** until the next day. Addresses that each spend their own amount reach
  it together.

A public site on a small plan may start at 30, 300 and 2000. Past a limit, a page says live sync is
paused and why, still saves, and offers Check for changes. The counts include about 100 bytes a
message for what the network adds, and leave out handshakes, refusals and answers over HTTP, which
the proxy's [rate limit](#rate-limit) bounds. They are kept in memory, so a server started again
starts the day anew.

## How much the site holds

Neither has a default: a site holds what its database and its store have room for until you set one.

### The database

`DATABASE_SIZE_LIMIT_MB` is the size your database may reach. Unset, the site holds it to none:
the cleanup never warns, and clips are made until the database itself has no room, when every save
fails.

- Once the database holds 80% of it, the daily cleanup logs a warning (`database_near_limit`).
- Once it holds 90%, no new clip is made (`siteFull`): the page says the site has no room, and
  keeps the text unsaved in the editor. Clips that exist still save, into the room left.

**What counts.** The database's own size on disk (`pg_database_size`), with everything in it.
Postgres reuses the room of what expired, but seldom gives it back to the disk, so a database that
reached the mark can stay there after its clips are gone, until it is vacuumed in full:

- **Where a `pg_cron` job runs, as on Supabase**, that happens
  [every night](operations.md#nightly-vacuum). Clips are made again the next day at the latest,
  if what is left is under the mark.
- **Where none runs** (a Postgres without pg_cron, or one given it only after its first
  migration, [Migrations](database.md#migrations)), run the same statement yourself, or give the
  database more room.

**What to set.** The size your plan allows, or the disk you give a database of your own.
On Supabase Free, set 500. Its 500 MB is the database's size averaged over the days of the billing
cycle; past it, Supabase may answer 402 to every request of every project of the organization.
Its disk is 2 GB, which turns the database read-only at 95%, its WAL and system files included.

### The files

`FILE_STORAGE_LIMIT_MB` caps what the store holds of every clip's files together, so it bounds
the store's bill. Past the cap, a new upload is refused (`storageFull`) until files go. Unset, there
is no cap.

**What it covers.** Each file kept, and each stored object the cleanup hasn't deleted yet.

**A deleted or unconfirmed file still counts for about a day.**

- An upload counts by the size it declared, confirmed or not, until the cleanup that runs a day
  past its 30-minute deadline. Its link may write the object again until then.
- A confirmed file is a copy of its upload, so it counts twice until that cleanup. On a daily
  cleanup, that is up to a day more.
- A file that expired, or a burned clip's file, counts until the cleanup deletes its object.
- Removing a file or a clip deletes its stored objects at once and gives their room back. The
  upload's own room is the exception: it is kept as long as above.

The store may hold more than the cap for a while: the copies made while confirming are counted,
but not checked against the cap.

**What to set.** Below what your store's plan holds, with room for the above: 8000 leaves it
within R2's free 10 GB. On Supabase Storage's free plan (1 GB), set 800.

[Files and the cleanup](architecture/concurrency.md#files-and-the-cleanup) describes the
mechanism.

## What stays open

Every limit here holds an address or the whole site, so someone with many addresses spends many days'
amounts: the caps on the site bound what that costs you, and while one is reached no one else gets
what it holds. To keep a site usable through that, put a challenge in front of it (Vercel's attack
mode, Cloudflare's), or a `SITE_PASSWORD`.

### Files

The app never sees a file's bytes, so nothing of it counts them: a file's link, good for 5 minutes,
downloads it any number of times, and an upload's, good for 15, may be sent again. R2 bills
operations and not traffic; AWS S3 bills traffic too. To bound either, put a proxy with a rate limit
in front of the store (`S3_PUBLIC_URL`, [File storage](file-storage.md#cloudflare-r2)), such as
[s3-proxy](https://github.com/lynstack/s3-proxy) on Cloudflare Workers, whose free plan stops at
100,000 requests a day.
