/**
 * Interactive browser context capture for WAF-protected sites.
 *
 * Usage: pnpm context:capture <pokemon|pokebeach>
 *
 * Strategy: Launch Chrome as a normal process (no automation attached) with
 * remote debugging enabled. The user navigates freely — WAFs see a normal
 * browser. Once past any challenges, press Enter and we connect via CDP to
 * extract cookies/storage.
 */
import { execSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import * as path from "node:path";
import * as readline from "node:readline";
import { chromium } from "playwright-core";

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

const CDP_PORT = 9222;

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

function findChrome(): string | undefined {
  return CHROME_PATHS.find((p) => existsSync(p));
}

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

  const chromePath = findChrome();
  if (!chromePath) {
    console.error("❌ Could not find Chrome. Searched:");
    CHROME_PATHS.forEach((p) => console.error(`   ${p}`));
    process.exit(1);
  }

  // Kill any existing Chrome debug sessions on this port
  try {
    const pids = execSync(`lsof -ti:${String(CDP_PORT)}`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    }).trim();
    for (const pid of pids.split("\n").filter(Boolean)) {
      try { process.kill(Number(pid), "SIGTERM"); } catch { /* already gone */ }
    }
  } catch {
    // No process on that port, that's fine
  }

  console.log(`\n🌐 Launching Chrome for ${site.name}...`);
  console.log(`   URL: ${site.url}`);
  console.log(`   Using: ${chromePath}`);
  console.log(`   Debug port: ${CDP_PORT}\n`);

  // Launch Chrome as a normal subprocess with remote debugging.
  // No automation flags — this is a real Chrome process.
  const userDataDir = path.join(CONTEXTS_DIR, `.chrome-profile-${siteKey}`);
  const chromeProcess = spawn(
    chromePath,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      site.url,
    ],
    { detached: true, stdio: "ignore" },
  );
  chromeProcess.unref();

  // Give Chrome a moment to start
  await new Promise((resolve) => setTimeout(resolve, 3000));

  console.log("✅ Chrome is open (unautomated — WAFs can't detect this).");
  console.log("   Navigate freely:");
  console.log("   • Solve any CAPTCHAs or challenges");
  console.log("   • Accept cookie banners");
  console.log("   • Visit pages you want to scrape");
  console.log("   • Ensure you can see real content\n");

  await waitForEnter(
    "Press Enter when you can see real content and want to save...\n",
  );

  console.log("💾 Connecting to Chrome to extract context...");

  // Now connect via CDP — the WAF challenge is already passed
  const browser = await chromium.connectOverCDP(
    `http://localhost:${CDP_PORT}`,
  );
  const contexts = browser.contexts();

  if (contexts.length === 0) {
    console.error("❌ No browser contexts found. Is Chrome still open?");
    process.exit(1);
  }

  // Save the first context's state (cookies + localStorage)
  await contexts[0].storageState({ path: contextPath });

  await browser.close();

  // Kill the Chrome process we spawned
  chromeProcess.kill("SIGTERM");

  console.log(`\n✅ Context saved to: ${contextPath}`);
  console.log(`   Cookies and localStorage captured.`);
  console.log(`   You can now run headless scrapers with this context.`);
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
