import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeRssFeedsSource } from "./rss-feeds-source.js";

const SUBSTACK_XML = `<?xml version="1.0" encoding="UTF-8"?>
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
  </channel>
</rss>`;

const PODCAST_XML = `<?xml version="1.0" encoding="UTF-8"?>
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

const config = {
  feeds: [
    {
      category: "strategy" as const,
      contentType: "article" as const,
      feedKey: "celios-network",
      feedName: "Celio's Network",
      url: "https://celiosnetwork.substack.com/feed",
    },
    {
      category: "meta-analysis" as const,
      contentType: "podcast" as const,
      feedKey: "metapod",
      feedName: "Meta Pod",
      url: "https://anchor.fm/s/238c39d0/podcast/rss",
    },
  ],
};

const mockBq: BigQueryIngest = {
  loadItems: vi.fn(),
  mergeItems: vi.fn(),
};

describe("rss-feeds-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("discover", () => {
    it("fetches each feed and returns parsed items", async () => {
      const fetchFn = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(SUBSTACK_XML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(PODCAST_XML) });
      vi.stubGlobal("fetch", fetchFn);

      const source = makeRssFeedsSource({ bqIngest: mockBq, config });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(units).toHaveLength(2);
      // Unit id must be a Firestore-safe hash — raw URLs contain "//", which
      // is invalid in Firestore document paths
      expect(units[0].id).toMatch(/^[a-f0-9]{64}$/);
      expect(units[0].metadata).toMatchObject({
        itemId: "https://celiosnetwork.substack.com/p/post-rotation-primer",
      });
    });

    it("skips a feed that fails to fetch without failing the run", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: () => Promise.resolve(""),
      }));

      const source = makeRssFeedsSource({ bqIngest: mockBq, config });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));
      expect(units).toEqual([]);
    });
  });

  describe("work", () => {
    it("writes a substack article row with body text", async () => {
      vi.mocked(mockBq.mergeItems).mockReturnValue(Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 }));

      const source = makeRssFeedsSource({ bqIngest: mockBq, config });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "https://celiosnetwork.substack.com/p/post-rotation-primer",
            metadata: {
              author: "Luke Morsa",
              contentHtml: "<p>Rotation changes the format.</p>",
              enclosureUrl: null,
              feedKey: "celios-network",
              feedName: "Celio's Network",
              itemId: "https://celiosnetwork.substack.com/p/post-rotation-primer",
              link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
              publishedAt: "2026-09-05T04:00:00.000Z",
              title: "Post Rotation Primer",
            },
          },
          { runId: "run-1", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.mergeItems).mock.calls[0][0][0];
      expect(row.source).toBe("rss");
      expect(row.content_type).toBe("article");
      expect(row.category).toBe("strategy");
      expect(row.row_id).toBe("rss:https://celiosnetwork.substack.com/p/post-rotation-primer");
      expect(row.source_item_id).toBe("https://celiosnetwork.substack.com/p/post-rotation-primer");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.body_text).toBe("Rotation changes the format.");
      expect(meta.feed_key).toBe("celios-network");
      expect(meta.source_url).toBe("https://celiosnetwork.substack.com/p/post-rotation-primer");
    });

    it("writes a podcast row with enclosure url", async () => {
      vi.mocked(mockBq.mergeItems).mockReturnValue(Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 }));

      const source = makeRssFeedsSource({ bqIngest: mockBq, config });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
            metadata: {
              author: null,
              contentHtml: "<p>This week we break down Worlds.</p>",
              enclosureUrl: "https://anchor.fm/s/238c39d0/podcast/play/audio.mp3",
              feedKey: "metapod",
              feedName: "Meta Pod",
              itemId: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
              link: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
              publishedAt: "2026-09-02T08:00:00.000Z",
              title: "Worlds of Doom",
            },
          },
          { runId: "run-2", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.mergeItems).mock.calls[0][0][0];
      expect(row.content_type).toBe("podcast");
      expect(row.category).toBe("meta-analysis");
      expect(row.source_item_id).toBe("https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.enclosure_url).toBe("https://anchor.fm/s/238c39d0/podcast/play/audio.mp3");
    });
  });
});
