# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, never in a public issue, pull request or discussion.

1. Open the [**Security** tab](https://github.com/lynstack/copypaste/security) of
   `lynstack/copypaste` on GitHub.
2. Click **Report a vulnerability** (GitHub's private vulnerability reporting), or go straight to
   [the report form](https://github.com/lynstack/copypaste/security/advisories/new).
3. Describe the issue, how to reproduce it, and what an attacker could do with it.

Only the maintainers can read the report. You can expect a first reply within a week. Once a fix
ships, the advisory is published, crediting you unless you'd rather not be named.

## Supported versions

Only the latest release of each package and image the README lists under
[Packages](README.md#packages), and the latest commit on `main`, get fixes. There are no release
branches.

## Scope

Especially welcome:

- reading or changing a clip without its URL;
- learning a clip's name from anything other than its URL (logs, channel names, storage keys,
  headers);
- the server, logs or a third party seeing an encrypted clip's plaintext, passphrase or secret
  link's key;
- burning a burn-after-read clip without an explicit reveal, or revealing it twice;
- acting as a clip's creator without its owner token;
- getting past the site password;
- reading or writing stored files without a link the server signed for that clip.

Out of scope:

- guessing short clip names: the app warns about them and offers a secret link, and rate
  limiting is the host's job;
- anyone with a clip's URL using that clip: the URL is the access key;
- floods of HTTP requests, or of new connections: rate limiting them is the host's job too
  ([Operations](docs/operations.md#rate-limiting)); one admitted connection that can take the
  realtime server down is in scope;
- limits the docs state, such as those in [Security](docs/architecture/security.md#known-gaps);
- the security of a deployment you run: its secrets, TLS, rate limits and updates.

How the app is meant to protect clips is in
[docs/architecture/security.md](docs/architecture/security.md).
