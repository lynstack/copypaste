# @copypaste/core

The rules of a clip, shared by the server, the pages, the CLI and the tests: who may do what,
expiry, names, size limits and refusals. No dependencies; runs anywhere.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { canDo } from "@copypaste/core/access";
import { REFUSALS } from "@copypaste/core/refusals";
import { DEFAULT_SITE_LIMITS, siteLimitsProblems } from "@copypaste/core/limits";

const clip = { burnAfterRead: true, encrypted: false };
canDo("edit", clip, { owner: false, provesKey: false }); // false: only the creator edits a burn clip
REFUSALS.notFound; // { status: 404, error: "Clip not found or expired" }
siteLimitsProblems(DEFAULT_SITE_LIMITS); // []: within SITE_LIMIT_BOUNDS
```

## Exports

| Import                            | Contents                                                                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/core/clip-link`       | What a clip's link carries, and reading it from a page's location                                                                             |
| `@copypaste/core/access`          | `canDo`: the one table of who may do what to a clip; `DENIED_CODE`                                                                            |
| `@copypaste/core/expiry`          | Expiry math: a new clip's expiry, extending it, whether it has passed                                                                         |
| `@copypaste/core/files`           | A file's type, storage keys and limits, and which files count as the clip's                                                                   |
| `@copypaste/core/limits`          | Protocol sizes and counts, how a key is made (`KEY_KINDS`) and its iterations, and the operator's `SiteLimits` with their defaults and bounds |
| `@copypaste/core/live-file-cases` | Shared test cases: which uploads count toward the file limit                                                                                  |
| `@copypaste/core/locales`         | The supported languages (`en`, `vi`) and the default, and how a request's language is picked (`pickLocale`, its cookie and query parameter)   |
| `@copypaste/core/origin`          | Checks that a setting is a bare origin                                                                                                        |
| `@copypaste/core/paths`           | The app's paths: the clip page, the API's routes, what sits at the host's root, the app's home under its base path (`siteRoot`)               |
| `@copypaste/core/reported-url`    | A page's URL as a tracker or an error report may see it: no clip name, no key                                                                 |
| `@copypaste/core/refusals`        | `REFUSALS`: each refusal's HTTP status and message, by code, and the groups a client handles alike                                            |
| `@copypaste/core/slug`            | Valid clip names, and memorable names to suggest                                                                                              |
| `@copypaste/core/text-size`       | How big a clip's text may be, and which characters it can't store                                                                             |

Three groups in full:

- **`clip-link`**: where a clip's name and a secret link's secret are in its link
  (`/clip#name.k1<secret>`, `LINK_SECRET_PATTERN`); what a read-only or write-only link carries
  (`HeldLink`, `linkFitsEncryption`); and reading them from a page's location.
- **`files`**: `OPAQUE_MIME`, the type every encrypted file is recorded with; a file's storage
  keys; splitting files by the limits; which files count as the clip's (`isLiveFile`) and keep
  its key (`keyChangeBlockedByFiles`).
- **`paths`**: the clip page every clip's link opens (`CLIP_LINK_PAGE`); what the app serves
  below its base path that isn't a page; the API's routes; the paths at the host's root; and the
  segments a base path can't start with.

## Notes

- There is no root import: import each group by its own path.

## See also

- [Security](../../docs/architecture/security.md) (authorization)
- [Configuration](../../docs/configuration.md) (limits)
