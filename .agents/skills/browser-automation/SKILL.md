---
name: browser-automation
description: Use when you need to scrape a website, explore page structure, or run browser-based automation locally.
---

# Browser Automation

## Imports

```typescript
import { chromium } from "playwright-extra";
import stealth from "puppeteer-extra-plugin-stealth";

chromium.use(stealth());
```

**NOT** `patchright-core`. **NOT** `playwright-core`. The alias chain is:
- `playwright-core` → `patchright-core` (in root package.json)
- `playwright-extra` wraps `playwright-core` with stealth plugin

## Minimal Script

```typescript
// apps/ingest/src/scripts/explore-something.ts
/* eslint-disable no-console */
import { chromium } from "playwright-extra";
import stealth from "puppeteer-extra-plugin-stealth";

chromium.use(stealth());

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("https://example.com", { waitUntil: "networkidle", timeout: 45000 });

  // Extract what you need
  const data = await page.evaluate(() => {
    return document.querySelector("h1")?.textContent;
  });
  console.log(data);

  await browser.close();
}
main().catch(e => { console.error(e); process.exit(1); });
```

Run: `cd apps/ingest && npx tsx src/scripts/explore-something.ts`

## Context / Cookies

Some sites (pokemon.com, pokebeach) need a browser context with pre-solved WAF challenges:

```bash
cd apps/ingest && pnpm context:capture <site-name>
```

This launches a visible Chrome for manual challenge-solving, then saves cookies to GCS.

The `BrowserScraper` service loads context automatically from `gs://pokedojo-browser-context/{site}.json`.

## Cleanup

Delete exploration scripts before committing:
```bash
rm apps/ingest/src/scripts/explore-*.ts
```
