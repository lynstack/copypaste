/**
 * The host names the self-hosted app's Caddy serves (selfhost/Caddyfile), by the site's: one each
 * for the site, our realtime server and the files, each named by its variable in selfhost.yml.
 */
export function selfhostHosts(site: string): Record<string, string> {
  return { SITE_HOST: site, REALTIME_HOST: `realtime.${site}`, FILES_HOST: `files.${site}` };
}

/**
 * The settings `pnpm selfhost:init` writes for the site `site`, beside its secrets: its hosts, and
 * `x-forwarded-for` as the header its Caddy writes each client's address in, over any a client
 * sends, which the amounts an operator holds each address to read.
 */
export const selfhostSettings = (site: string): Record<string, string> => ({
  ...selfhostHosts(site),
  CLIENT_ADDRESS_HEADER: "x-forwarded-for",
});
