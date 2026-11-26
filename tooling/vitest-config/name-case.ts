/** How each kind of name two places share is spelled (AGENTS.md, "Code Style"). */
export const NAME_CASE = {
  /** Refusal codes, like the API's JSON fields. */
  camel: /^[a-z][a-zA-Z0-9]*$/,
  /** Realtime events. */
  kebab: /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
  /** Cookies, query parameters, form fields, JWT claims and log events. */
  snake: /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/,
  /** HTTP headers of our own. */
  header: /^x-[a-z0-9]+(-[a-z0-9]+)*$/,
} as const;
