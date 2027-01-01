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

# Install Google Chrome for Playwright-based scraping (Cloudflare bypass).
# Pinned so a Chrome release can't silently change scraper behaviour. Google's
# pool keeps ~11 majors; bump from
# https://versionhistory.googleapis.com/v1/chrome/platforms/linux/channels/stable/versions
ARG CHROME_VERSION=154.0.8037.97
RUN apt-get update && apt-get install -y --no-install-recommends \
    wget gnupg ca-certificates fonts-liberation \
    libasound2 libatk-bridge2.0-0 libatk1.0-0 libcups2 \
    libdbus-1-3 libdrm2 libgbm1 libgtk-3-0 libnspr4 libnss3 \
    libx11-xcb1 libxcomposite1 libxdamage1 libxrandr2 xdg-utils \
  && wget -q -O /tmp/chrome.deb "https://dl.google.com/linux/chrome/deb/pool/main/g/google-chrome-stable/google-chrome-stable_${CHROME_VERSION}-1_amd64.deb" \
  && apt-get install -y /tmp/chrome.deb \
  && rm /tmp/chrome.deb \
  && google-chrome --version | grep -F "${CHROME_VERSION}" \
  && apt-get clean && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/out ./
RUN ./node_modules/.bin/tsx --version

EXPOSE 8080
ENV PORT=8080

CMD ["./node_modules/.bin/tsx", "src/main.ts"]
