---
name: copypaste-feature-design
description: The design checklist for any feature or behavior change in the CopyPaste repository. Use this before writing code for a new feature, a bug fix that changes behavior, a new write or API route, a new setting, or any change to how clips are created, saved, synced, encrypted, burned, expired, shared or uploaded, even a small one, and when the owner asks for a plan or proposal. It sizes the change, walks each clip kind, state change, concurrency event, failure, security and cost case, maps each to the shared mechanism that handles it, has a risky design reviewed before it is built, and splits the work into commits.
---

# Designing a change in CopyPaste

The bugs that cost most here were decided before any code existed: a hard case (a lost response,
two pages of one tab, a clip replaced mid-action, a device still holding what it was granted
before a change) handled by one feature on its own, or by none. This checklist makes those cases
explicit first.

## 1. Size the change

Answer these four questions. Each "yes" names the sections of the checklist to go through in
full; with four "no", write one line saying so and go to step 4.

| Does the change…                                                                                                          | Then go through                                  |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| add or change a write, a route, a SQL function, or what a request or response carries?                                    | Clip kinds, Concurrency, Failure, Limits         |
| add or change something a device keeps past one request (a grant, a token, a link, a key, a channel, a cache, tab state)? | State changes, What the tab knows, Security      |
| change who may do or see something, or what is logged or sent to a third party?                                           | Clip kinds, State changes, Security              |
| change what a person sees or does on a screen?                                                                            | UI and UX, and Failure for each state it can end |

A change to words, layout, docs, tests or tooling alone, or a refactor that moves code and keeps
every test passing unchanged, answers four times "no".

## 2. Go through the checklist

Read the `docs/architecture/` page of the concern and the scoped `AGENTS.md` of each folder you
will change. For each item of the sections step 1 named, write down **which shared mechanism
handles it** (the outbox and `Idempotency-Key`, `ClipInTab`, `canDo`, `keptBack`, a write's
condition under the row lock, …) **or, in one line, why it doesn't apply**.

- Before proposing anything new (a refusal code, an event, an action, a helper), `grep` for an
  existing one (`REFUSALS`, `ClipAction`, the log and event registries) and reuse it.
- An item no mechanism covers is a **gap**. Don't build a one-off answer inside the feature:
  extend or extract a shared mechanism first, in its own commit. A gap that needs a product
  decision, and anything on the root `AGENTS.md`'s "Ask the owner first" list, waits for the
  owner.

**Clip kinds.** None yet (a free name); normal; burn-after-read; encrypted under a passphrase or a
secret link's key, each locked or opened, and a secret link opened without its key or with a
truncated one; keyed by its key check or by slots; never-expiring; with files; deleted and
created again under the same name; the creator versus anyone else with the link, each with or
without the key's proof of a clip keyed by slots (`requesterOf`); a read-only link's holder and a
write-only link's.

Every request, grant, cached value and response names the clip it is about, never the name
alone (docs/architecture/api.md says how a route does).

**State changes.** For each change the clip can go through while a device holds something from
before it, say what the device still holds, what it can still hear, read or do with it, and what
cuts it off, by when:

- encryption turned on, its key changed, turned off; a secret link revoked;
- a read-only or write-only link given, turned off, or replaced by a change of the key;
- burn-after-read turned on or off; the clip revealed;
- the clip expired, deleted, or replaced by a new clip under the name;
- the device's own standing changed: it lost the key, or its token lapsed.

What a device may hold: a live-sync token and the channels it joined, a key or its proof, a
link's secret, a signed file link, a response it cached, an in-flight write, and what its tab
keeps (`ClipInTab`, `TabKeys`, drafts in storage). A design that says "the page drops it" is not
an answer: a modified client doesn't. The server stops granting it, or moves what it guarded.

**Concurrency.** Two devices editing; one device changing a setting while another types; two
pages of one tab (a page shown again after a language switch, beside the old page's in-flight
saves); a clip expiring, burning or being replaced mid-action; a write whose response is lost,
both before and after the server commits it; a write not conditional on the clip's version
racing one that is.

**What the tab knows.** Only the server's response to this tab, or a load, changes what the tab
knows of the server. A guess shown before a response (a flipped switch, a pending expiry) is drawn
over the server's state, never written into it. A peer's Realtime message is a hint to load, not
state. A page waiting on shared state listens to every source that can end the wait.

**Failure.** Offline; a slow network; a server error; a closed or backgrounded tab.

**Security and privacy.** Who can call it; what it reveals, to a request that proves nothing
too, by its response's shape, size, status or timing; what it logs (never a clip name, content
or secret); how long any grant it hands out lasts.

**UI and UX.** The checklist in docs/interface.md: every state designed, mobile, WCAG 2.2
AA, honest about what happened, words from the catalogs in both languages. Where the owner
approved a drawing of the screen, the screen is built to match it part by part, and compared
with it side by side before it is called done.

**Limits and cost.** The largest clip and file; the hosting plans' limits (Supabase's,
Vercel's); storage requests; Realtime connections and messages. For each SQL function the change
adds or touches:

- what one call reads: one clip's rows, or the whole site's (every clip, file or address)? A read
  of the site's grows with it on every request; name what bounds it, or keep a running total;
- which lock it holds, and who else waits on it (a row, an advisory lock, a counter row);
- whether a hot write moves an indexed column, which keeps it from being a heap-only update;
- a rule the database applies on more than one path (a trigger and a load, as a clip's renewal
  is) is one SQL function both call.

A cost said to matter, or not to, is measured on Postgres, not PGlite, at a size the docs name.

## 3. Have a risky design reviewed before building it

A design is risky when step 1 answered "yes" to its second or third question, or when it changes
the schema, the API contract, the encryption format or the Realtime channels or events.

Give an agent that has not seen the work the table of step 5, docs/architecture/overview.md and the
architecture pages of the concern; not the conversation and not your reasoning. Ask it to break
the design: for each row of "State changes" and "Concurrency", find a sequence of requests from
two devices, or from a client that ignores the page's rules, that reads, hears or writes what it
shouldn't. Its findings are claims: check each against the code, then change the design or say
why the sequence can't happen. A review now costs one table; the same finding after the code
exists costs a fix commit across every package the feature touched.

## 4. Split the work into commits

Plan the commits before the first one, each passing `pnpm check` on its own:

1. a shared mechanism extracted or extended, with its tests, nothing else changing;
2. the schema and its SQL functions, with their tests;
3. the API on them, with the shared cases;
4. the page, then the CLI, then the docs each still owes.

A commit that changes more than about 40 files or 1,500 lines outside generated files is two
changes: split it, or say in one line why it can't be (a rename every caller follows).

## 5. Output

Turn each item into a case of the test table (copypaste-testing, "Enumerate the cases before the
code"). Share this table when step 1 answered any "yes" or the owner asked for a plan:

| Item                              | Mechanism (or why N/A)                                    | Test case                              |
| --------------------------------- | --------------------------------------------------------- | -------------------------------------- |
| Response lost after commit        | `sendUntilAnswered` + `Idempotency-Key` (`once`)          | retried write commits once             |
| Two pages of one tab              | write goes through `ClipInTab.send` as a `TabWrite` entry | old page's write shows on new one      |
| Key changed, device joined before | the topic's seed names the key: the clip moves channels   | a token of the old key hears no update |
| …                                 | …                                                         | …                                      |

Under it, list the gaps, each with the mechanism you propose to extend or extract, then the
commits of step 4.
