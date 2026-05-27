/**
 * Twitter/X DOM scraper — parses tweet elements from x.com HTML using cheerio.
 *
 * Extracts: author, text, timestamp, engagement stats, media, quote/retweet info.
 * Used by twitter-source after BrowserScraper fetches the home feed.
 */
import * as cheerio from "cheerio";

// --- Types ---

export interface ParsedTweet {
  readonly authorHandle: string;
  readonly authorName: string;
  readonly fullText: string;
  readonly hashtags: readonly string[];
  readonly isQuote: boolean;
  readonly isRetweet: boolean;
  readonly likes: number;
  readonly mediaUrls: readonly string[];
  readonly publishedAt: string;
  readonly replies: number;
  readonly retweets: number;
  readonly sourceUrl: string;
  readonly statusId: string;
}

// --- Public API ---

/**
 * Extract hashtags from tweet text (with # prefix stripped).
 */
export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\w]+/g);
  if (!matches) return [];
  return [...new Set(matches.map((h) => h.slice(1).toLowerCase()))];
}

/**
 * Parse engagement count strings like "42", "1.2K", "3.5M" into numbers.
 */
export function parseEngagement(text: string): number {
  const cleaned = text.trim().replace(/,/g, "");
  if (!cleaned) return 0;

  const match = /^([\d.]+)\s*([KMB])?$/i.exec(cleaned);
  if (!match) return 0;

  const value = parseFloat(match[1]);
  const suffix = (match[2] ?? "").toUpperCase();

  switch (suffix) {
    case "B":
      return Math.round(value * 1_000_000_000);
    case "K":
      return Math.round(value * 1_000);
    case "M":
      return Math.round(value * 1_000_000);
    default:
      return Math.round(value);
  }
}

/**
 * Parse tweets from x.com HTML.
 * Returns an array of ParsedTweet objects extracted from tweet DOM elements.
 */
export function parseTweets(html: string): ParsedTweet[] {
  const $ = cheerio.load(html);
  const tweets: ParsedTweet[] = [];

  $('[data-testid="tweet"]').each((_, el) => {
    const $tweet = $(el);

    // Status ID from permalink
    const statusLink = $tweet.find('a[href*="/status/"]').attr("href") ?? "";
    const statusMatch = /\/status\/(\d+)/.exec(statusLink);
    if (!statusMatch) return; // skip if no status ID (e.g. promoted tweets)
    const statusId = statusMatch[1];

    // Author
    const userLink = $tweet.find('[data-testid="User-Name"] a[role="link"]').first().attr("href") ?? "";
    const authorHandle = userLink.replace(/^\//, "") || "unknown";
    const authorName = $tweet.find('[data-testid="User-Name"]').first().text().split("@")[0].trim();

    // Tweet text
    const fullText = $tweet.find('[data-testid="tweetText"]').first().text().trim();

    // Timestamp
    const timeEl = $tweet.find("time[datetime]").first();
    const publishedAt = timeEl.attr("datetime") ?? new Date().toISOString();

    // Engagement
    const likes = parseEngagement($tweet.find('[data-testid="like"]').text());
    const retweets = parseEngagement($tweet.find('[data-testid="retweet"]').text());
    const replies = parseEngagement($tweet.find('[data-testid="reply"]').text());

    // Retweet / Quote detection
    const socialContext = $tweet.find('[data-testid="socialContext"]').text().toLowerCase();
    const isRetweet = socialContext.includes("reposted");
    const isQuote = $tweet.find('[data-testid="quoteTweet"]').length > 0;

    // Media URLs
    const mediaUrls: string[] = [];
    $tweet.find('[data-testid="tweetPhoto"] img').each((_, img) => {
      const src = $(img).attr("src");
      if (src && !src.includes("emoji")) {
        mediaUrls.push(src);
      }
    });

    // Hashtags from text
    const hashtags = extractHashtags(fullText);

    // Source URL
    const sourceUrl = `https://x.com${statusLink}`;

    tweets.push({
      authorHandle,
      authorName,
      fullText,
      hashtags,
      isQuote,
      isRetweet,
      likes,
      mediaUrls,
      publishedAt,
      replies,
      retweets,
      sourceUrl,
      statusId,
    });
  });

  return tweets;
}
