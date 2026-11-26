/**
 * The host names the self-hosted app's Caddy serves (selfhost/Caddyfile), by the site's: one each
 * for the site, our realtime server and the files, each named by its variable in selfhost.yml.
 */
export function selfhostHosts(site: string): Record<string, string> {
  return { SITE_HOST: site, REALTIME_HOST: `realtime.${site}`, FILES_HOST: `files.${site}` };
}
