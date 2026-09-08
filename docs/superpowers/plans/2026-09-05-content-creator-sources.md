# Content Creator Ingest Sources — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `youtube-creators` (channel-scoped) and `rss-feeds` (Substack + podcasts) ingest sources, plus expanded `youtube-community` queries and their queue/scheduler/docs wiring.

**Architecture:** Two new sources implement the `Source` interface from `@pokedojo/ingest-framework`, both wrapped in `createWatermarkedSource` (auto-dedup by unit id). `youtube-creators` resolves each channel's uploads playlist via a new `YouTubeApiClient.getChannelUploadsPlaylistByHandle` method (1-unit `channels` endpoint), then reuses the existing transcript + BQ path with `content_type: "community_video"`. `rss-feeds` fetches plain RSS/Atom (native fetch + cheerio) and writes per-feed rows with `source: "rss"`. Both are registered in `main.ts`, mapped to queues in `cloud-dispatcher.ts`, and scheduled in `infra/ingest.ts` (Pulumi only — deploy via CI).

**Tech Stack:** Effect 3.21.2, Effect Schema, cheerio, TypeScript 5.9.3, vitest, Pulumi GCP.

**Worktree:** `.worktrees/feat-content-creator-sources`, branch `feat/content-creator-sources`.

**Spec:** `docs/specs/2026-09-05-content-creator-sources.md` (in the primary checkout — this plan is self-contained, read it only for rationale).

---

## File Structure

| File | Responsibility |
|------|----------------|
| `apps/ingest/src/bigquery/schema.ts` | Add `"rss"` to `SourceLiteral`, `"podcast"` to `ContentTypeLiteral`, `"rss"` mappings in `fromBqSource` + `LEGACY_SOURCE_LABELS` |
| `apps/ingest/src/adapters/newsletter-item.ts` | Add `"rss"` to `NewsletterItem` source literal |
| `apps/ingest/src/youtube/api-client.ts` | New `getChannelUploadsPlaylistByHandle(handle)` client method |
| `apps/ingest/src/youtube/api-client.test.ts` | Tests for the new method |
| `apps/ingest/src/rss/parser.ts` | Pure RSS/Atom → `RssItem[]` parser (cheerio xmlMode) |
| `apps/ingest/src/rss/parser.test.ts` | Parser tests |
| `apps/ingest/src/sources/youtube-creators-source.ts` | Channel-scoped YouTube source |
| `apps/ingest/src/sources/youtube-creators-source.test.ts` | Source tests |
| `apps/ingest/src/sources/rss-feeds-source.ts` | Generic RSS source |
| `apps/ingest/src/sources/rss-feeds-source.test.ts` | Source tests |
| `apps/ingest/src/main.ts` | Register both sources, expand queries, add `QUEUE_RSS` to env loop |
| `apps/ingest/src/services/cloud-dispatcher.ts` | Queue mappings for both sources |
| `infra/ingest.ts` | `QUEUE_RSS` queue, `QUEUE_RSS` env, 2 scheduler jobs |
| `docs/agents/data-sources.md` | Registered Sources table + stale `r/PTCG` fix |

---

### Task 1: BQ schema literal additions

**Files:**
- Modify: `apps/ingest/src/bigquery/schema.ts`
- Modify: `apps/ingest/src/adapters/newsletter-item.ts`

Not TDD — this is type-level evolution; the compiler is the test. `fromBqSource` and `LEGACY_SOURCE_LABELS` are exhaustive `Record<RawItemRow["source"], …>` and will fail typecheck until updated, which is the verification.

- [ ] **Step 1: Add `"rss"` to `SourceLiteral`** in `apps/ingest/src/bigquery/schema.ts`

In `SourceLiteral` (line 26-38), insert after `"reddit",`:

```typescript
  "reddit",
  "rss",
  "tcgdex",
```

- [ ] **Step 2: Add `"podcast"` to `ContentTypeLiteral`** (line 53-67)

After `"post",` insert `"podcast",`:

```typescript
  "post",
  "podcast",
  "rules_document",
```

- [ ] **Step 3: Add `"rss"` to the newsletter source literal** in `apps/ingest/src/adapters/newsletter-item.ts` (line 28-38)

After `"reddit",` insert `"rss",`:

```typescript
    "pokemon.com",
    "reddit",
    "rss",
    "tcgplayer",
```

- [ ] **Step 4: Add the `fromBqSource` + `LEGACY_SOURCE_LABELS` mappings** in `apps/ingest/src/bigquery/schema.ts`

In `fromBqSource` mapping (line 190-202), after `"reddit": "reddit",` insert:

```typescript
    "rss": "rss",
```

In `LEGACY_SOURCE_LABELS` (line 255-267), after `"reddit": "r/pkmntcg",` insert:

```typescript
    "rss": "RSS",
```

- [ ] **Step 5: Verify**

Run: `pnpm --filter @pokedojo/ingest typecheck`
Expected: PASS (no errors). If typecheck reports another exhaustive `Record` over the source literal, add `"rss"` to it the same way.

Run: `pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/ingest/src/bigquery/schema.ts apps/ingest/src/adapters/newsletter-item.ts
git commit -m "feat(ingest): extend BQ schema literals for rss source and podcast content type"
```

---

### Task 2: `getChannelUploadsPlaylistByHandle` on the YouTube client (TDD)

**Files:**
- Modify: `apps/ingest/src/youtube/api-client.test.ts`
- Modify: `apps/ingest/src/youtube/api-client.ts`

- [ ] **Step 1: Write the failing test**

Add a `describe("getChannelUploadsPlaylistByHandle", …)` block inside the existing top-level `describe("YouTubeApiClient", …)` in `apps/ingest/src/youtube/api-client.test.ts`, after the `getVideoDetails` block:

```typescript
  describe("getChannelUploadsPlaylistByHandle", () => {
    it("returns the uploads playlist id for a channel handle", async () => {
      const fetchFn = vi.fn().mockResolvedValue({
        json: () => Promise.resolve({
          items: [
            {
              contentDetails: {
                relatedPlaylists: { uploads: "UUazul" },
              },
            },
          ],
        }),
        ok: true,
      });
      vi.stubGlobal("fetch", fetchFn);

      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(
        client.getChannelUploadsPlaylistByHandle("@AzulGG"),
      );

      expect(result).toBe("UUazul");

      const fetchCall = fetchFn.mock.calls[0][0];
      expect(fetchCall).toContain("forHandle=%40AzulGG");
      expect(fetchCall).toContain("part=contentDetails");

      vi.unstubAllGlobals();
    });

    it("fails when the channel has no uploads playlist", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        json: () => Promise.resolve({ items: [] }),
        ok: true,
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const exit = await Effect.runPromiseExit(
        client.getChannelUploadsPlaylistByHandle("@Nobody"),
      );

      expect(exit._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });

    it("fails on HTTP error", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve("Quota exceeded"),
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const exit = await Effect.runPromiseExit(
        client.getChannelUploadsPlaylistByHandle("@AzulGG"),
      );

      expect(exit._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/youtube/api-client.test.ts`
Expected: FAIL — `TypeError: client.getChannelUploadsPlaylistByHandle is not a function` (or a TS error in editor; vitest transpiles without type-checking so it fails at runtime).

- [ ] **Step 3: Add the method to the interface** in `apps/ingest/src/youtube/api-client.ts`

In `YouTubeApiClient` (line 57-71), after `searchVideos`, add:

```typescript
  readonly getChannelUploadsPlaylistByHandle: (
    handle: string,
  ) => Effect.Effect<string, YouTubeApiError>;
```

- [ ] **Step 4: Implement the factory method** in `apps/ingest/src/youtube/api-client.ts`

In the returned object literal (after the `searchVideos` method, line 250), add:

```typescript
    getChannelUploadsPlaylistByHandle: (handle) =>
      Effect.gen(function* () {
        const data = yield* request("channels", {
          forHandle: handle,
          part: "contentDetails",
        });
        const first = arr(data, "items")[0];
        const uploads = str(prop(first, "contentDetails", "relatedPlaylists"), "uploads");
        if (!uploads) {
          return yield* Effect.fail(
            new YouTubeApiError(`No uploads playlist found for channel ${handle}`),
          );
        }
        return uploads;
      }),
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/youtube/api-client.test.ts`
Expected: PASS (all existing + 3 new tests).

- [ ] **Step 6: Verify + commit**

Run: `pnpm --filter @pokedojo/ingest typecheck && pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

```bash
git add apps/ingest/src/youtube/api-client.ts apps/ingest/src/youtube/api-client.test.ts
git commit -m "feat(ingest): add getChannelUploadsPlaylistByHandle to YouTube client"
```

---

### Task 3: RSS parser (TDD)

**Files:**
- Create: `apps/ingest/src/rss/parser.test.ts`
- Create: `apps/ingest/src/rss/parser.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/ingest/src/rss/parser.test.ts`:

```typescript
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
      title: "Post Rotation Primer",
      link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
      guid: "https://celiosnetwork.substack.com/p/post-rotation-primer",
      author: "Luke Morsa",
      contentHtml: "<p>Rotation changes the format.</p>",
      publishedAt: "2026-09-05T04:00:00.000Z",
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/rss/parser.test.ts`
Expected: FAIL — module `./parser.js` not found.

- [ ] **Step 3: Write the minimal implementation**

Create `apps/ingest/src/rss/parser.ts`:

```typescript
/**
 * Generic RSS/Atom parser — turns feed XML into normalized items.
 * Handles both Substack-style feeds (content:encoded full bodies) and
 * podcast feeds (description show notes + enclosure URL).
 */
import * as cheerio from "cheerio";

export interface RssItem {
  readonly author: string | null;
  readonly contentHtml: string | null;
  readonly enclosureUrl: string | null;
  readonly guid: string | null;
  readonly link: string;
  readonly publishedAt: string | null;
  readonly title: string;
}

export function parseRssFeed(xml: string): readonly RssItem[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: RssItem[] = [];
  const seen = new Set<string>();

  $("item").each((_, el) => {
    const $item = $(el);
    const title = $item.find("title").first().text().trim();
    const link = $item.find("link").first().text().trim();
    if (!title || !link) return;

    const guid = $item.find("guid").first().text().trim() || null;
    const id = guid ?? link;
    if (seen.has(id)) return;
    seen.add(id);

    const pubDateRaw = $item.find("pubDate").first().text().trim();
    const author = $item.find("dc\\:creator, author").first().text().trim() || null;
    const contentHtml =
      $item.find("content\\:encoded").first().text() ||
      $item.find("description").first().text() ||
      null;
    const enclosureUrl = $item.find("enclosure").attr("url") ?? null;

    items.push({
      author,
      contentHtml,
      enclosureUrl,
      guid,
      link,
      publishedAt: pubDateRaw ? new Date(pubDateRaw).toISOString() : null,
      title,
    });
  });

  return items;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/rss/parser.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Verify + commit**

Run: `pnpm --filter @pokedojo/ingest typecheck && pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

```bash
git add apps/ingest/src/rss/parser.ts apps/ingest/src/rss/parser.test.ts
git commit -m "feat(ingest): add generic RSS/Atom parser"
```

---

### Task 4: `youtube-creators-source` (TDD)

**Files:**
- Create: `apps/ingest/src/sources/youtube-creators-source.test.ts`
- Create: `apps/ingest/src/sources/youtube-creators-source.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/ingest/src/sources/youtube-creators-source.test.ts`:

```typescript
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { TranscriptService } from "../youtube/index.js";
import type { YouTubeApiClient } from "../youtube/index.js";

import { makeYouTubeCreatorsSource } from "./youtube-creators-source.js";

const mockYouTube: YouTubeApiClient = {
  getChannelUploadsPlaylistByHandle: vi.fn(),
  getPlaylistItems: vi.fn(),
  getVideoDetails: vi.fn(),
  searchVideos: vi.fn(),
};

const mockTranscript: TranscriptService = {
  getTranscript: vi.fn(),
};

const mockBq: BigQueryIngest = {
  loadItems: vi.fn(),
  mergeItems: vi.fn(),
};

const config = {
  channels: [
    { handle: "@AzulGG", title: "AzulGG" },
    { handle: "@OmniPoke", title: "OmniPoke" },
  ],
};

describe("youtube-creators-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("discover", () => {
    it("resolves each channel's uploads playlist and returns uploads", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)
        .mockReturnValueOnce(Effect.succeed("UUazul"))
        .mockReturnValueOnce(Effect.succeed("UUomni"));

      vi.mocked(mockYouTube.getPlaylistItems)
        .mockReturnValueOnce(
          Effect.succeed({
            items: [{
              channelId: "UCAzul",
              channelTitle: "AzulGG",
              description: "",
              publishedAt: "2026-09-01T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/t1.jpg",
              title: "PTCGL League Cup Run",
              videoId: "azul1",
            }],
            nextPageToken: null,
            totalResults: 1,
          }),
        )
        .mockReturnValueOnce(
          Effect.succeed({
            items: [{
              channelId: "UCOmni",
              channelTitle: "OmniPoke",
              description: "",
              publishedAt: "2026-09-02T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/t2.jpg",
              title: "Top 10 Decks from Chaos Rising",
              videoId: "omni1",
            }],
            nextPageToken: null,
            totalResults: 1,
          }),
        );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledWith("@AzulGG");
      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledWith("@OmniPoke");
      expect(units.map((u) => u.id)).toEqual(["azul1", "omni1"]);
    });

    it("deduplicates the same video across channels", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle).mockReturnValue(Effect.succeed("UUazul"));
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [{
            channelId: "UCAzul",
            channelTitle: "AzulGG",
            description: "",
            publishedAt: "2026-09-01T12:00:00Z",
            thumbnailUrl: "",
            title: "Collab Video",
            videoId: "dup1",
          }],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));
      expect(units).toHaveLength(1);
    });
  });

  describe("work", () => {
    it("fetches details + transcript and writes a community_video row", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([{
          channelId: "UCAzul",
          channelTitle: "AzulGG",
          commentCount: 10,
          description: "",
          durationIso: "PT12M45S",
          likeCount: 400,
          publishedAt: "2026-09-01T12:00:00Z",
          tags: ["pokemon", "tcg"],
          thumbnailUrl: "https://img.youtube.com/t1.jpg",
          title: "PTCGL League Cup Run",
          videoId: "azul1",
          viewCount: 30000,
        }]),
      );
      vi.mocked(mockTranscript.getTranscript).mockReturnValue(Effect.succeed("Turn one, I draw into..."));
      vi.mocked(mockBq.loadItems).mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 }));

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "azul1",
            metadata: {
              channelId: "UCAzul",
              channelTitle: "AzulGG",
              publishedAt: "2026-09-01T12:00:00Z",
              title: "PTCGL League Cup Run",
            },
          },
          { runId: "run-42", source: "youtube-creators" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.loadItems).mock.calls[0][0][0];
      expect(row.content_type).toBe("community_video");
      expect(row.source).toBe("youtube");
      expect(row.category).toBe("video");
      expect(row.row_id).toBe("youtube:creator:azul1:run-42");
      expect(row.tags).toEqual(["azulgg"]);

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBe("Turn one, I draw into...");
      expect(meta.duration_seconds).toBe(765);
    });

    it("skips off-topic videos without writing", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([{
          channelId: "UCAzul",
          channelTitle: "AzulGG",
          commentCount: 0,
          description: "",
          durationIso: "PT10M",
          likeCount: 0,
          publishedAt: "2026-09-01T12:00:00Z",
          tags: [],
          thumbnailUrl: "",
          title: "Pokémon Pocket Meta Tier List",
          videoId: "off1",
          viewCount: 0,
        }]),
      );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work({ id: "off1" }, { runId: "run-43", source: "youtube-creators" }),
      );

      expect(result.rowsWritten).toBe(0);
      expect(vi.mocked(mockBq.loadItems)).not.toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-creators-source.test.ts`
Expected: FAIL — module `./youtube-creators-source.js` not found.

- [ ] **Step 3: Write the minimal implementation**

Create `apps/ingest/src/sources/youtube-creators-source.ts`:

```typescript
/**
 * youtube-creators source — channel-scoped discovery of uploads from a fixed
 * list of competitive Pokémon TCG creators (AzulGG, OmniPoke, Tricky Gym, …).
 *
 * Destination: BQ (source='youtube', category='video', content_type='community_video')
 * Scheduler:   pokedojo-youtube-creators-daily
 * Discovery:   Resolves each channel's uploads playlist via the channels
 *              endpoint (forHandle), then paginates playlist items.
 * Work:        Fetches video details + transcript, writes to BQ via loadItems.
 */
import type {
  Source,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { TranscriptService, YouTubeApiClient } from "../youtube/index.js";

import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";

// --- Config ---

export interface YouTubeCreatorsConfig {
  /** Channel handles (with `@`) + display titles */
  readonly channels: readonly { readonly handle: string; readonly title: string }[];
  /** Playlist pages scanned per channel per run (default 3) */
  readonly maxPagesPerChannel?: number;
}

// --- Constants ---

const DEFAULT_MAX_PAGES = 3;

// --- Helpers ---

/** Parse ISO 8601 duration (PT1H2M3S) to seconds */
function parseDuration(iso: string): number {
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso);
  if (!match) return 0;
  const hours = parseInt(match[1] ?? "0", 10);
  const minutes = parseInt(match[2] ?? "0", 10);
  const seconds = parseInt(match[3] ?? "0", 10);
  return hours * 3600 + minutes * 60 + seconds;
}

/** Slugify a string for tags */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// --- Factory ---

export const makeYouTubeCreatorsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeCreatorsConfig;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
        const maxPages = deps.config.maxPagesPerChannel ?? DEFAULT_MAX_PAGES;
        const seenIds = new Set<string>();
        const allUnits: WorkUnit[] = [];

        for (const channel of deps.config.channels) {
          const playlistId = yield* Effect.mapError(
            deps.youtube.getChannelUploadsPlaylistByHandle(channel.handle),
            (e) =>
              new DiscoverError({
                cause: e,
                message: `Failed to resolve uploads playlist for ${channel.handle}: ${e.message}`,
                source: "youtube-creators",
              }),
          );

          let pageToken: string | undefined;
          let pages = 0;
          do {
            const page = yield* Effect.mapError(
              deps.youtube.getPlaylistItems(playlistId, pageToken),
              (e) =>
                new DiscoverError({
                  cause: e,
                  message: `Failed to fetch playlist for ${channel.handle}: ${e.message}`,
                  source: "youtube-creators",
                }),
            );

            for (const item of page.items) {
              if (seenIds.has(item.videoId)) continue;
              seenIds.add(item.videoId);
              allUnits.push({
                id: item.videoId,
                metadata: {
                  channelId: item.channelId,
                  channelTitle: item.channelTitle,
                  publishedAt: item.publishedAt,
                  title: item.title,
                },
              });
            }

            pageToken = page.nextPageToken ?? undefined;
            pages++;
          } while (pageToken && pages < maxPages);
        }

        return allUnits;
      }),

    displayName: "YouTube",
    name: "youtube-creators",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const meta =
          unit.metadata != null && typeof unit.metadata === "object"
            ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
            : {};

        const videoId = unit.id;

        // 1. Fetch video details
        const details = yield* Effect.mapError(
          deps.youtube.getVideoDetails([videoId]),
          (e) => new WorkError(`Failed to get video details for ${videoId}: ${e.message}`, e),
        );
        const video = details[0];
        if (!video) {
          return yield* Effect.fail(new WorkError(`No video details returned for ${videoId}`));
        }

        // 2. Topic filter — skip off-topic content
        const topicCheck = isOnTopic(video.title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic video: "${video.title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        // 3. Fetch transcript
        const transcript = yield* Effect.mapError(
          deps.transcript.getTranscript(videoId),
          (e) => new WorkError(`Transcript fetch failed for ${videoId}: ${e.message}`, e),
        );

        // 4. Build metadata + row
        const now = new Date().toISOString();
        const creatorMetadata = {
          channel_id: video.channelId,
          channel_name: video.channelTitle,
          comment_count: video.commentCount,
          duration_seconds: parseDuration(video.durationIso),
          like_count: video.likeCount,
          thumbnail_url: video.thumbnailUrl,
          transcript_text: transcript,
          video_id: videoId,
          view_count: video.viewCount,
        };

        const hash = stableContentHash(creatorMetadata);

        const row: RawItemRow = {
          category: "video",
          content_hash: hash,
          content_type: "community_video",
          ingested_at: now,
          metadata: creatorMetadata,
          published_at: video.publishedAt,
          row_id: `youtube:creator:${videoId}:${ctx.runId}`,
          run_id: ctx.runId,
          source: "youtube",
          source_item_id: videoId,
          tags: [slugify(video.channelTitle)],
          title: video.title,
        };

        // 5. Write to BQ
        const result = yield* Effect.mapError(
          deps.bqIngest.loadItems([row], ctx.runId),
          (e) => new WorkError(`BQ write failed for creator video ${videoId}: ${String(e)}`, e),
        );

        return { rowsWritten: result.insertedCount };
      }),
  });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/sources/youtube-creators-source.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Verify + commit**

Run: `pnpm --filter @pokedojo/ingest typecheck && pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

```bash
git add apps/ingest/src/sources/youtube-creators-source.ts apps/ingest/src/sources/youtube-creators-source.test.ts
git commit -m "feat(ingest): add channel-scoped youtube-creators source"
```

---

### Task 5: `rss-feeds-source` (TDD)

**Files:**
- Create: `apps/ingest/src/sources/rss-feeds-source.test.ts`
- Create: `apps/ingest/src/sources/rss-feeds-source.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/ingest/src/sources/rss-feeds-source.test.ts`:

```typescript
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
      feedKey: "celios-network",
      feedName: "Celio's Network",
      url: "https://celiosnetwork.substack.com/feed",
      category: "strategy" as const,
      contentType: "article" as const,
    },
    {
      feedKey: "metapod",
      feedName: "Meta Pod",
      url: "https://anchor.fm/s/238c39d0/podcast/rss",
      category: "meta-analysis" as const,
      contentType: "podcast" as const,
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
      expect(units[0].id).toBe("https://celiosnetwork.substack.com/p/post-rotation-primer");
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
      vi.mocked(mockBq.loadItems).mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 }));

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
              link: "https://celiosnetwork.substack.com/p/post-rotation-primer",
              publishedAt: "2026-09-05T04:00:00.000Z",
              title: "Post Rotation Primer",
            },
          },
          { runId: "run-1", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.loadItems).mock.calls[0][0][0];
      expect(row.source).toBe("rss");
      expect(row.content_type).toBe("article");
      expect(row.category).toBe("strategy");
      expect(row.row_id).toBe("rss:https://celiosnetwork.substack.com/p/post-rotation-primer:run-1");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.body_text).toBe("Rotation changes the format.");
      expect(meta.feed_key).toBe("celios-network");
      expect(meta.source_url).toBe("https://celiosnetwork.substack.com/p/post-rotation-primer");
    });

    it("writes a podcast row with enclosure url", async () => {
      vi.mocked(mockBq.loadItems).mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 }));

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
              link: "https://podcasters.spotify.com/pod/show/metapodtcg/episodes/294",
              publishedAt: "2026-09-02T08:00:00.000Z",
              title: "Worlds of Doom",
            },
          },
          { runId: "run-2", source: "rss-feeds" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.loadItems).mock.calls[0][0][0];
      expect(row.content_type).toBe("podcast");
      expect(row.category).toBe("meta-analysis");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.enclosure_url).toBe("https://anchor.fm/s/238c39d0/podcast/play/audio.mp3");
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`
Expected: FAIL — module `./rss-feeds-source.js` not found.

- [ ] **Step 3: Write the minimal implementation**

Create `apps/ingest/src/sources/rss-feeds-source.ts`:

```typescript
/**
 * rss-feeds source — generic RSS/Atom ingestion for a configured feed list.
 * Covers Substack strategy articles (full body via content:encoded) and
 * competitive meta podcasts (show notes + enclosure URL). Per-feed identity
 * is stored in metadata; all rows share BQ source='rss'.
 *
 * Destination: BQ (source='rss', category/content_type per feed config)
 * Scheduler:   pokedojo-rss-feeds-daily
 * Discovery:   Plain HTTP fetch of each feed URL → cheerio (xmlMode) parse
 * Work:        Extract body text from RSS-provided HTML → BQ
 */
import type {
  Source,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { extractArticleBody } from "../pokegym/scraper.js";
import { parseRssFeed } from "../rss/parser.js";

// --- Config ---

export interface RssFeedConfig {
  readonly feeds: readonly {
    readonly category: RawItemRow["category"];
    readonly contentType: RawItemRow["content_type"];
    readonly feedKey: string;
    readonly feedName: string;
    readonly url: string;
  }[];
}

// --- Constants ---

const USER_AGENT = "Mozilla/5.0 (compatible; PokeDojo/1.0; +https://pokemon.dierkens.dev)";

// --- Factory ---

export const makeRssFeedsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: RssFeedConfig;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
        const allUnits: WorkUnit[] = [];

        for (const feed of deps.config.feeds) {
          const items = yield* Effect.tryPromise({
            catch: (cause) =>
              new DiscoverError({
                cause,
                message: `Failed to fetch or parse RSS feed ${feed.url}: ${cause instanceof Error ? cause.message : String(cause)}`,
                source: "rss-feeds",
              }),
            try: async () => {
              const res = await fetch(feed.url, {
                headers: { "User-Agent": USER_AGENT },
              });
              if (!res.ok) {
                throw new Error(`RSS fetch returned ${res.status}`);
              }
              return parseRssFeed(await res.text());
            },
          }).pipe(
            // A single dead feed shouldn't fail the whole run — skip + warn
            Effect.catchAll((e) =>
              Effect.logWarning(`[rss-feeds] ${e.message}`).pipe(Effect.as([])),
            ),
          );

          for (const item of items) {
            allUnits.push({
              id: item.guid ?? item.link,
              metadata: {
                author: item.author,
                contentHtml: item.contentHtml,
                enclosureUrl: item.enclosureUrl,
                feedKey: feed.feedKey,
                feedName: feed.feedName,
                link: item.link,
                publishedAt: item.publishedAt,
                title: item.title,
              },
            });
          }
        }

        return allUnits;
      }),

    displayName: "RSS",
    name: "rss-feeds",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const meta =
          unit.metadata != null && typeof unit.metadata === "object"
            ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
            : {};

        const feedKey = typeof meta.feedKey === "string" ? meta.feedKey : "";
        const feed = deps.config.feeds.find((f) => f.feedKey === feedKey);
        if (!feed) {
          return yield* Effect.fail(new WorkError(`Unknown feed key "${feedKey}" for unit ${unit.id}`));
        }

        const title = typeof meta.title === "string" ? meta.title : unit.id;

        const topicCheck = isOnTopic(title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic item: "${title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        const contentHtml = typeof meta.contentHtml === "string" ? meta.contentHtml : "";
        const { bodyText, wordCount } = extractArticleBody(contentHtml);

        const link = typeof meta.link === "string" ? meta.link : unit.id;
        const author = typeof meta.author === "string" ? meta.author : undefined;
        const enclosureUrl = typeof meta.enclosureUrl === "string" ? meta.enclosureUrl : null;
        const feedName = typeof meta.feedName === "string" ? meta.feedName : feedKey;
        const publishedAt = typeof meta.publishedAt === "string"
          ? meta.publishedAt
          : new Date().toISOString();

        const rssMetadata = {
          author,
          body_text: bodyText,
          enclosure_url: enclosureUrl,
          feed_key: feedKey,
          feed_name: feedName,
          source_url: link,
          word_count: wordCount,
        };

        const hash = stableContentHash(rssMetadata);

        const row: RawItemRow = {
          category: feed.category,
          content_hash: hash,
          content_type: feed.contentType,
          ingested_at: new Date().toISOString(),
          metadata: rssMetadata,
          published_at: publishedAt,
          row_id: `rss:${unit.id}:${ctx.runId}`,
          run_id: ctx.runId,
          source: "rss",
          source_item_id: unit.id,
          tags: [feedKey],
          title,
        };

        const result = yield* deps.bqIngest
          .loadItems([row], ctx.runId)
          .pipe(Effect.mapError((e) => new WorkError(`BQ write failed: ${e.message}`, e)));

        return { rowsWritten: result.insertedCount };
      }),
  });
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Verify + commit**

Run: `pnpm --filter @pokedojo/ingest typecheck && pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

```bash
git add apps/ingest/src/sources/rss-feeds-source.ts apps/ingest/src/sources/rss-feeds-source.test.ts
git commit -m "feat(ingest): add generic rss-feeds source"
```

---

### Task 6: Wire sources in `main.ts` + queue mapping

**Files:**
- Modify: `apps/ingest/src/main.ts`
- Modify: `apps/ingest/src/services/cloud-dispatcher.ts`

- [ ] **Step 1: Add imports to `main.ts`**

After the existing `makeYouTubeCommunitySource` import (line 37), add:

```typescript
import { makeRssFeedsSource } from "./sources/rss-feeds-source.js";
import { makeYouTubeCreatorsSource } from "./sources/youtube-creators-source.js";
```

- [ ] **Step 2: Add `"QUEUE_RSS"` to the env loop** (line 48)

```typescript
for (const key of ["QUEUE_TCGDEX", "QUEUE_LIMITLESS", "QUEUE_YOUTUBE", "QUEUE_POKEBEACH", "QUEUE_POKEGYM", "QUEUE_REDDIT", "QUEUE_BROWSER", "QUEUE_RSS"]) {
```

- [ ] **Step 3: Register both sources in `SourceRegistryLayer`** (in the `makeSourceRegistry({ … })` map, after the `"youtube-community"` entry at line 102-113)

```typescript
      "youtube-creators": makeYouTubeCreatorsSource({
        bqIngest: withDisplayName(bqIngest, "YouTube"),
        config: {
          channels: [
            { handle: "@AzulGG", title: "AzulGG" },
            { handle: "@OmniPoke", title: "OmniPoke" },
            { handle: "@TrickyGym", title: "Tricky Gym" },
            { handle: "@ZapdosTCG", title: "ZapdosTCG" },
            { handle: "@CeliosNetwork", title: "Celio's Network" },
            { handle: "@RahulReddy", title: "Rahul Reddy" },
            { handle: "@ForTheWinTCG", title: "ForTheWinTCG" },
            { handle: "@TimDanklin", title: "Tim Danklin" },
            { handle: "@TrustYourPilotTCG", title: "TrustYourPilot" },
            { handle: "@BruceBuildsDecks", title: "Bruce Builds Decks" },
            { handle: "@Whimsicast", title: "Whimsicast" },
          ],
        },
        transcript,
        youtube,
      }),
      "rss-feeds": makeRssFeedsSource({
        bqIngest: withDisplayName(bqIngest, "RSS"),
        config: {
          feeds: [
            {
              category: "strategy",
              contentType: "article",
              feedKey: "celios-network",
              feedName: "Celio's Network",
              url: "https://celiosnetwork.substack.com/feed",
            },
            {
              category: "meta-analysis",
              contentType: "podcast",
              feedKey: "uncommon-energy",
              feedName: "Uncommon Energy",
              url: "https://anchor.fm/s/8755b1a8/podcast/rss",
            },
            {
              category: "meta-analysis",
              contentType: "podcast",
              feedKey: "metapod",
              feedName: "Meta Pod",
              url: "https://anchor.fm/s/238c39d0/podcast/rss",
            },
          ],
        },
      }),
```

- [ ] **Step 4: Expand `youtube-community` queries** (the `queries` array at line 105-109)

```typescript
          queries: [
            "pokemon tcg competitive",
            "pokemon tcg deck profile",
            "pokemon tcg tournament",
            "pokemon tcg rogue deck",
            "pokemon tcg expanded",
            "pokemon tcg tabletop",
          ],
```

- [ ] **Step 5: Add queue mappings** in `apps/ingest/src/services/cloud-dispatcher.ts` (in `SOURCE_TO_QUEUE_KEY`, after the `"youtube-vods"` entry at line 32)

```typescript
  "youtube-creators": "QUEUE_YOUTUBE",
  "rss-feeds": "QUEUE_RSS",
```

- [ ] **Step 6: Verify**

Run: `pnpm --filter @pokedojo/ingest typecheck`
Expected: PASS.

Run: `pnpm --filter @pokedojo/ingest lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/ingest/src/main.ts apps/ingest/src/services/cloud-dispatcher.ts
git commit -m "feat(ingest): register youtube-creators and rss-feeds sources and expand community queries"
```

---

### Task 7: Infra — queue, env, schedulers (Pulumi)

**Files:**
- Modify: `infra/ingest.ts`

> Per the `infrastructure-changes` skill: Pulumi IAC only, no `gcloud` mutations. Deploys via CI on push to `main` (never run `pulumi up` locally unless explicitly instructed).

- [ ] **Step 1: Add the `QUEUE_RSS` Cloud Tasks queue**

After the `queueBrowser` definition (line 139-152), add:

```typescript
    const queueRss = new gcp.cloudtasks.Queue("pokedojo-ingest-rss", {
        name: "pokedojo-ingest-rss",
        location: region,
        rateLimits: {
            maxDispatchesPerSecond: 1,
            maxConcurrentDispatches: 2,
        },
        retryConfig: {
            maxAttempts: 3,
            minBackoff: "10s",
            maxBackoff: "300s",
            maxDoublings: 4,
        },
    });
```

- [ ] **Step 2: Wire `QUEUE_RSS` env on the Cloud Run service**

In the container `envs` array (lines 193-199), after the `QUEUE_BROWSER` entry, add:

```typescript
                    { name: "QUEUE_RSS", valueSource: undefined, value: pulumi.interpolate`projects/${project}/locations/${region}/queues/${queueRss.name}` },
```

- [ ] **Step 3: Add the `youtube-creators` scheduler job**

After the `youtube-community-daily` job (line 526), add:

```typescript
    new gcp.cloudscheduler.Job("youtube-creators-daily", {
        name: "pokedojo-youtube-creators-daily",
        description: "Daily YouTube creator sync — uploads from a fixed channel list (AzulGG, OmniPoke, Tricky Gym, …)",
        schedule: "45 8 * * *", // 8:45am UTC daily (with youtube-community)
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "youtube-creators", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });
```

- [ ] **Step 4: Add the `rss-feeds` scheduler job**

After the `youtube-creators-daily` job, add:

```typescript
    new gcp.cloudscheduler.Job("rss-feeds-daily", {
        name: "pokedojo-rss-feeds-daily",
        description: "Daily RSS feed sync — Substack articles + podcast episodes (Celio's Network, Uncommon Energy, Meta Pod)",
        schedule: "0 13 * * *", // 1:00pm UTC daily
        timeZone: "Etc/UTC",
        region,
        httpTarget: {
            uri: pulumi.interpolate`${ingestService.uri}/dispatch`,
            httpMethod: "POST",
            headers: { "Content-Type": "application/json" },
            body: Buffer.from(JSON.stringify({ source: "rss-feeds", params: {} })).toString("base64"),
            oidcToken: {
                serviceAccountEmail: ingestSa.email,
            },
        },
        retryConfig: {
            retryCount: 5,
            minBackoffDuration: "60s",
            maxBackoffDuration: "300s",
            maxDoublings: 3,
        },
    });
```

- [ ] **Step 5: Verify**

Run: `pnpm --filter infra typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add infra/ingest.ts
git commit -m "feat(infra): add QUEUE_RSS and schedulers for youtube-creators and rss-feeds"
```

---

### Task 8: Docs

**Files:**
- Modify: `docs/agents/data-sources.md`

- [ ] **Step 1: Add the two sources to the Registered Sources table**

In the table (lines 64-78), after the `tcgplayer-articles` row, add:

```markdown
| `youtube-creators` | `youtube` | Uploads from fixed creator channels (AzulGG, OmniPoke, …) | ENABLED |
| `rss-feeds` | `rss` | Substack articles + podcast episodes (Celio's Network, Uncommon Energy, Meta Pod) | ENABLED |
```

- [ ] **Step 2: Fix the stale subreddit reference**

The `reddit-posts` row currently reads `r/PTCG` — change it to `r/pkmntcg`:

```markdown
| `reddit-posts` | `reddit` | r/pkmntcg subreddit posts | ENABLED |
```

- [ ] **Step 3: Verify + commit**

Run: `git diff --stat docs/agents/data-sources.md` — review the diff.

```bash
git add docs/agents/data-sources.md
git commit -m "docs(ingest): document youtube-creators and rss-feeds sources"
```

---

### Task 9: Full verification + deploy checklist

- [ ] **Step 1: Full root checks**

Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS across all packages.

- [ ] **Step 2: Confirm the final diff**

Run: `git log --oneline -10`
Expected: 8 feature commits (Tasks 1-8) on top of `37d4404`.

Run: `git status --short`
Expected: clean (only the new files are tracked and committed).

- [ ] **Step 3: Document the deploy + ops handoff** (do NOT run these — they happen post-merge)

Once merged to `main`, CI runs `pulumi up` (creates the queue + 2 schedulers). Then verify with the `triggering-ingest-runs` skill (manual dispatch of `youtube-creators` and `rss-feeds`) and confirm rows via `querying-bigquery`:

```sql
SELECT source, content_type, category, COUNT(*) AS cnt
FROM pokedojo_ingest.raw_items
WHERE source IN ('youtube', 'rss') AND ingested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 2 DAY)
GROUP BY 1,2,3 ORDER BY 1,2,3;
```

---

## Self-Review Notes

- **Spec coverage:** Task 1 → schema literals (§4a); Task 2 → `getChannelUploadsPlaylistByHandle` (§1); Task 3 → `rss/parser.ts` (§3); Task 4 → `youtube-creators-source` (§2); Task 5 → `rss-feeds-source` (§4); Task 6 → `main.ts` registration + queries + `cloud-dispatcher` (§5, §6); Task 7 → infra queue/schedulers/env (§7); Task 8 → docs. The retro gap (Whimsicast) is covered inside Task 6's channel list.
- **Placeholders:** none — every step has complete code and expected output.
- **Type consistency:** `getChannelUploadsPlaylistByHandle(handle)` used in Tasks 2 and 4; config `handle`/`title` consistent; `RssFeedConfig` uses `feedKey`/`feedName`/`url`/`category`/`contentType` consistently in Tasks 5, 6, and the spec; `row_id` format `youtube:creator:{videoId}:{runId}` and `rss:{unitId}:{runId}` used consistently.
- **Cross-source dedup note:** `youtube-creators` and `youtube-community` both write `source="youtube"`, `content_type="community_video"`; the same video may be ingested by both (different `run_id`). This matches the existing refresh behavior and downstream handles it via content hash — accepted, not a regression.