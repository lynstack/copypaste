import { readFileSync } from "node:fs";
import { BROADCAST_PATH, DEFAULT_REALTIME_PORT, HEALTH_PATH } from "@copypaste/protocol/wire";
import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { FILES_BUCKET, S3_REGION } from "./local-stack.mts";
import { selfhostHosts, selfhostSettings } from "./selfhost-hosts.mts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compose = read("./selfhost.yml");
const caddyfile = read("./selfhost/Caddyfile");

/** `name`'s block in selfhost.yml, up to the next service or top-level key. */
function service(name: string): string {
  const start = compose.indexOf(`\n  ${name}:\n`);
  if (start === -1) throw new Error(`selfhost.yml has no service ${name}`);
  const rest = compose.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}[a-z-]+:\n|\n[a-z]/);
  return end === -1 ? rest : rest.slice(0, end + 1);
}

/** The variables a block hands on: its `KEY: value` lines, below a service's own keys. */
const variables = (block: string) =>
  [...block.matchAll(/^ {2,}([A-Z][A-Z0-9_]*):/gm)].map((match) => match[1]);

describe("selfhost.yml", () => {
  it("hands the app only variables its config reads", () => {
    const config = repoFile("apps/host-next/copypaste.config.ts");
    const named = new Set([...config.matchAll(/env\("([A-Z0-9_]+)"\)/g)].map((match) => match[1]));
    const fileSettings = compose.slice(0, compose.indexOf("\nservices:"));
    const handed = [...variables(service("app")), ...variables(fileSettings)];
    expect(handed.filter((name) => !named.has(name))).toEqual([]);
    expect(handed).toContain("REALTIME_INTERNAL_URL");
  });

  it("hands our realtime server only variables its config reads", () => {
    const config = repoFile("apps/realtime-node/realtime.config.ts");
    const named = new Set([...config.matchAll(/env\("([A-Z0-9_]+)"\)/g)].map((match) => match[1]));
    const logs = compose.slice(compose.indexOf("x-logs:"), compose.indexOf("x-options:"));
    const handed = [...variables(service("realtime")), ...variables(logs)];
    expect(handed.filter((name) => !named.has(name))).toEqual([]);
  });

  it("names the local stacks' bucket and region", () => {
    expect(compose).toContain(`  S3_BUCKET: ${FILES_BUCKET}\n`);
    expect(service("files-bucket")).toContain(`"s3:9333", "${FILES_BUCKET}"]`);
    expect(service("app")).toContain(`S3_REGION: ${S3_REGION}\n`);
  });

  it("reaches our realtime server on its port, and checks its health there", () => {
    expect(service("app")).toContain(
      `REALTIME_INTERNAL_URL: http://realtime:${DEFAULT_REALTIME_PORT}\n`,
    );
    expect(service("realtime")).toContain(
      `"http://127.0.0.1:${DEFAULT_REALTIME_PORT}${HEALTH_PATH}"`,
    );
    expect(repoFile("apps/realtime-node/Dockerfile")).toContain(
      `EXPOSE ${DEFAULT_REALTIME_PORT}\n`,
    );
  });

  it("hands the app and our realtime server the address header selfhost:init writes", () => {
    const { CLIENT_ADDRESS_HEADER, ...hosts } = selfhostSettings("example.com");
    expect(CLIENT_ADDRESS_HEADER).toBe("x-forwarded-for");
    expect(hosts).toEqual(selfhostHosts("example.com"));
    const options = compose.slice(compose.indexOf("x-options:"), compose.indexOf("\nservices:"));
    const handed = "CLIENT_ADDRESS_HEADER: ${CLIENT_ADDRESS_HEADER:-}\n";
    expect(service("app")).toContain("<<: [*files, *options]\n");
    expect(options).toContain(handed);
    expect(service("realtime")).toContain(handed);
  });

  it("schedules the cleanup as written, its schedule quoted from the shell's globbing", () => {
    expect(service("cleanup")).toContain('CLEANUP_SCHEDULE: "*/5 * * * *"\n');
    expect(read("./cleanup.yml")).toContain(`echo "$$CLEANUP_SCHEDULE"' wget`);
  });

  it("hands Caddy each host it serves", () => {
    for (const name of Object.keys(selfhostHosts("example.com"))) {
      expect(service("caddy")).toContain(`${name}: \${${name}}\n`);
      expect(caddyfile).toContain(`{$${name}} {\n`);
    }
  });
});

describe("selfhostHosts", () => {
  it("names the hosts the self-hosting guide tells a person to point at the server", () => {
    const guide = repoFile("docs/deploy/self-hosting.md").replace(/\s+/g, " ");
    const hosts = Object.values(selfhostHosts("paste.example.com"));
    expect(hosts).toEqual([
      "paste.example.com",
      "realtime.paste.example.com",
      "files.paste.example.com",
    ]);
    expect(guide).toContain(`For example \`${hosts[0]}\`, \`${hosts[1]}\` and \`${hosts[2]}\`.`);
  });
});

describe("the Caddyfile", () => {
  it("logs no request's path or headers, which can hold clip names, signatures and cookies", () => {
    expect(caddyfile).toMatch(/log default \{\n\t\tformat filter \{\n\t\t\trequest>uri delete\n/);
    expect(caddyfile).toContain("\t\t\trequest>headers delete\n");
  });

  it("logs each request on every host, without its path, its headers or the response's", () => {
    expect(caddyfile).toContain(
      "(access_log) {\n\tlog {\n\t\tformat filter {\n\t\t\trequest>uri delete\n" +
        "\t\t\trequest>headers delete\n\t\t\tresp_headers delete\n\t\t}\n\t}\n}\n",
    );
    for (const name of Object.keys(selfhostHosts("example.com"))) {
      expect(caddyfile).toContain(`{$${name}} {\n\timport hsts\n\timport access_log\n`);
    }
  });

  it("sends file links to the store as signed: its endpoint's host, no forwarded one", () => {
    const endpoint = /S3_ENDPOINT: (\S+)\n/.exec(service("app"))?.[1] ?? "";
    const files = caddyfile.slice(caddyfile.indexOf("{$FILES_HOST} {"));
    expect(files).toContain(`reverse_proxy ${new URL(endpoint).host} {\n`);
    expect(files).toContain(`header_up Host ${new URL(endpoint).host}\n`);
    expect(files).toContain("header_up -X-Forwarded-Host\n");
  });

  it("tells browsers to come back over https only, on each host but localhost's", () => {
    expect(caddyfile).toContain("\t@public not host localhost *.localhost\n");
    expect(caddyfile).toContain(
      '\theader @public Strict-Transport-Security "max-age=63072000; includeSubDomains"\n',
    );
    for (const name of Object.keys(selfhostHosts("example.com"))) {
      expect(caddyfile).toContain(`{$${name}} {\n\timport hsts\n`);
    }
  });

  it("serves our realtime server, refusing its broadcast endpoint from outside", () => {
    expect(caddyfile).toContain(`respond ${BROADCAST_PATH} 404\n`);
    expect(caddyfile).toContain(`reverse_proxy realtime:${DEFAULT_REALTIME_PORT}\n`);
  });
});
