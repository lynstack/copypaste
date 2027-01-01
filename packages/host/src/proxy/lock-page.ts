import type { Locale } from "@copypaste/core/locales";
import { MESSAGES } from "@copypaste/react/shared/i18n";
import { brandStyleBySystem, type BrandTokens } from "@copypaste/ui/brand";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

// The page loads nothing, the app's stylesheet included, so it carries its own copy of the design
// tokens it uses (@copypaste/ui's styles.css, which a test compares). It follows the system's
// theme: it runs no script to read the choice.
const STYLE = `
:root{color-scheme:light dark;--background:oklch(0.968 0.006 256);--card:oklch(0.998 0.001 256);--foreground:oklch(0.27 0.026 256);--muted-foreground:oklch(0.47 0.026 256);--border:oklch(0.915 0.01 256);--input:oklch(0.61 0.024 256);--primary:oklch(0.48 0.082 190);--primary-foreground:oklch(1 0 0);--destructive:oklch(0.517 0.181 16);--ring:oklch(0.48 0.082 190)}
@media (prefers-color-scheme:dark){:root{--background:oklch(0.222 0.016 256);--card:oklch(0.268 0.02 256);--foreground:oklch(0.96 0.006 256);--muted-foreground:oklch(0.8 0.017 256);--border:oklch(0.375 0.022 256);--input:oklch(0.645 0.026 256);--primary:oklch(0.785 0.122 185);--primary-foreground:oklch(0.22 0.036 190);--destructive:oklch(0.785 0.125 16);--ring:oklch(0.785 0.122 185)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:var(--background);color:var(--foreground);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:380px;padding:32px 24px 24px;border:1px solid var(--border);border-radius:14px;background:var(--card);box-shadow:0 1px 2px rgb(0 0 0 / .04),0 8px 24px rgb(0 0 0 / .06);text-align:center}
.icon{display:grid;place-items:center;width:48px;height:48px;margin:0 auto;border-radius:50%;background:color-mix(in oklab,var(--primary) 12%,transparent);color:var(--primary)}
svg{width:24px;height:24px;flex:none}
h1{margin:16px 0 0;font-size:1.25rem;font-weight:600;letter-spacing:-.01em;text-wrap:balance}
.lead{margin:6px 0 0;font-size:.875rem;color:var(--muted-foreground);text-wrap:pretty}
form{margin-top:24px;text-align:left}
label{display:block;margin-bottom:6px;font-size:.875rem;font-weight:500}
input{width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--input);border-radius:8px;background:var(--card);color:var(--foreground);font:inherit;outline:none}
input:focus{border-color:var(--ring);box-shadow:0 0 0 1px var(--ring)}
input[aria-invalid=true]{border-color:var(--destructive)}
input[aria-invalid=true]:focus{box-shadow:0 0 0 1px var(--destructive)}
.wrong{display:flex;gap:6px;align-items:flex-start;margin:8px 0 0;font-size:.875rem;color:var(--destructive)}
.wrong svg{width:16px;height:16px;margin-top:2px}
button{width:100%;min-height:44px;margin-top:16px;border:0;border-radius:8px;background:var(--primary);color:var(--primary-foreground);font:inherit;font-weight:600;cursor:pointer}
button:hover{opacity:.9}
button:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
`;

// Inline, as the page may load nothing; decorative, as the words say what they show.
const svg = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const LOCK = svg(
  '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
);
const ALERT = svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>');

/** The form field that carries the password. */
export const PASSWORD_FIELD = "password";

/**
 * The only page a locked site serves, whatever was asked for, in the site's `brand`. It posts the
 * password back to the same address, so the visitor lands where they were going once it is right.
 */
export function lockPage(locale: Locale, wrongAttempt: boolean, brand: BrandTokens): string {
  const words = MESSAGES[locale].siteLock;
  const error = wrongAttempt
    ? `<p id="wrong" class="wrong" role="alert">${ALERT}<span>${escape(words.wrong)}</span></p>`
    : "";
  const invalid = wrongAttempt ? ' aria-invalid="true" aria-describedby="wrong"' : "";
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="data:,">
<title>${escape(words.title)}</title>
<style>${STYLE}${brandStyleBySystem(brand)}</style>
</head>
<body>
<main>
<div class="icon">${LOCK}</div>
<h1>${escape(words.heading)}</h1>
<p class="lead">${escape(words.description)}</p>
<form method="post">
<label for="${PASSWORD_FIELD}">${escape(words.password)}</label>
<input id="${PASSWORD_FIELD}" name="${PASSWORD_FIELD}" type="password" autocomplete="current-password" required autofocus${invalid}>
${error}
<button type="submit">${escape(words.unlock)}</button>
</form>
</main>
</body>
</html>
`;
}
