# Site (Next.js) + test runner.
#
# The same image does two jobs: the `site` service serves the production build,
# the `tests` service runs scripts/test-*.ts with the same node_modules.
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# The build does not touch the database; prisma only generates the client.
ENV DATABASE_URL="file:/data/site.db" \
    NEXT_TELEMETRY_DISABLED=1
ARG NEXT_LOW_MEMORY_BUILD=0
ARG SITE_URL=http://localhost:3000
RUN NEXT_LOW_MEMORY_BUILD="$NEXT_LOW_MEMORY_BUILD" SITE_URL="$SITE_URL" PUBLIC_SITE_URL="$SITE_URL" npm run build

ENV NODE_ENV=production
EXPOSE 3000
ENTRYPOINT ["sh", "docker/site-entrypoint.sh"]
CMD ["node", "scripts/next.cjs", "start", "-p", "3000"]
