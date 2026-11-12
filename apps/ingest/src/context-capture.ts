/**
 * Interactive browser context capture for WAF-protected sites.
 *
 * Usage: pnpm context:capture <pokemon|pokebeach>
 *
 * Strategy: Launch Chrome as a normal process (no automation attached) with
 * remote debugging enabled. The user navigates freely — WAFs see a normal
 * browser. Once past any challenges, press Enter and we connect via CDP to
 * extract cookies/storage.
 *
 * If BROWSER_CONTEXT_BUCKET is set, also uploads the context to GCS.
 */
import { Storage } from "@google-cloud/storage";
import { Effect } from "effect";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import * as path from "node:path";
import * as readline from "node:readline/promises";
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
  reddit: {
    name: "Reddit r/pkmntcg",
    url: "https://old.reddit.com/r/pkmntcg/top/?t=week",
  },
  tcgplayer: {
    name: "TCGplayer Content",
    url: "https://www.tcgplayer.com/content/pokemon/articles/",
  },
  twitter: {
    name: "Twitter/X",
    url: "https://x.com/home",
  },
  youtube: {
    name: "YouTube",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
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
    process.stderr.write(
      `Usage: pnpm context:capture <${Object.keys(SITES).join("|")}>\n`,
    );
    process.stderr.write("\nAvailable sites:\n");
    for (const [key, { name, url }] of Object.entries(SITES)) {
      process.stderr.write(`  ${key} — ${name} (${url})\n`);
    }
    process.exit(1);
  }

  const site = SITES[siteKey];
  const contextPath = getContextPath(siteKey);

  await mkdir(CONTEXTS_DIR, { recursive: true });

  const chromePath = findChrome();
  if (!chromePath) {
    process.stderr.write("❌ Could not find Chrome. Searched:\n");
    CHROME_PATHS.forEach((p) => process.stderr.write(`   ${p}\n`));
    process.exit(1);
  }

  // Kill any existing Chrome debug sessions on this port
  const lsofResult = spawnSync("lsof", [`-ti:${String(CDP_PORT)}`], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "ignore"],
  });
  for (const pid of lsofResult.stdout.split("\n").filter(Boolean)) {
    spawnSync("kill", ["-TERM", pid], { stdio: "ignore" });
  }

  process.stdout.write(`\n🌐 Launching Chrome for ${site.name}...\n`);
  process.stdout.write(`   URL: ${site.url}\n`);
  process.stdout.write(`   Using: ${chromePath}\n`);
  process.stdout.write(`   Debug port: ${CDP_PORT}\n\n`);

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
  await Effect.runPromise(Effect.sleep("3 seconds"));

  process.stdout.write("✅ Chrome is open (unautomated — WAFs can't detect this).\n");
  process.stdout.write("   Navigate freely:\n");
  process.stdout.write("   • Solve any CAPTCHAs or challenges\n");
  process.stdout.write("   • Accept cookie banners\n");
  process.stdout.write("   • Visit pages you want to scrape\n");
  process.stdout.write("   • Ensure you can see real content\n\n");

  await waitForEnter(
    "Press Enter when you can see real content and want to save...\n",
  );

  process.stdout.write("💾 Connecting to Chrome to extract context...\n");

  // Now connect via CDP — the WAF challenge is already passed
  const browser = await chromium.connectOverCDP(
    `http://localhost:${CDP_PORT}`,
  );
  const contexts = browser.contexts();

  if (contexts.length === 0) {
    process.stderr.write("❌ No browser contexts found. Is Chrome still open?\n");
    process.exit(1);
  }

  // Save the first context's state (cookies + localStorage)
  await contexts[0].storageState({ path: contextPath });

  await browser.close();

  // Kill the Chrome process we spawned
  chromeProcess.kill("SIGTERM");

  process.stdout.write(`\n✅ Context saved to: ${contextPath}\n`);
  process.stdout.write("   Cookies and localStorage captured.\n");

  // Upload to GCS — always upload to production bucket so deployed service has it
  const bucket = process.env.BROWSER_CONTEXT_BUCKET || "pokemon-496719-browser-contexts";
  const gcsKey = `contexts/${siteKey}.json`;
  const uploadResult = await Effect.runPromise(
    Effect.tryPromise({
      catch: (e) => e,
      try: () => new Storage().bucket(bucket).upload(contextPath, { destination: gcsKey }),
    }).pipe(Effect.either),
  );
  if (uploadResult._tag === "Right") {
    process.stdout.write(`   ☁️  Uploaded to gs://${bucket}/${gcsKey}\n`);
  } else {
    process.stderr.write(`   ⚠️  GCS upload failed (context saved locally): ${String(uploadResult.left)}\n`);
  }

  process.stdout.write("   You can now run headless scrapers with this context.\n");
}

async function waitForEnter(prompt: string): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  await rl.question(prompt);
  rl.close();
}

main().catch((err: unknown) => {
  process.stderr.write(`Fatal error: ${String(err)}\n`);
  process.exit(1);
});
