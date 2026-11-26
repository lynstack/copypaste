import { readAtBuildOf } from "@copypaste/config/variables";
import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import generator from "../../package.json" with { type: "json" };
import type { HostSelection } from "../selection.ts";
import { CLEANUP_COMMAND, hostCompose, realtimeCompose, workspaceCompose } from "./compose.ts";
import { choicesOf } from "./env-example.ts";
import { ONE_EACH, standaloneHost, workspaceHost } from "../test/selections.ts";

const onNode: HostSelection = { ...ONE_EACH, runtimes: ["node"] };
const withOwnRealtime: HostSelection = { ...onNode, realtime: ["copypaste"] };

describe("hostCompose", () => {
  it("passes the build each setting the host reads at build, from .env", () => {
    const host = standaloneHost(withOwnRealtime);
    const args = [...hostCompose(host).matchAll(/^ {8}(\w+): \$\{(\w+):-\}$/gm)];
    const names = readAtBuildOf(choicesOf(host));
    expect(args.map((match) => match[1])).toEqual(names);
    expect(args.map((match) => match[2])).toEqual(names);
  });

  it("runs the realtime server beside the app, and points the app at it, for a host on ours", () => {
    const file = hostCompose(standaloneHost(withOwnRealtime));
    expect(file).toContain("include:\n  - realtime/compose.yml\n");
    expect(file).toContain("      REALTIME_INTERNAL_URL: http://realtime:27101\n");
  });

  it("runs no realtime server for a host on Supabase's", () => {
    const file = hostCompose(standaloneHost(onNode));
    expect(file).not.toContain("realtime");
    expect(file).toContain("for the build's arguments.\nservices:\n");
  });

  it("schedules the cleanup daily, refusing to start without its secret", () => {
    const file = hostCompose(standaloneHost(onNode));
    expect(file).toContain("      CLEANUP_SCHEDULE: 0 3 * * *\n");
    expect(file).toContain("      CRON_SECRET: ${CRON_SECRET:?set it in .env}\n");
    expect(file).toContain(CLEANUP_COMMAND);
  });

  it.each([["postgres"], ["postgrest"]] as const)(
    "can apply the migrations, on demand alone, for a host on the %s driver",
    (driver) => {
      const file = hostCompose(standaloneHost({ ...onNode, db: [driver] }));
      expect(file).toContain("  migrate:\n    build:\n      context: .\n      target: migrate\n");
      expect(file).toContain("    profiles:\n      - migrate\n");
    },
  );

  it("publishes the app on this machine alone", () => {
    expect(hostCompose(standaloneHost(onNode))).toContain('      - "127.0.0.1:27100:27100"\n');
  });
});

describe("workspaceCompose", () => {
  const at = { path: "apps/my-host", name: "my-host" };
  const file = workspaceCompose(workspaceHost(withOwnRealtime), at);

  it("builds the app and its migrations from the workspace's root, with the host's Dockerfile", () => {
    const source = "      context: ../..\n      dockerfile: apps/my-host/Dockerfile\n";
    expect(file).toContain(`  app:\n    build:\n${source}      args:\n`);
    expect(file).toContain(`  migrate:\n    build:\n${source}      target: migrate\n`);
  });

  it.each(["./apps/my-host", "apps/my-host/"])(
    "finds the root from %s as from its plain path",
    (spelled) => {
      const host = workspaceHost(withOwnRealtime);
      expect(workspaceCompose(host, { ...at, path: spelled })).toContain("      context: ../..\n");
    },
  );

  it("runs no realtime server, which the workspace runs itself, even for a host on ours", () => {
    expect(file).not.toContain("realtime/compose.yml");
    expect(file).not.toContain("REALTIME_INTERNAL_URL");
  });

  it("schedules the cleanup as a host of its own does", () => {
    expect(file).toContain(CLEANUP_COMMAND);
    expect(file).toContain("      CLEANUP_SCHEDULE: 0 3 * * *\n");
  });
});

describe("CLEANUP_COMMAND", () => {
  it("is the job of infra/docker/cleanup.yml, which the self-hosted stack runs", () => {
    expect(repoFile("infra/docker/cleanup.yml")).toContain(
      `      - >-\n        ${CLEANUP_COMMAND}\n`,
    );
  });
});

describe("realtimeCompose", () => {
  it("runs the image of the generator's version on .env, on this machine alone", () => {
    const file = realtimeCompose();
    expect(file).toContain(
      `    image: ghcr.io/lynstack/copypaste-realtime-node:${generator.version}\n`,
    );
    expect(file).toContain("    env_file: .env\n");
    expect(file).toContain('      - "127.0.0.1:27101:27101"\n');
  });
});
