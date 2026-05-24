/**
 * Interactive browser context capture for WAF-protected sites.
 *
 * Usage: pnpm context:capture <pokemon|pokebeach>
 *
 * Opens a headed Chromium browser to the target site. The user navigates
 * manually to establish a valid session (solve CAPTCHAs, accept cookies, etc).
 * When done, press Enter in the terminal to save the browser context
 * (cookies + localStorage) to disk for later headless reuse.
 */
import { mkdir } from "node:fs/promises";
import * as path from "node:path";
import * as readline from "node:readline";
import { chromium } from "playwright";

// Site configs: name -> homepage URL
const SITES: Record<string, { name: string; url: string }> = {
  pokebeach: {
    name: "PokéBeach",
    url: "https://www.pokebeach.com/",
  },
  pokemon: {
    name: "Pokemon.com",
    url: "https://www.pokemon.com/us/pokemon-tcg",
  },
};

const CONTEXTS_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "data",
  "contexts",
);

function getContextPath(site: string): string {
  return path.join(CONTEXTS_DIR, `${site}.json`);
}

async function main() {
  const siteKey = process.argv[2];

  if (!siteKey || !SITES[siteKey]) {
    console.error(
      `Usage: pnpm context:capture <${Object.keys(SITES).join("|")}>`,
    );
    console.error(`\nAvailable sites:`);
    for (const [key, { name, url }] of Object.entries(SITES)) {
      console.error(`  ${key} — ${name} (${url})`);
    }
    process.exit(1);
  }

  const site = SITES[siteKey];
  const contextPath = getContextPath(siteKey);

  await mkdir(CONTEXTS_DIR, { recursive: true });

  console.log(`\n🌐 Launching browser for ${site.name}...`);
  console.log(`   URL: ${site.url}`);
  console.log(`   Context will save to: ${contextPath}\n`);

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();

  await page.goto(site.url, { waitUntil: "domcontentloaded" });

  console.log("✅ Browser is open. Navigate the site freely:");
  console.log("   • Solve any CAPTCHAs or cookie banners");
  console.log("   • Visit pages you want to scrape later");
  console.log("   • Ensure you can see real content\n");

  await waitForEnter("Press Enter when ready to save the context...\n");

  console.log("💾 Saving browser context...");
  await context.storageState({ path: contextPath });
  await browser.close();

  console.log(`\n✅ Context saved to: ${contextPath}`);
  console.log(`   You can now run scrapers that load this context.`);
}

function waitForEnter(prompt: string): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(prompt, () => {
      rl.close();
      resolve();
    });
  });
}

main().catch((err: unknown) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
