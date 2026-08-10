FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
# Firebase web config is baked into the client bundle at build time. These
# values are public by design — per-user isolation comes from Firestore
# security rules, not from keeping them secret.
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY
ENV VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID
ENV VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN
ENV VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
RUN pnpm turbo build --filter=web
# Verify build output exists
RUN ls apps/web/build/server/index.js
# Create production-ready standalone directory
RUN pnpm --filter web deploy --prod /app/out
# Copy build artifacts into the deploy output
RUN cp -r apps/web/build /app/out/build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/out ./

EXPOSE 8080
ENV PORT=8080

CMD ["node_modules/.bin/react-router-serve", "./build/server/index.js"]
