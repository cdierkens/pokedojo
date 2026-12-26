import type { BigQuery } from "@google-cloud/bigquery";
import type { IngestRun } from "@pokedojo/ingest-framework";

import { DiscoverError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryClient } from "../bigquery/client.js";
import type { BigQueryIngest } from "../bigquery/ingest.js";

import { loadExistingRssItemIds, makeRssFeedsSource } from "./rss-feeds-source.js";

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
  appendItems: vi.fn(),
};

const emptyExistingItemIds = () => Effect.succeed(new Map<string, ReadonlySet<string>>());

const existingItemIdsFor = (
  entries: readonly (readonly [string, readonly string[]])[],
) => () =>
  Effect.succeed(
    entries.reduce((map, [contentType, ids]) => {
      map.set(contentType, new Set(ids));
      return map;
    }, new Map<string, ReadonlySet<string>>()),
  );

const makeSource = (
  overrides: Partial<Parameters<typeof makeRssFeedsSource>[0]> = {},
) =>
  makeRssFeedsSource({
    bqIngest: mockBq,
    config,
    existingItemIds: emptyExistingItemIds,
    ...overrides,
  });

const hashUnitId = (id: string) =>
  createHash("sha256").update(id).digest("hex");

const chunkId = (contentType: string, itemIds: readonly string[]) =>
  hashUnitId(itemIds.map((id) => JSON.stringify([contentType, id])).join("|"));

const SINGLE_FEED_CONFIG = {
  feeds: [
    {
      category: "strategy" as const,
      contentType: "article" as const,
      feedKey: "celios-network",
      feedName: "Celio's Network",
      url: "https://celiosnetwork.substack.com/feed",
    },
  ],
};

const PODCAST_FEED_CONFIG = {
  feeds: [
    {
      category: "meta-analysis" as const,
      contentType: "podcast" as const,
      feedKey: "metapod",
      feedName: "Meta Pod",
      url: "https://anchor.fm/s/238c39d0/podcast/rss",
    },
  ],
};

/** A work unit is now a chunk of feed items, written in one batched append. */
function chunkUnit(...items: readonly Record<string, unknown>[]) {
  return { id: "chunk-1", metadata: { items } };
}

function feedXml(guids: readonly string[]): string {
  const items = guids
    .map(
      (guid) => `<item>
      <title>Item ${guid}</title>
      <link>https://example.com/posts/${guid}</link>
      <guid>${guid}</guid>
      <pubDate>Sat, 05 Sep 2026 04:00:00 GMT</pubDate>
      <description><![CDATA[<p>Body for ${guid}.</p>]]></description>
    </item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Test Feed</title>
    ${items}
  </channel>
</rss>`;
}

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

      const source = makeSource();

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(fetchFn).toHaveBeenCalledTimes(2);
      // Items are chunked: both fixtures fit in one batch unit.
      expect(units).toHaveLength(1);
      // Unit id must be a Firestore-safe hash — raw URLs contain "//", which
      // is invalid in Firestore document paths
      expect(units[0].id).toMatch(/^[a-f0-9]{64}$/);
      expect(units[0].metadata).toMatchObject({
        items: [
          expect.objectContaining({ itemId: "https://celiosnetwork.substack.com/p/post-rotation-primer" }),
          expect.objectContaining({ itemId: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294" }),
        ],
      });
    });

    it("emits only new items when existing identities contain older items", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(feedXml(["item-old", "item-new"])),
      }));

      const source = makeSource({
        config: SINGLE_FEED_CONFIG,
        existingItemIds: existingItemIdsFor([["article", ["item-old"]]]),
      });
      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe(chunkId("article", ["item-new"]));
      expect(units[0].metadata).toMatchObject({
        items: [expect.objectContaining({ itemId: "item-new" })],
      });
    });

    it("chunks only new items at 25 per unit", async () => {
      const new25 = Array.from({ length: 25 }, (_, i) => `new-25-${String(i)}`);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(feedXml(["item-old", ...new25])),
      }));
      const source25 = makeSource({
        config: SINGLE_FEED_CONFIG,
        existingItemIds: existingItemIdsFor([["article", ["item-old"]]]),
      });
      const units25 = await Effect.runPromise(source25.discover({ lastRun: null, params: {} }));

      expect(units25).toHaveLength(1);
      expect(units25[0].id).toBe(chunkId("article", new25));
      expect(units25[0].metadata).toMatchObject({
        items: new25.map((itemId) => expect.objectContaining({ itemId })),
      });

      const new26 = Array.from({ length: 26 }, (_, i) => `new-26-${String(i)}`);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(feedXml(["item-old", ...new26])),
      }));
      const source26 = makeSource({
        config: SINGLE_FEED_CONFIG,
        existingItemIds: existingItemIdsFor([["article", ["item-old"]]]),
      });
      const units26 = await Effect.runPromise(source26.discover({ lastRun: null, params: {} }));

      expect(units26).toHaveLength(2);
      expect(units26.map((unit) => {
        const metadata = unit.metadata;
        const items = metadata != null && typeof metadata === "object" && "items" in metadata
          ? metadata.items
          : [];
        return Array.isArray(items) ? items.length : 0;
      })).toEqual([25, 1]);
      expect(units26[0].id).toBe(chunkId("article", new26.slice(0, 25)));
      expect(units26[1].id).toBe(chunkId("article", [new26[25] ?? ""]));
    });

    it("fails closed when existing item lookup fails", async () => {
      const fetchFn = vi.fn();
      vi.stubGlobal("fetch", fetchFn);

      const source = makeSource({
        existingItemIds: () =>
          Effect.fail(
            new DiscoverError({
              cause: new Error("bq down"),
              message: "lookup failed",
              source: "rss-feeds",
            }),
          ),
      });
      const result = await Effect.runPromise(
        Effect.either(source.discover({ lastRun: null, params: {} })),
      );

      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(result.left).toBeInstanceOf(DiscoverError);
        expect(result.left.message).toBe("lookup failed");
        expect(result.left.source).toBe("rss-feeds");
      }
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it("skips a feed that fails to fetch without failing the run", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: () => Promise.resolve(""),
      }));

      const source = makeSource();

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));
      expect(units).toEqual([]);
    });
  });

  describe("loadExistingRssItemIds", () => {
    const row = {
      category: "strategy",
      content_hash: "h1",
      content_type: "article",
      ingested_at: { value: "2026-12-22T00:00:00.000Z" },
      metadata: {},
      published_at: null,
      row_id: "rss:item-old",
      run_id: "run-1",
      source: "rss",
      source_item_id: "item-old",
      tags: [],
      title: "Old Item",
    };

    interface Captured {
      params?: Record<string, unknown>;
      query?: string;
    }

    function clientQuerying(result: Promise<unknown[]>, captured: Captured = {}): BigQueryClient {
      const instance = {
        query: (opts: { params: Record<string, unknown>; query: string }) => {
          captured.params = opts.params;
          captured.query = opts.query;
          return result.then((rows) => [rows]);
        },
      };
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() is used
      return { dataset: "ds", instance: instance as unknown as BigQuery, table: "tbl" };
    }

    it("loads existing rss item ids from latest raw items", async () => {
      const captured: Captured = {};
      const ids = await Effect.runPromise(
        loadExistingRssItemIds(clientQuerying(Promise.resolve([row]), captured)),
      );

      expect(ids.get("article")).toEqual(new Set(["item-old"]));
      expect(ids.has("podcast")).toBe(false);
      expect(captured.params?.ri_sources).toEqual(["rss"]);
      expect(captured.params?.ri_contentTypes).toEqual(["article", "podcast"]);
      expect(captured.params?.limit).toBe(100000);
      const sql = (captured.query ?? "").replace(/\s+/g, " ");
      expect(sql).toContain("source IN UNNEST(@ri_sources)");
      expect(sql).toContain("content_type IN UNNEST(@ri_contentTypes)");
    });

    it("maps read and decode failures to DiscoverError", async () => {
      const readError = await Effect.runPromise(
        Effect.flip(loadExistingRssItemIds(clientQuerying(Promise.reject(new Error("bq down"))))),
      );
      expect(readError).toBeInstanceOf(DiscoverError);
      expect(readError.message).toContain("bq down");
      expect(readError.source).toBe("rss-feeds");

      const decodeError = await Effect.runPromise(
        Effect.flip(
          loadExistingRssItemIds(
            clientQuerying(Promise.resolve([{ ...row, source: "not-a-source" }])),
          ),
        ),
      );
      expect(decodeError).toBeInstanceOf(DiscoverError);
      expect(decodeError.message).toContain("Failed to decode rows");
      expect(decodeError.source).toBe("rss-feeds");
    });

    it("keys existing ids by content type", async () => {
      const ids = await Effect.runPromise(
        loadExistingRssItemIds(
          clientQuerying(
            Promise.resolve([
              { ...row, content_type: "article", source_item_id: "shared-item" },
              { ...row, content_type: "podcast", source_item_id: "shared-item" },
            ]),
          ),
        ),
      );

      expect(ids.get("article")).toEqual(new Set(["shared-item"]));
      expect(ids.get("podcast")).toEqual(new Set(["shared-item"]));
    });

    it("matches the identity written by work rows", async () => {
      const captured: Captured = {};
      const latestRows = config.feeds.map((feed) => ({
        ...row,
        content_type: feed.contentType,
        row_id: `rss:item-${feed.feedKey}`,
        source_item_id: `item-${feed.feedKey}`,
      }));
      const existing = await Effect.runPromise(
        loadExistingRssItemIds(clientQuerying(Promise.resolve(latestRows), captured)),
      );

      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );
      const source = makeSource();
      for (const feed of config.feeds) {
        vi.mocked(mockBq.appendItems).mockClear();
        await Effect.runPromise(
          source.work(
            chunkUnit({
              author: null,
              contentHtml: "<p>Body text for identity check.</p>",
              enclosureUrl: null,
              feedKey: feed.feedKey,
              feedName: feed.feedName,
              itemId: `item-${feed.feedKey}`,
              link: `https://example.com/${feed.feedKey}`,
              publishedAt: "2026-09-02T08:00:00.000Z",
              title: `Post for ${feed.feedKey}`,
            }),
            { runId: "run-identity", source: "rss-feeds" },
          ),
        );
        const write = vi.mocked(mockBq.appendItems).mock.calls[0];
        expect(write).toBeDefined();
        const row = write?.[0][0];
        expect(row).toBeDefined();
        if (!row) continue;
        expect(existing.get(row.content_type)?.has(row.source_item_id)).toBe(true);
        expect(captured.params?.ri_sources).toEqual([row.source]);
        expect(captured.params?.ri_contentTypes).toContain(feed.contentType);
      }
    });

    it("discovers an item already stored under a different content type", async () => {
      const lastRun: IngestRun = {
        completedAt: new Date(),
        errors: [],
        id: "prev-run",
        itemsFailed: 0,
        itemsProcessed: 2,
        source: "rss-feeds",
        startedAt: new Date(),
        status: "completed",
        watermark: {
          processedIds: [
            hashUnitId("shared-item"),
            chunkId("article", ["shared-item"]),
          ],
        },
      };
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(feedXml(["shared-item"])),
      }));

      const source = makeSource({
        config: PODCAST_FEED_CONFIG,
        existingItemIds: () =>
          loadExistingRssItemIds(
            clientQuerying(
              Promise.resolve([{ ...row, content_type: "article", source_item_id: "shared-item" }]),
            ),
          ),
      });
      const units = await Effect.runPromise(source.discover({ lastRun, params: {} }));

      expect(units).toHaveLength(1);
      const podcastUnitId = chunkId("podcast", ["shared-item"]);
      expect(units[0].id).toBe(podcastUnitId);
      expect(units[0].id).not.toBe(hashUnitId("shared-item"));
      expect(units[0].id).not.toBe(chunkId("article", ["shared-item"]));
      expect(units[0].metadata).toMatchObject({
        items: [expect.objectContaining({ itemId: "shared-item" })],
      });
      const metadata = units[0].metadata;
      const items = metadata != null && typeof metadata === "object" && "items" in metadata && Array.isArray(metadata.items)
        ? metadata.items
        : [];
      const item: unknown = items[0];
      expect(item != null && typeof item === "object" && "contentType" in item).toBe(false);
    });

    it("skips an item already stored as a podcast", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(feedXml(["item-old", "item-new"])),
      }));

      const source = makeSource({
        config: PODCAST_FEED_CONFIG,
        existingItemIds: existingItemIdsFor([["podcast", ["item-old"]]]),
      });
      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe(chunkId("podcast", ["item-new"]));
      expect(units[0].metadata).toMatchObject({
        items: [expect.objectContaining({ itemId: "item-new" })],
      });
    });
  });

  describe("work", () => {
    it("writes a substack article row with body text", async () => {
      vi.mocked(mockBq.appendItems).mockReturnValue(Effect.succeed({ appendedCount: 1, collapsedCount: 0 }));

      const source = makeSource();

      const result = await Effect.runPromise(
        source.work(
          chunkUnit({
            author: "Luke Morsa",
            contentHtml: "<p>Rotation changes the format.</p>",
            enclosureUrl: null,
            feedKey: "celios-network",
            feedName: "Celio's Network",
            itemId: "https://celiosnetwork.substack.com/p/post-rotation-primer",
            link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
            publishedAt: "2026-09-05T04:00:00.000Z",
            title: "Post Rotation Primer",
          }),
          { runId: "run-1", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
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
      vi.mocked(mockBq.appendItems).mockReturnValue(Effect.succeed({ appendedCount: 1, collapsedCount: 0 }));

      const source = makeSource();

      const result = await Effect.runPromise(
        source.work(
          chunkUnit({
            author: null,
            contentHtml: "<p>This week we break down Worlds.</p>",
            enclosureUrl: "https://anchor.fm/s/238c39d0/podcast/play/audio.mp3",
            feedKey: "metapod",
            feedName: "Meta Pod",
            itemId: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
            link: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
            publishedAt: "2026-09-02T08:00:00.000Z",
            title: "Worlds of Doom",
          }),
          { runId: "run-2", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
      expect(row.content_type).toBe("podcast");
      expect(row.category).toBe("meta-analysis");
      expect(row.source_item_id).toBe("https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.enclosure_url).toBe("https://anchor.fm/s/238c39d0/podcast/play/audio.mp3");
    });

    it("writes a whole chunk in ONE batched appendItems call", async () => {
      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 2, collapsedCount: 0 }),
      );

      const source = makeSource();

      const result = await Effect.runPromise(
        source.work(
          chunkUnit(
            {
              author: "Luke Morsa",
              contentHtml: "<p>Rotation changes the format.</p>",
              enclosureUrl: null,
              feedKey: "celios-network",
              feedName: "Celio's Network",
              itemId: "item-a",
              link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
              publishedAt: "2026-09-05T04:00:00.000Z",
              title: "Post Rotation Primer",
            },
            {
              author: null,
              contentHtml: "<p>This week we break down Worlds.</p>",
              enclosureUrl: "https://anchor.fm/s/238c39d0/podcast/play/audio.mp3",
              feedKey: "metapod",
              feedName: "Meta Pod",
              itemId: "item-b",
              link: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
              publishedAt: "2026-09-02T08:00:00.000Z",
              title: "Worlds of Doom",
            },
          ),
          { runId: "run-batch", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(2);
      // One append for the chunk, not one per feed item.
      expect(mockBq.appendItems).toHaveBeenCalledOnce();
      const [rows] = vi.mocked(mockBq.appendItems).mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(rows.map((r: { source_item_id: string }) => r.source_item_id)).toEqual(["item-a", "item-b"]);
      expect(rows.map((r: { row_id: string }) => r.row_id)).toEqual(["rss:item-a", "rss:item-b"]);
      // Each item keeps its own feed's category/content_type.
      expect(rows.map((r: { content_type: string }) => r.content_type)).toEqual(["article", "podcast"]);
    });
  });
});