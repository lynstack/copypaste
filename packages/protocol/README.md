# @copypaste/protocol

What the server and its clients agree on: the HTTP API's requests and responses, the live-sync
token's claims and the channels it admits, and the messages of CopyPaste's realtime server.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

A route parses a request's body with its schema, as `@copypaste/server` does:

```ts
import { refusalOfIssue, SaveClipRequest } from "@copypaste/protocol/api";
import * as v from "valibot";

const result = v.safeParse(SaveClipRequest, await request.json(), { abortEarly: true });
if (result.success) {
  result.output; // the save, typed and checked
} else {
  const [issue] = result.issues;
  refusalOfIssue(issue); // the refusal a person can meet, or undefined: then a plain 400
}
```

## Exports

| Import                                 | Runs     | Contents                                                                                                                        |
| -------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/protocol/api`              | Anywhere | The API's requests, responses and headers, as Valibot schemas                                                                   |
| `@copypaste/protocol/claims`           | Anywhere | The live-sync token's claims, and which channels a token may use                                                                |
| `@copypaste/protocol/wire`             | Anywhere | The realtime server's wire messages, limits and paths                                                                           |
| `@copypaste/protocol/realtime-drivers` | Anywhere | The realtime servers live sync can use, the default, the schema of a driver's name, and `RealtimeDriver`, which each implements |
| `@copypaste/protocol/server`           | Node     | Signing the live-sync token                                                                                                     |
| `@copypaste/protocol/secret`           | Node     | `sameSecret`: a constant-time comparison                                                                                        |
| `@copypaste/protocol/client-address`   | Node     | `clientAddress`: the address a proxy wrote in its header                                                                        |
| `@copypaste/protocol/settings`         | Anywhere | Rules for the live-sync settings both servers read (`SigningJwk`, `ServerSecret`, …)                                            |
| `@copypaste/protocol/cases`            | Tests    | How the server responds to each request in each state, as shared case tables                                                    |
| `@copypaste/protocol/topic-cases`      | Tests    | Channel-admission cases both realtime servers run, and each subject's channels                                                  |

## Notes

- Validate everything from the network with these schemas: the server parses requests with them
  and clients check responses.
- Names no environment variable: a host's config does (`@copypaste/config`).

## See also

- [Live sync](../../docs/architecture/live-sync.md)
- [Concurrency](../../docs/architecture/concurrency.md)
