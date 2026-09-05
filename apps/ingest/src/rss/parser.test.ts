import { describe, expect, it } from "vitest";

import { parseRssFeed } from "./parser.js";

const SUBSTACK_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Celio's Network</title>
    <item>
      <title><![CDATA[Post Rotation Primer]]></title>
      <link>https://celiosnetwork.substack.com/p/post-rotation-primer</link>
      <guid>https://celiosnetwork.substack.com/p/post-rotation-primer</guid>
      <pubDate>Sat, 05 Sep 2026 04:00:00 GMT</pubDate>
      <dc:creator><![CDATA[Luke Morsa]]></dc:creator>
      <content:encoded><![CDATA[<p>Rotation changes the format.</p>]]></content:encoded>
    </item>
    <item>
      <title>Orlando Tier List</title>
      <link>https://celiosnetwork.substack.com/p/orlando-tier-list</link>
      <guid>https://celiosnetwork.substack.com/p/orlando-tier-list</guid>
      <pubDate>Mon, 01 Jun 2026 12:00:00 GMT</pubDate>
      <description><![CDATA[The meta as of Orlando.]]></description>
    </item>
  </channel>
</rss>`;

const PODCAST_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Meta Pod</title>
    <item>
      <title>Worlds of Doom</title>
      <link>https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294</link>
      <guid>https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294</guid>
      <pubDate>Wed, 02 Sep 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[<p>This week we break down Worlds.</p>]]></description>
      <enclosure url="https://anchor.fm/s/238c39d0/podcast/play/audio.mp3" type="audio/mpeg" length="12345"/>
    </item>
  </channel>
</rss>`;

describe("parseRssFeed", () => {
  it("parses substack-style items with content:encoded bodies", () => {
    const items = parseRssFeed(SUBSTACK_FEED);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      author: "Luke Morsa",
      contentHtml: "<p>Rotation changes the format.</p>",
      guid: "https://celiosnetwork.substack.com/p/post-rotation-primer",
      link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
      publishedAt: "2026-09-05T04:00:00.000Z",
      title: "Post Rotation Primer",
    });
  });

  it("falls back to description when content:encoded is absent", () => {
    const items = parseRssFeed(SUBSTACK_FEED);
    expect(items[1].contentHtml).toBe("The meta as of Orlando.");
  });

  it("extracts the enclosure URL for podcast episodes", () => {
    const items = parseRssFeed(PODCAST_FEED);
    expect(items).toHaveLength(1);
    expect(items[0].enclosureUrl).toBe("https://anchor.fm/s/238c39d0/podcast/play/audio.mp3");
    expect(items[0].contentHtml).toBe("<p>This week we break down Worlds.</p>");
  });

  it("deduplicates items with the same guid", () => {
    const items = parseRssFeed(`${SUBSTACK_FEED}\n${SUBSTACK_FEED}`);
    expect(items).toHaveLength(2);
  });

  it("returns an empty array for XML without items", () => {
    expect(parseRssFeed("<rss><channel><title>x</title></channel></rss>")).toEqual([]);
  });

  it("returns null publishedAt for an unparseable date and still parses the rest", () => {
    const items = parseRssFeed(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Broken Date</title>
      <link>https://example.com/broken</link>
      <guid>https://example.com/broken</guid>
      <pubDate>not a date</pubDate>
      <description>Body</description>
    </item>
    <item>
      <title>Good Item</title>
      <link>https://example.com/good</link>
      <guid>https://example.com/good</guid>
      <pubDate>Wed, 02 Sep 2026 08:00:00 GMT</pubDate>
      <description>Body</description>
    </item>
  </channel>
</rss>`);
    expect(items).toHaveLength(2);
    expect(items[0].publishedAt).toBeNull();
    expect(items[1].publishedAt).toBe("2026-09-02T08:00:00.000Z");
  });
});
