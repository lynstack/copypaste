---
name: copypaste-feature-design
description: The design checklist for any feature or behavior change in the CopyPaste repository. Use this before writing code for a new feature, a bug fix that changes behavior, a new write or API route, a new setting, or any change to how clips are created, saved, synced, encrypted, burned, expired, shared or uploaded, even a small one, and when the owner asks for a plan or proposal. It walks each clip kind, concurrency event, failure, security and cost case, maps each to the shared mechanism that handles it, and turns each into a test case.
---

# Designing a change in CopyPaste

Features here broke the same way, one after another, because each one handled the hard cases
(lost responses, two pages of one tab, a clip replaced mid-action) on its own, or not at all.
This checklist makes those cases explicit before any code exists.

## How to use it

1. Read the root `AGENTS.md` ("Architecture" and "Working Method"), the `docs/architecture/` page
   of the concern, and the scoped `AGENTS.md` of each folder you will change.
2. Go through every item below. For each, write down **which shared mechanism handles it**
   (the outbox and `Idempotency-Key`, `ClipInTab`, `canDo`, `keptBack`, a write's condition
   under the row lock, …) **or, in one line, why it doesn't apply**.
3. Before proposing anything new (a refusal code, an event, an action, a helper), `grep` for an
   existing one (`REFUSALS`, `ClipAction`, the log and event registries) and reuse it.
4. Turn each item into a case in the test table (copypaste-testing, "Enumerate the cases before
   the code").
5. An item no mechanism covers is a **gap**. Don't build a one-off answer inside the feature:
   extend or extract a shared mechanism first, in its own commit, and propose it to the owner. A
   gap that needs a product decision goes to the owner before building. Anything on the root
   `AGENTS.md`'s "Ask the owner first" list also waits for approval.

## The checklist

**Clip kinds.** None yet (a free name); normal; burn-after-read; encrypted under a passphrase or a
secret link's key, each locked or opened, and a secret link opened without its key or with a
truncated one; keyed by its key check or by slots; never-expiring; with files; deleted and
created again under the same name; the creator versus anyone else with the link, each with or
without the key's proof of a clip keyed by slots (`requesterOf`).

Every request, grant, cached value and response names the clip it is about (its `createdAt`),
never the name alone, which another clip can take. A change to an existing clip names it: its
route requires a `ClipRef` (`parseClipRef`), or a save carries `baseCreatedAt` in its body, which
`mustExist` requires.

**Concurrency.** Two devices editing; one device changing a setting while another types; two
pages of one tab (a page shown again after a language switch, beside the old page's in-flight
saves); a clip expiring, burning or being replaced mid-action; a write whose response is lost,
both before and after the server commits it.

**What the tab knows.** Only the server's response to this tab, or a load, changes what the tab
knows of the server. A guess shown before a response (a flipped switch, a pending expiry) is drawn
over the server's state, never written into it. A peer's Realtime message is a hint to load, not
state. A page waiting on shared state listens to every source that can end the wait.

**Failure.** Offline; a slow network; a server error; a closed or backgrounded tab.

**Security and privacy.** Who can call it; what it reveals; what it logs (never a clip name,
content or secret); how long any grant it hands out lasts, and that the grant is bound to the
clip, not the name.

**UI and UX.** The checklist in packages/react/AGENTS.md: every state designed, mobile, WCAG 2.2
AA, honest about what happened, words from the catalogs in both languages.

**Limits and cost.** The largest clip and file; the hosting plans' limits (Supabase's,
Vercel's); storage requests; Realtime connections and messages.

## Output

Before coding, produce this table and share it when the change is non-trivial or the owner asked
for a plan:

| Item                       | Mechanism (or why N/A)                                    | Test case                         |
| -------------------------- | --------------------------------------------------------- | --------------------------------- |
| Response lost after commit | `sendUntilAnswered` + `Idempotency-Key` (`once`)          | retried write commits once        |
| Two pages of one tab       | write goes through `ClipInTab.send` as a `TabWrite` entry | old page's write shows on new one |
| …                          | …                                                         | …                                 |

List the gaps under the table, each with the mechanism you propose to extend or extract.
