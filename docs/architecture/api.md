# API routes

This page is for a developer who adds or changes a route of the API (`packages/server`): what every
route does the same way, and the function that does it. Paths are from that package.
[Security](security.md), [Encryption](encryption.md), [Links](links.md) and
[Concurrency](concurrency.md) say why, and how each rule is carried out.

- **A request's params, body and the headers that name a clip or a write are parsed in
  `src/request-parsing.ts`** (`parseClipRef`, `parseHeader`, each body's parser), with the
  Valibot schemas of `@copypaste/protocol/api`: each problem gets a 400 naming it, or the
  refusal a person can meet (`refusalOfIssue`). A new part a route reads is parsed there.
- **Who may do what is asked of `assertCan`** (`src/clip-access.ts`, on `canDo` from
  `@copypaste/core/access`), for the requester `requesterOf` makes of the request (its owner
  token, its key's proof), which throws the action's refusal (`deniedCode`); a route never
  checks ownership or the key's proof inline.
- **A change to a clip that exists names the clip**: its route takes a `ClipRef`
  (`parseClipRef`, the name and the `createdAt` the request names) and loads the clip through
  `requireClip` and its siblings (`src/clip-ref.ts`), which refuse it as `notFound` or
  `replaced`; a save, which may create the clip, names it in the body instead (`baseCreatedAt`,
  which `mustExist` requires). A grant the server hands out (a link, a token) is bound to that
  clip, never to the name alone.
- **A write that could commit twice is carried out once per `Idempotency-Key`** (`once`,
  `src/idempotency.ts`): it keeps the key with the change, in the same transaction
  (`p_idempotency_key`), and responds to a retry from that record. A route names the kinds of
  record it replays (`APPLIED_REQUEST_KINDS`): a key another kind of write was kept under names
  no copy of its request. A new such write goes through `once`, with its case in
  [Writes sent again](concurrency.md#writes-sent-again).
- **A write is conditional on what it was checked against**, under the SQL function's row lock;
  a change that lost a race is read and checked again through `changeUntilSettled`
  (`src/fresh-clip.ts`), up to `MAX_CHANGE_ATTEMPTS`, then refused as `busy`, never through a
  loop of its own.
- **A write is announced on the channels its clip's devices are on as it commits** (`announce`,
  `src/announce.ts`): the `announce_on` its SQL function returns, read under the clip's lock; for
  a write conditional on the clip's version, the clip it was checked against; for an append, a
  slot added or a reveal, the clip its SQL function returns, read under the lock. Never the clip
  as read before a write not conditional on its version, whose read links may have moved its
  channels since ([Announcing a write](concurrency.md#announcing-a-write)).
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
