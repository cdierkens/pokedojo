#!/usr/bin/env tsx
/* eslint-disable no-console, no-restricted-syntax */
/**
 * Open a URL in real Chrome, wait for it to load, dump page text to stdout.
 *
 * Usage:
 *   pnpm fetch:url <url> [--html] [--out <file>]
 *
 * Options:
 *   --html   Output raw HTML instead of extracted text
 *   --out    Write to file instead of stdout
 *
 * Uses a real headed Chrome instance to bypass bot detection.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";

const CDP_PORT = 9224;
const PAGE_LOAD_WAIT_MS = 8000;

const CONTEXTS_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "data",
  "contexts",
);

// Map hostnames to context file names
const SITE_CONTEXTS: Record<string, string> = {
  "old.reddit.com": "reddit",
  "pokebeach.com": "pokebeach",
  "pokemon.com": "pokemon",
  "reddit.com": "reddit",
  "twitter.com": "twitter",
  "www.pokebeach.com": "pokebeach",
  "www.pokemon.com": "pokemon",
  "www.reddit.com": "reddit",
  "x.com": "twitter",
};

function findContextForUrl(url: string): string | undefined {
  const hostname = new URL(url).hostname;
  const siteName = SITE_CONTEXTS[hostname];
  if (!siteName) return undefined;
  const ctxPath = path.join(CONTEXTS_DIR, `${siteName}.json`);
  return existsSync(ctxPath) ? ctxPath : undefined;
}

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

function findChrome(): string {
  const found = CHROME_PATHS.find((p) => existsSync(p));
  if (!found) {
    console.error("Chrome not found. Install Google Chrome.");
    process.exit(1);
  }
  return found;
}

async function main() {
  const { html, out, url } = parseArgs();
  const chromePath = findChrome();

  const profileDir = path.resolve(
    import.meta.dirname,
    "..",
    "data",
    "chrome-profile",
  );
  if (!existsSync(profileDir)) {
    await mkdir(profileDir, { recursive: true });
  }

  console.error(`Opening: ${url}`);
  console.error(`Chrome: ${chromePath}`);

  // Check for saved context (cookies)
  const contextPath = findContextForUrl(url);
  if (contextPath) {
    console.error(`Loading context: ${contextPath}`);
  }

  // Launch Chrome with remote debugging — open about:blank first, inject cookies, then navigate
  const chrome = spawn(chromePath, [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ]);

  chrome.on("error", (err) => {
    console.error("Failed to launch Chrome:", err);
    process.exit(1);
  });

  // Give Chrome a moment to start
  await sleep(3000);

  let browser;
  try {
    // Connect via CDP
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
    const context = browser.contexts()[0];

    // Inject cookies from saved context
    if (contextPath) {
      const ctx = JSON.parse(readFileSync(contextPath, "utf-8"));
      if (ctx.cookies?.length) {
        await context.addCookies(ctx.cookies);
        console.error(`Injected ${ctx.cookies.length} cookies`);
      }
    }

    // Now navigate to the actual URL
    const page = context.pages()[0] || await context.newPage();
    await page.goto(url, { timeout: 30000, waitUntil: "domcontentloaded" });

    // Wait for page to fully render
    console.error(`Waiting ${PAGE_LOAD_WAIT_MS / 1000}s for page render...`);
    await sleep(PAGE_LOAD_WAIT_MS);

    console.error(`Connected to: ${page.url()}`);

    let content: string;
    if (html) {
      content = await page.content();
    } else {
      // Extract readable text content
      content = await page.evaluate(() => {
        // Remove script/style noise
        document.querySelectorAll("script, style").forEach((el) => el.remove());
        return document.body.innerText || "";
      });
    }

    if (out) {
      const outDir = path.dirname(out);
      if (!existsSync(outDir)) {
        await mkdir(outDir, { recursive: true });
      }
      await writeFile(out, content, "utf-8");
      console.error(`Written to: ${out}`);
    } else {
      process.stdout.write(content);
    }
  } finally {
    if (browser) await browser.close();
    chrome.kill();
  }
}

function parseArgs() {
  const args = process.argv.slice(2);
  let url: string | undefined;
  let html = false;
  let out: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--html") {
      html = true;
    } else if (args[i] === "--out" && args[i + 1]) {
      out = args[++i];
    } else if (!args[i].startsWith("-")) {
      url = args[i];
    }
  }

  if (!url) {
    console.error("Usage: pnpm fetch:url <url> [--html] [--out <file>]");
    process.exit(1);
  }

  return { html, out, url };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
