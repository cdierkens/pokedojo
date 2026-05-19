FROM node:20-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build --filter web...
# Use pnpm deploy to create a production-ready standalone directory for the web app
RUN pnpm --filter web deploy --prod /app/out

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/out ./
# Also copy the build artifacts from the web app since they might not be included in deploy if not in package.json
COPY --from=builder /app/apps/web/build ./build

EXPOSE 8080
ENV PORT=8080

CMD ["node", "node_modules/@remix-run/serve/dist/cli.js", "./build/server/index.js"]
