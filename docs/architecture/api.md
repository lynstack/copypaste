# API routes

This page is for a developer who adds or changes a route of the API (`packages/server`): what every
route does the same way, and the function that does it. Paths are from that package.
[Security](security.md), [Encryption](encryption.md), [Links](links.md) and
[Concurrency](concurrency.md) say why, and how each rule is carried out.

- **A request's params, body and the headers that name a clip or a write are parsed in
  `src/request-parsing.ts`** (`parseClipRef`, `parseHeader`, each body's parser), with the
  Valibot schemas of `@copypaste/protocol/api`: each problem gets a 400 naming it, or the
  refusal a person can meet (`refusalOfIssue`). A new part a route reads is parsed there. The
  exceptions are the version a load already holds (`If-None-Match`, `parseClipEtag` in
  `@copypaste/protocol/api`), the owner token (`src/owner-token.ts`) and the client address
  (`src/address-budget.ts`).
- **Who may do what is asked of `canDo`** (`@copypaste/core/access`), through one of three
  functions, which throw the action's refusal; a route never checks ownership or the key's proof
  inline:
  - `assertCan` (`src/clip-access.ts`), for the requester `requesterOf` makes of a request that
    names the clip (its owner token, its key's proof), refused with `deniedCode`;
  - `assertCanWithKey` (`src/clip-access.ts`), for the same requester, where the key's proof is
    not asked (a live-sync grant, `src/realtime-access.ts`; the response to a change of the key
    sent again, `src/clip-key.ts`): refused with the action's own refusal (`ownDeniedCode`)
    unless the key's proof would let the requester do it, so the refusal never asks for the key;
  - `requireLinkedClip` (`src/by-link.ts`), for a link's holder, the requester its link makes it,
    refused as `deniedByLink` (`src/by-link.ts`, `src/clip-entries.ts`).
- **A change to a clip that exists names the clip**: its route takes a `ClipRef`
  (`parseClipRef`, the name and the `createdAt` the request names) and loads the clip through
  `requireClip` and its siblings (`src/clip-ref.ts`), which refuse it as `notFound` or
  `replaced`; a save, which may create the clip, names it in the body instead (`baseCreatedAt`,
  which `mustExist` requires). A grant the server hands out (a link, a token) is bound to that
  clip by its id, never to the name alone.
- **A write that could commit twice commits once per `Idempotency-Key`** (`once`,
  `src/idempotency.ts`), which refuses a request without one (400). The SQL function that makes
  the write stores the key with it, in the same transaction (`p_idempotency_key`,
  `record_clip_request`), and `once` responds to a retry from that record. A save alone
  (`PUT /api/clip`) takes the header as optional (`onceWhenKeyed`): a text save sends none, and
  its own fields keep a copy sent again from committing twice (`saveId`, `createOnly`,
  [This tab's own saves](concurrency.md#this-tabs-own-saves)). Every kind of
  record is listed in `APPLIED_REQUEST_KINDS` (`@copypaste/db/queries`), mirroring the check on
  `clip_requests.kind`; a route passes `once` the kinds it replays, and a key kept under another
  kind names no copy of its request. A new such write goes through `once`, with a migration that
  adds its kind to that check, its entry in `APPLIED_REQUEST_KINDS`, and its case in
  [Writes sent again](concurrency.md#writes-sent-again).
- **A write is conditional on what it was checked against**, under the SQL function's row lock;
  a change that lost a race is read and checked again through `changeUntilSettled`
  (`src/fresh-clip.ts`), up to `MAX_CHANGE_ATTEMPTS`, then refused as `busy`, never through a
  loop of its own.
- **A write is announced on the channels its clip's devices are on once it commits** (`announce`,
  `src/announce.ts`), after the response and at best effort: a failure is logged
  (`announce_error`) and the request still succeeds. It is announced on the `announce_on` its SQL
  function returns, read under the clip's lock; for a write conditional on the clip's version,
  the clip it was checked against; for an append, a slot added or a reveal, the clip its SQL
  function returns, read under the lock. Never the clip as read before a write not conditional
  on its version, whose read links may have moved its channels since
  ([Announcing a write](concurrency.md#announcing-a-write)).
- **A refusal is `refused(code)`** (`src/http.ts`), its status and words from `REFUSALS` in
  `@copypaste/core/refusals`; one the database raises is mapped by its code
  (`refusedByDatabase`).
- **A line is logged only through an entry of `SERVER_LOG_EVENTS`** (`src/log-events.ts`), with
  the fields it may carry: a route by its template, never a path, a clip name, its content or an
  error's message.
- **Each route's tests** cover its status codes, its authorization and the response's shape;
  what the server's sides share (the SQL tests, the routes, the page's fake server) is a case in
  `@copypaste/protocol/cases`, run here by the `*-cases.test.ts` files. Tests use their own data
  (`src/test/clip-fixtures.ts`).
