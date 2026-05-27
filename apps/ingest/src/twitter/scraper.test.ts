import { describe, expect, it } from "vitest";

import { extractHashtags, parseEngagement, parseTweets } from "./scraper.js";

// --- Fixtures ---

const TWEET_HTML = `
<div data-testid="tweet">
  <div data-testid="User-Name">
    <a role="link" href="/TordReklev">Tord Reklev</a>
    <span>@TordReklev</span>
  </div>
  <div data-testid="tweetText">Won my local league challenge with Gardevoir ex! #PokemonTCG #Gardevoir</div>
  <time datetime="2025-05-20T14:30:00.000Z"></time>
  <a href="/TordReklev/status/1234567890">May 20</a>
  <div data-testid="reply">5</div>
  <div data-testid="retweet">12</div>
  <div data-testid="like">89</div>
</div>
`;

const RETWEET_HTML = `
<div data-testid="tweet">
  <div data-testid="socialContext">PlayerX reposted</div>
  <div data-testid="User-Name">
    <a role="link" href="/LimitlessTCG">Limitless TCG</a>
    <span>@LimitlessTCG</span>
  </div>
  <div data-testid="tweetText">New meta snapshot is live!</div>
  <time datetime="2025-05-19T10:00:00.000Z"></time>
  <a href="/LimitlessTCG/status/9876543210">May 19</a>
  <div data-testid="reply">2</div>
  <div data-testid="retweet">45</div>
  <div data-testid="like">200</div>
</div>
`;

const QUOTE_TWEET_HTML = `
<div data-testid="tweet">
  <div data-testid="User-Name">
    <a role="link" href="/andrewmahone">Andrew Mahone</a>
    <span>@andrewmahone</span>
  </div>
  <div data-testid="tweetText">Great analysis here 👀</div>
  <time datetime="2025-05-18T08:00:00.000Z"></time>
  <a href="/andrewmahone/status/1111222233">May 18</a>
  <div data-testid="reply">1</div>
  <div data-testid="retweet">3</div>
  <div data-testid="like">15</div>
  <div data-testid="quoteTweet">
    <div>Quoted content here</div>
  </div>
</div>
`;

const MEDIA_TWEET_HTML = `
<div data-testid="tweet">
  <div data-testid="User-Name">
    <a role="link" href="/PokemonTCG">Pokemon TCG</a>
    <span>@PokemonTCG</span>
  </div>
  <div data-testid="tweetText">Check out these new cards!</div>
  <time datetime="2025-05-17T12:00:00.000Z"></time>
  <a href="/PokemonTCG/status/5555666677">May 17</a>
  <div data-testid="reply">100</div>
  <div data-testid="retweet">1.2K</div>
  <div data-testid="like">5.5K</div>
  <div data-testid="tweetPhoto">
    <img src="https://pbs.twimg.com/media/card1.jpg" />
  </div>
  <div data-testid="tweetPhoto">
    <img src="https://pbs.twimg.com/media/card2.jpg" />
  </div>
</div>
`;

// --- parseTweets ---

describe("parseTweets", () => {
  it("parses a basic tweet", () => {
    const tweets = parseTweets(TWEET_HTML);
    expect(tweets).toHaveLength(1);

    const tweet = tweets[0];
    expect(tweet.statusId).toBe("1234567890");
    expect(tweet.authorHandle).toBe("TordReklev");
    expect(tweet.fullText).toContain("Won my local league challenge");
    expect(tweet.publishedAt).toBe("2025-05-20T14:30:00.000Z");
    expect(tweet.likes).toBe(89);
    expect(tweet.retweets).toBe(12);
    expect(tweet.replies).toBe(5);
    expect(tweet.isRetweet).toBe(false);
    expect(tweet.isQuote).toBe(false);
    expect(tweet.hashtags).toEqual(["pokemontcg", "gardevoir"]);
    expect(tweet.sourceUrl).toBe("https://x.com/TordReklev/status/1234567890");
  });

  it("detects retweets via socialContext", () => {
    const tweets = parseTweets(RETWEET_HTML);
    expect(tweets).toHaveLength(1);
    expect(tweets[0].isRetweet).toBe(true);
    expect(tweets[0].isQuote).toBe(false);
  });

  it("detects quote tweets", () => {
    const tweets = parseTweets(QUOTE_TWEET_HTML);
    expect(tweets).toHaveLength(1);
    expect(tweets[0].isQuote).toBe(true);
    expect(tweets[0].isRetweet).toBe(false);
  });

  it("extracts media URLs", () => {
    const tweets = parseTweets(MEDIA_TWEET_HTML);
    expect(tweets).toHaveLength(1);
    expect(tweets[0].mediaUrls).toEqual([
      "https://pbs.twimg.com/media/card1.jpg",
      "https://pbs.twimg.com/media/card2.jpg",
    ]);
  });

  it("parses K/M engagement numbers", () => {
    const tweets = parseTweets(MEDIA_TWEET_HTML);
    expect(tweets[0].retweets).toBe(1200);
    expect(tweets[0].likes).toBe(5500);
  });

  it("handles multiple tweets in one page", () => {
    const html = TWEET_HTML + RETWEET_HTML + QUOTE_TWEET_HTML;
    const tweets = parseTweets(html);
    expect(tweets).toHaveLength(3);
  });

  it("skips tweets without status links", () => {
    const noStatusHtml = `
      <div data-testid="tweet">
        <div data-testid="User-Name"><a role="link" href="/ad">Ad</a></div>
        <div data-testid="tweetText">Buy this product</div>
      </div>
    `;
    const tweets = parseTweets(noStatusHtml);
    expect(tweets).toHaveLength(0);
  });

  it("returns empty array for no tweets", () => {
    const tweets = parseTweets("<html><body>No tweets here</body></html>");
    expect(tweets).toEqual([]);
  });
});

// --- parseEngagement ---

describe("parseEngagement", () => {
  it("parses plain numbers", () => {
    expect(parseEngagement("42")).toBe(42);
    expect(parseEngagement("0")).toBe(0);
    expect(parseEngagement("999")).toBe(999);
  });

  it("parses K suffix", () => {
    expect(parseEngagement("1.2K")).toBe(1200);
    expect(parseEngagement("15K")).toBe(15000);
    expect(parseEngagement("1.5k")).toBe(1500);
  });

  it("parses M suffix", () => {
    expect(parseEngagement("3.5M")).toBe(3500000);
    expect(parseEngagement("1M")).toBe(1000000);
  });

  it("returns 0 for empty string", () => {
    expect(parseEngagement("")).toBe(0);
    expect(parseEngagement("   ")).toBe(0);
  });

  it("returns 0 for non-numeric text", () => {
    expect(parseEngagement("hello")).toBe(0);
    expect(parseEngagement("likes")).toBe(0);
  });
});

// --- extractHashtags ---

describe("extractHashtags", () => {
  it("extracts hashtags from text", () => {
    expect(extractHashtags("Love #PokemonTCG and #Gardevoir")).toEqual([
      "pokemontcg",
      "gardevoir",
    ]);
  });

  it("deduplicates hashtags (case-insensitive)", () => {
    expect(extractHashtags("#Pokemon #pokemon #POKEMON")).toEqual(["pokemon"]);
  });

  it("returns empty for no hashtags", () => {
    expect(extractHashtags("No tags here")).toEqual([]);
  });

  it("handles hashtags at start and end", () => {
    expect(extractHashtags("#start middle #end")).toEqual(["start", "end"]);
  });
});
