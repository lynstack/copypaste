# CopyPaste's realtime server as one image; docs/deploy/self-hosting.md. Built from the
# monorepo's root (`docker build -f apps/realtime-node/Dockerfile .`), which holds the lockfile.
FROM node:26-alpine AS base
WORKDIR /app

FROM base AS build
COPY package.json ./
# The pnpm that packageManager pins: Node 26 ships no Corepack.
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
COPY . .
# The store and the registry's metadata stay on the builder across builds, so an install
# downloads only what changed.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    --mount=type=cache,id=pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --filter realtime-node...
RUN pnpm --filter realtime-node build

# The build is one file with every dependency in it (tsdown.config.mts): Node and it are all.
FROM base AS run
ENV NODE_ENV=production
USER node
COPY --from=build --chown=node:node /app/apps/realtime-node/dist/realtime.mjs ./
EXPOSE 27101
CMD ["node", "realtime.mjs"]
