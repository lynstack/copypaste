# @copypaste/eslint-config

The ESLint rules every package shares.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Usage

```js
// eslint.config.mjs
import { plugins, rules } from "@copypaste/eslint-config";
import { defineConfig } from "eslint/config";

export default defineConfig([...plugins, ...rules({ rootDir: import.meta.dirname })]);
```

## Exports

| Import                           | Contents                                                             |
| -------------------------------- | -------------------------------------------------------------------- |
| `@copypaste/eslint-config`       | `plugins` and `rules`: the shared rule set                           |
| `@copypaste/eslint-config/react` | `reactPlugins` and `words`: React rules, and no literal words in JSX |

## Notes

- The rules written here (file names in kebab-case, no environment read outside
  `@copypaste/config`, what tests and JSX may not write) each have RuleTester cases in
  `rules.test.mjs`: a change to one shows there first.
- A test must assert (`@vitest/eslint-plugin`'s `expect-expect`): with `expect`, a helper named
  `expect…` or `assert…`, or a Testing Library query that throws when nothing matches.
- The Next.js app gets its plugins from `eslint-config-next`, so it adds only `rules`.
- What the rules keep, and what to do when one is in the way:
  [Conventions](../../docs/conventions.md).

## See also

- [CONTRIBUTING.md](../../CONTRIBUTING.md)
