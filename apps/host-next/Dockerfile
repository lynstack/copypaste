# The production server as one image, which compose.yml beside it runs. Built from the
# monorepo's root (`docker build -f apps/host-next/Dockerfile .`), which holds the lockfile.
# The values apps/host-next/.env.example marks "Read at build" are build arguments too.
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
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    --mount=type=cache,id=pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --filter host-next...

# `db:migrate` on the sources, to the database DATABASE_URL names (.env.example says as whom):
# run before the app. Before the build, so it needs none of the build's arguments.
FROM deps AS migrate
USER node
CMD ["node", "apps/host-next/scripts/db-migrate.mts"]

FROM deps AS build
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG SITE_NAME
ARG DEFAULT_LANGUAGE
ARG BRAND_COLOR_LIGHT
ARG BRAND_COLOR_DARK
ARG SITE_URL
ARG COPYPASTE_BASE_PATH
ARG ABUSE_CONTACT_EMAIL
ARG PRIVACY_POLICY_URL
ARG TERMS_URL
ARG NEXT_DEPLOYMENT_ID
ARG NEXT_PUBLIC_REALTIME_DRIVER
ARG NEXT_PUBLIC_REALTIME_URL
ARG NEXT_PUBLIC_STUN_URLS
RUN pnpm --filter host-next build

FROM base AS run
ENV NODE_ENV=production PORT=27100 HOSTNAME=0.0.0.0
USER node
# Traced from the monorepo's root, the server sits at the package's path inside the output.
COPY --from=build --chown=node:node /app/apps/host-next/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/host-next/.next/static ./apps/host-next/.next/static
EXPOSE 27100
CMD ["node", "apps/host-next/server.js"]
