# Zwei Ziele: "app" (Next.js, läuft unter Bun) und "migrate" (Migrationen mit Bun).
FROM oven/bun:1 AS deps
WORKDIR /w
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM deps AS build
COPY . .
ARG GIT_SHA=unknown
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run build

FROM deps AS migrate
COPY scripts ./scripts
COPY src/lib/migrate.ts src/lib/datacrypt.ts src/lib/pii.ts ./src/lib/
COPY migrations ./migrations
CMD ["bun", "scripts/migrate.ts"]

# Demo: setzt die Demo-Datenbank zurück und füllt sie (nur mit eigenem Postgres, siehe deploy/docker-compose.yml)
FROM deps AS demo
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY migrations ./migrations
CMD ["bun", "scripts/demo-seed.ts"]

FROM oven/bun:1-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /w/.next/standalone ./
COPY --from=build /w/.next/static ./.next/static
COPY --from=build /w/public ./public
ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA
USER bun
EXPOSE 3000
CMD ["bun", "--bun", "server.js"]
