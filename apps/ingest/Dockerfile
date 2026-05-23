FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @pokedojo/ingest deploy --prod /app/out
# tsx needed at runtime for TypeScript execution
RUN cp -r node_modules/.pnpm/tsx*/node_modules/tsx /app/out/node_modules/tsx || true

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/out ./

EXPOSE 8080
ENV PORT=8080

# Cloud Run sets CLOUD_RUN_JOB and CLOUD_RUN_EXECUTION env vars
CMD ["node", "--import=tsx", "src/server.ts"]
