import { readFileSync } from "node:fs";
import { API_HEALTH_PATH } from "@copypaste/core/paths";
import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

function imagePort(): string {
  const port = /^ENV .*\bPORT=(\d+)/m.exec(read("Dockerfile"))?.[1];
  if (port === undefined) throw new Error("The Dockerfile sets no PORT");
  return port;
}

/** The variables `.env.example` marks "Read at build." in the comment right above them. */
function readAtBuild(): string[] {
  const names: string[] = [];
  let comment = "";
  for (const line of read(".env.example").split("\n")) {
    const name = /^(\w+)=/.exec(line)?.[1];
    if (name !== undefined && comment.includes("Read at build.")) names.push(name);
    comment = line.startsWith("#") ? `${comment} ${line}` : "";
  }
  return names;
}

describe("each way the reference host runs", () => {
  it("runs the cleanup on Vercel's schedule, at its route", () => {
    const { crons } = JSON.parse(read("vercel.json")) as {
      crons: { path: string; schedule: string }[];
    };
    for (const { path, schedule } of crons) {
      expect(read("compose.yml")).toContain(`CLEANUP_SCHEDULE: ${schedule}\n`);
      expect(repoFile("infra/docker/cleanup.yml")).toContain(`http://app:${imagePort()}${path}`);
    }
  });

  it("serves on one port everywhere: dev, the production server, the image and its users", () => {
    const port = imagePort();
    const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(scripts.dev).toContain(`--port ${port}`);
    expect(read("scripts/start-standalone.mts")).toContain(`process.env.PORT ||= "${port}"`);
    expect(read("copypaste.config.ts")).toContain(`fixed("http://localhost:${port}")`);
    expect(read("Dockerfile")).toContain(`EXPOSE ${port}\n`);
    // Loopback only: Docker's published ports bypass the host's firewall.
    expect(read("compose.yml")).toContain(`- "127.0.0.1:${port}:${port}"`);
    // Its health check, open whatever the site's password or base path.
    expect(repoFile("infra/docker/selfhost.yml")).toContain(
      `"http://127.0.0.1:${port}${API_HEALTH_PATH}"`,
    );
    expect(repoFile("infra/docker/selfhost/Caddyfile")).toContain(`reverse_proxy app:${port}\n`);
    const ci = repoFile(".github/workflows/ci.yml");
    expect(ci.match(/localhost:(\d+)/g)?.every((url) => url === `localhost:${port}`)).toBe(true);
  });

  it("passes the image's build every variable read at build", () => {
    const dockerfile = read("Dockerfile");
    const compose = read("compose.yml");
    const names = readAtBuild();
    expect(names).toContain("COPYPASTE_BASE_PATH");
    for (const name of names) {
      expect(dockerfile, name).toMatch(new RegExp(`^ARG ${name}$`, "m"));
      expect(compose, name).toMatch(new RegExp(`^ {8}${name}: \\$\\{${name}`, "m"));
    }
  });

  it("builds the self-hosted image with only variables read at build, Supabase's aside", () => {
    const compose = repoFile("infra/docker/selfhost.yml");
    const args = compose.slice(
      compose.indexOf("      args:\n"),
      compose.indexOf("    environment:\n      <<"),
    );
    const passed = [...args.matchAll(/^ {8}([A-Z_]+):/gm)].map((match) => match[1]);
    const wanted = readAtBuild().filter((name) => !name.includes("SUPABASE"));
    expect(passed.toSorted()).toEqual(wanted.toSorted());
  });

  it("builds the image on the Node version the project pins", () => {
    const node = repoFile(".nvmrc").trim();
    expect(read("Dockerfile")).toMatch(new RegExp(`^FROM node:${node}-alpine `, "m"));
  });
});
