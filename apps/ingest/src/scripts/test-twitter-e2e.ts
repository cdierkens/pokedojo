/* eslint-disable no-console */
/**
 * Twitter E2E test script — validates the full pipeline locally.
 *
 * Usage: pnpm tsx src/scripts/test-twitter-e2e.ts
 */
import { Effect } from "effect";

import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";
import { parseTweets } from "../twitter/scraper.js";

const program = Effect.gen(function* () {
  const scraper = yield* BrowserScraper;

  console.log("🐦 Twitter E2E — scraping home feed...\n");

  const result = yield* scraper.scrapeWithContext("twitter", "https://x.com/home");
  console.log(`   Status: ${result.statusCode}`);
  console.log(`   HTML length: ${result.html.length.toLocaleString()} chars`);

  const tweets = parseTweets(result.html);
  console.log(`   Tweets parsed: ${tweets.length}\n`);

  if (tweets.length === 0) {
    console.error("❌ No tweets found — context may be stale");
    process.exit(1);
  }

  console.log("📋 Sample tweets:\n");
  for (const tweet of tweets.slice(0, 5)) {
    console.log(`   @${tweet.authorHandle} (${tweet.publishedAt})`);
    console.log(`   "${tweet.fullText.slice(0, 100)}${tweet.fullText.length > 100 ? "…" : ""}"`);
    console.log(`   ❤️ ${tweet.likes} | 🔁 ${tweet.retweets} | 💬 ${tweet.replies}`);
    if (tweet.hashtags.length > 0) console.log(`   #️⃣ ${tweet.hashtags.join(", ")}`);
    if (tweet.isRetweet) console.log(`   ↪ Retweet`);
    if (tweet.isQuote) console.log(`   💬 Quote tweet`);
    console.log();
  }

  console.log("✅ Twitter E2E passed!");
});

Effect.runPromise(
  program.pipe(Effect.provide(BrowserScraperLive)),
).catch((err) => {
  console.error("❌ E2E failed:", err);
  process.exit(1);
});
