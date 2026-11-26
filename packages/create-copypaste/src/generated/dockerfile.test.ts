import { describe, expect, it } from "vitest";
import { standaloneDockerfile, workspaceDockerfile } from "./dockerfile.ts";
import type { HostSelection } from "../selection.ts";
import { ONE_EACH, standaloneHost, workspaceHost } from "../test/selections.ts";

const WORKSPACE_HOST = { path: "apps/my-host", name: "my-host" };
const withPostgres: HostSelection = { ...ONE_EACH, db: ["postgres"] };

describe("workspaceDockerfile", () => {
  const file = workspaceDockerfile(workspaceHost(withPostgres), WORKSPACE_HOST);

  it("installs and builds the host's package alone, from the workspace's root", () => {
    expect(file).toContain("pnpm install --frozen-lockfile --filter my-host...\n");
    expect(file).toContain("RUN pnpm --filter my-host build\n");
  });

  it("serves the standalone server at the host's path inside the output", () => {
    expect(file).toContain("/app/apps/my-host/.next/standalone ./\n");
    expect(file).toContain("/app/apps/my-host/.next/static ./apps/my-host/.next/static\n");
    expect(file).toContain('CMD ["node", "apps/my-host/server.js"]\n');
  });

  it("migrates with the host's script", () => {
    expect(file).toContain('CMD ["node", "apps/my-host/scripts/db-migrate.mts"]\n');
  });
});

describe("standaloneDockerfile", () => {
  const file = standaloneDockerfile(standaloneHost(withPostgres));

  it("installs from the project's lockfile with npm, and serves the server at its root", () => {
    expect(file).toContain("COPY package.json package-lock.json ./\n");
    expect(file).toContain("npm ci\n");
    expect(file).toContain("RUN npm run build\n");
    expect(file).toContain('CMD ["node", "server.js"]\n');
  });

  it("migrates with the project's script", () => {
    expect(file).toContain('CMD ["node", "scripts/db-migrate.mts"]\n');
  });
});

describe("standaloneDockerfile on pnpm", () => {
  const file = standaloneDockerfile(standaloneHost(withPostgres, "pnpm"));

  it("installs the pnpm the host pins from its lockfile, and builds with it", () => {
    expect(file).toContain("COPY package.json pnpm-lock.yaml ./\n");
    expect(file).toContain(
      `RUN npm install --global "$(node -p "require('./package.json').packageManager")"\n`,
    );
    expect(file).toContain("    pnpm install --frozen-lockfile\n");
    expect(file).toContain("RUN pnpm build\n");
    expect(file).not.toContain("npm ci");
  });
});

describe.each([
  [
    "workspace",
    (selection: HostSelection) => workspaceDockerfile(workspaceHost(selection), WORKSPACE_HOST),
  ],
  ["standalone", (selection: HostSelection) => standaloneDockerfile(standaloneHost(selection))],
])("a %s host's Dockerfile", (_placement, dockerfile) => {
  it.each([["postgres"], ["postgrest"]] as const)(
    "has a migrate stage for a host on the %s driver",
    (driver) => {
      expect(dockerfile({ ...ONE_EACH, db: [driver] })).toContain("FROM deps AS migrate\n");
    },
  );

  it("takes each setting it reads that is read at build as a build argument, and no other", () => {
    const args = (selection: HostSelection) =>
      [...dockerfile(selection).matchAll(/^ARG (\w+)$/gm)].map((match) => match[1]);
    expect(args(ONE_EACH)).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(args(ONE_EACH)).toContain("COPYPASTE_BASE_PATH");
    expect(args(ONE_EACH)).not.toContain("NEXT_PUBLIC_REALTIME_URL");
    const own = { ...ONE_EACH, db: ["postgres"], realtime: ["copypaste"] } as const;
    expect(args(own)).toContain("NEXT_PUBLIC_REALTIME_URL");
    expect(args(own)).not.toContain("NEXT_PUBLIC_SUPABASE_URL");
  });

  it("serves on 27100", () => {
    const file = dockerfile(ONE_EACH);
    expect(file).toContain("ENV NODE_ENV=production PORT=27100 HOSTNAME=0.0.0.0\n");
    expect(file).toContain("EXPOSE 27100\n");
  });
});
