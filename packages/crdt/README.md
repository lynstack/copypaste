# @copypaste/crdt

A clip's text as a [Yjs](https://yjs.dev) document, so several devices can edit it at once and
their edits merge.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { encodeState, seedDoc, textOf } from "@copypaste/crdt/text-state";

const doc = seedDoc("hello", stored); // the same doc on every device that seeds from `stored`
textOf(doc).insert(5, " world");
const state = encodeState(doc); // what the server keeps, deleted words left out
```

## Exports

| Import                        | Contents                                                       |
| ----------------------------- | -------------------------------------------------------------- |
| `@copypaste/crdt/text-state`  | Seeding a doc, encoding and reading its stored state           |
| `@copypaste/crdt/text-change` | `changeBetween`: the one edit that turns one text into another |
| `@copypaste/crdt/cursor`      | Encoding a caret and selection so it survives others' edits    |

## Notes

- Every device must seed from the same stored content, or their edits won't merge.

## See also

- [Concurrency](../../docs/architecture/concurrency.md)
