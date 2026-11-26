import { readAtBuildOf, type PackageManager } from "@copypaste/config/variables";
import type { HostSpec, StandaloneSpec, WorkspaceSpec } from "../selection.ts";
import { choicesOf } from "./env-example.ts";

/** The port every server of a host listens on: dev, the standalone server and the image. */
const PORT = 27100;

/** A build argument for each setting the host reads that `next build` writes into the build. */
const buildArgs = (host: HostSpec) =>
  readAtBuildOf(choicesOf(host))
    .map((name) => `ARG ${name}`)
    .join("\n");

/** Where a host in a workspace sits: its path from the root, and its package's name. */
export type WorkspaceHost = { path: string; name: string };

/** The stage that applies the migrations, to the database DATABASE_URL names. */
function migrateStage(script: string): string {
  return `
# \`db:migrate\` on the sources, to the database DATABASE_URL names (.env.example says as whom):
# run before the app. Before the build, so it needs none of the build's arguments.
FROM deps AS migrate
USER node
CMD ["node", "${script}"]
`;
}

/**
 * The Dockerfile of a host in a pnpm workspace, built from the workspace's root, which holds the
 * lockfile: it installs the host's packages alone, and serves its standalone server.
 */
export function workspaceDockerfile(host: WorkspaceSpec, at: WorkspaceHost): string {
  return `# The production server as one image, which compose.yml beside it runs. Built from the
# monorepo's root (\`docker build -f ${at.path}/Dockerfile .\`), which holds the lockfile.
# The values ${at.path}/.env.example marks "Read at build" are build arguments too.
FROM node:26-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json ./
# The pnpm that packageManager pins: Node 26 ships no Corepack.
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
COPY . .
# The store and the registry's metadata stay on the builder across builds, so an install
# downloads only what changed.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \\
    --mount=type=cache,id=pnpm-cache,target=/root/.cache/pnpm \\
    pnpm install --frozen-lockfile --filter ${at.name}...
${migrateStage(`${at.path}/scripts/db-migrate.mts`)}
FROM deps AS build
${buildArgs(host)}
RUN pnpm --filter ${at.name} build

FROM base AS run
ENV NODE_ENV=production PORT=${PORT} HOSTNAME=0.0.0.0
USER node
# Traced from the monorepo's root, the server sits at the package's path inside the output.
COPY --from=build --chown=node:node /app/${at.path}/.next/standalone ./
COPY --from=build --chown=node:node /app/${at.path}/.next/static ./${at.path}/.next/static
EXPOSE ${PORT}
CMD ["node", "${at.path}/server.js"]
`;
}

/**
 * The Dockerfile of a host that is a project of its own, installed by its package manager from
 * its lockfile (npm's package-lock.json, pnpm's pnpm-lock.yaml): it serves the standalone server.
 */
export function standaloneDockerfile(host: StandaloneSpec): string {
  const { install, build } = INSTALLS[host.packageManager];
  return `# The production server as one image: \`docker build .\`. The values .env.example marks
# "Read at build" are build arguments too.
FROM node:26-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
${install}
COPY . .
${migrateStage("scripts/db-migrate.mts")}
FROM deps AS build
${buildArgs(host)}
RUN ${build}

FROM base AS run
ENV NODE_ENV=production PORT=${PORT} HOSTNAME=0.0.0.0
USER node
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
EXPOSE ${PORT}
CMD ["node", "server.js"]
`;
}

/** How a standalone host's image installs its packages from its lockfile, and builds. */
const INSTALLS: Record<PackageManager, { install: string; build: string }> = {
  npm: {
    install: `COPY package.json package-lock.json ./
# npm's cache stays on the builder across builds, so an install downloads only what changed.
RUN --mount=type=cache,id=npm-cache,target=/root/.npm npm ci`,
    build: "npm run build",
  },
  pnpm: {
    install: `COPY package.json pnpm-lock.yaml ./
# The pnpm that packageManager pins: Node 26 ships no Corepack.
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
# pnpm's store stays on the builder across builds, so an install downloads only what changed.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \\
    pnpm install --frozen-lockfile`,
    build: "pnpm build",
  },
};
