# Design cases

This page is for anyone who designs a change to how clips behave. It lists the clip kinds, the
state changes and the events a design has to handle, because the bugs that cost most here were a
case that one feature handled on its own, or that none did.

For each case that applies, name the shared mechanism that handles it: the
[principles](architecture/overview.md#principles) each name theirs. A case no mechanism covers is a
gap, closed by extending or extracting a shared mechanism in a commit of its own, never by an answer
inside the feature. Before adding a refusal code, an event or an action, search for an existing one
(`REFUSALS`, `ClipAction`, the log and event registries).

## Which cases apply

| Does the change…                                                                                                          | Then go through                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| add or change a write, a route, a SQL function, or what a request or response carries?                                    | [Clip kinds](#clip-kinds), [Concurrency and failure](#concurrency-and-failure), [Limits and cost](#limits-and-cost)           |
| add or change something a device keeps past one request (a grant, a token, a link, a key, a channel, a cache, tab state)? | [State changes](#state-changes), [What the tab knows](#what-the-tab-knows), [What a request reveals](#what-a-request-reveals) |
| change who may do or see something, or what is logged or sent to a third party?                                           | [Clip kinds](#clip-kinds), [State changes](#state-changes), [What a request reveals](#what-a-request-reveals)                 |
| change what a person sees or does on a screen?                                                                            | The [interface checklist](interface.md#checklist), and [failure](#concurrency-and-failure) for each state it can end in       |

## Clip kinds

- None yet (a free name); normal; burn-after-read; never-expiring; with files; deleted and created
  again under the same name.
- Encrypted under a passphrase or a secret link's key, each locked or opened; a secret link opened
  without its key, or with a truncated one; keyed by its key check or by slots.
- The creator, and anyone else with the link, each with or without the key's proof of a clip keyed
  by slots (`requesterOf`); the holder of a read-only link, and of a write-only one.

Every request, grant, cached value and response names the clip it is about, never the name alone
([API routes](architecture/api.md) says how a route does).

## State changes

A device may hold a live-sync token and the channels it joined, a key or its proof, a link's secret,
a signed file link, a cached response, an in-flight write, and what its tab keeps (`ClipInTab`,
`TabKeys`, drafts in storage). For each change below, say what it still holds from before, what it
can still hear, read or do with it, and what cuts it off, by when:

- encryption turned on, its key changed, or turned off; a secret link revoked;
- a read-only or write-only link given, turned off, or replaced by a change of the key;
- burn-after-read turned on or off; the clip revealed;
- the clip expired, deleted, or replaced by a new clip under the name;
- the device's own standing changed: it lost the key, or its token lapsed.

"The page drops it" is not an answer, as a modified client doesn't. The server stops granting it, or
moves what it guarded.

## Concurrency and failure

- Two devices editing; one device changing a setting while another types.
- Two pages of one tab: a page shown again after a language switch, beside the old page's in-flight
  saves.
- A clip expiring, burning or being replaced mid-action.
- A write whose response is lost, both before and after the server commits it.
- A write not conditional on the clip's version racing one that is.
- Offline, a slow network, a server error, a closed or backgrounded tab.

## What the tab knows

Only the server's response to this tab, or a load, changes what the tab knows of the server. A guess
shown before a response (a flipped switch, a pending expiry) is drawn over the server's state, never
written into it. A peer's Realtime message is a hint to load, not state. A page waiting on shared
state listens to every source that can end the wait.

## What a request reveals

Who can call it; what its response's shape, size, status or timing tells a request that proves
nothing; what it logs (never a clip name, content or secret); how long any grant it hands out lasts.

## Limits and cost

Consider the largest clip and file, the hosting plans' limits (Supabase's, Vercel's), storage
requests, and Realtime connections and messages. For each SQL function the change adds or touches:

- **What does one call read**: one clip's rows, or the whole site's (every clip, file or address)? A
  read of the site's grows with it on every request: name what bounds it, or keep a running total.
- **Which lock does it hold**, and who else waits on it (a row, an advisory lock, a counter row)?
- **Does a hot write move an indexed column?** That keeps it from being a heap-only update.
- **Does the database apply the rule on more than one path**, as a clip's renewal is by a trigger and
  a load? Then both call one SQL function.

A cost said to matter, or not to, is measured on Postgres, not PGlite, at a size the docs name.
