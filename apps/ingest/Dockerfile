FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @pokedojo/ingest deploy --prod /app/out

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN npm install -g tsx
COPY --from=builder /app/out ./

EXPOSE 8080
ENV PORT=8080

CMD ["tsx", "src/main.ts"]
