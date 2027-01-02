---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

The app takes the teal theme of [Gốm](https://github.com/lynstack/gom) 0.6, its default, in place of
violet: its colors, its logo, the icons of the installed app and the password page. Corners are a
little rounder, and what floats over the page casts a clearer shadow.

On a phone, a clip's settings say under Burn after read what it does, and their devices' row shows
how many more devices there are than it has avatars for.

A file dropped beside the new clip's form, or beside the clip, no longer opens in the browser in place
of the page.

Update your host:

- Its tab icons are its own files: to take the teal ones, copy `favicon.ico`, `icon.svg` and
  `apple-icon.png` from a newly generated host's `app/`.
- If it sets `BRAND_COLOR_LIGHT` or `BRAND_COLOR_DARK`, build it before you deploy: each is checked
  against the new theme's surfaces, and the build says so if text in it no longer reads.
