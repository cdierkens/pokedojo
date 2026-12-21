// @vitest-environment node
import type { SyncedLog } from "@pokedojo/types";

import { battleLogKey, FirestoreDecodeError } from "@pokedojo/db";
import {
  makeInMemorySyncedLogStore,
  makeInMemoryTrackerTokenStore,
  SyncedLogStore,
  SyncedLogStoreError,
  type SyncedLogStoreService,
  TRACKER_RATE_LIMIT_PER_HOUR,
  type TrackerTokenCrypto,
  TrackerTokenStore,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { MAX_BODY_BYTES } from "./envelope";
import { receiveBattleLog } from "./receive-battle-log";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const LOG = readFileSync(
  new URL("../../../../../packages/logic/src/game-log/__tests__/fixtures/slowking-vs-greninja.log", import.meta.url),
  "utf8",
);

const DECK = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: {
    catalogContextId: "catalog:tef-30c",
    catalogVersion: "2026-10-23",
    deckId: "sha256:deck",
    hashVersion: 1,
    listId: "sha256:list",
  },
  opponentArchetype: null,
};

const envelopeFor = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    appVersion: "1.4.0",
    log: LOG,
    playerName: "Kingofslowbros",
    savedAt: "2026-10-12T14:00:00Z",
    schemaVersion: 1,
    ...overrides,
  });

const down = Effect.fail(new SyncedLogStoreError({ message: "down" }));
const brokenStore: SyncedLogStoreService = {
  assign: () => down,
  countPending: down,
  create: () => down,
  dismiss: () => down,
  dismissAssigned: () => down,
  findByGameId: () => down,
  get: () => down,
  importAssign: () => down,
  listPending: down,
  pasteAssign: () => down,
  recordExistingGame: () => down,
  save: () => down,
};

const setup = async () => {
  const tokens = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const logs = await Effect.runPromise(makeInMemorySyncedLogStore(() => Effect.void));
  const { record, token } = await Effect.runPromise(tokens.mint({ label: "PC", now: NOW, uid: "alice" }));
  const storeFor = vi.fn((_uid: string) => Layer.succeed(SyncedLogStore, logs));

  const request = (
    body: string,
    options: {
      readonly auth?: null | string;
      readonly headers?: Record<string, string>;
      readonly stream?: ReadableStream<Uint8Array<ArrayBuffer>>;
    } = {},
  ) => {
    const auth = options.auth === undefined ? `Bearer ${token}` : options.auth;
    return {
      body: options.stream ?? new Response(body).body,
      headers: new Headers({ ...(auth === null ? {} : { authorization: auth }), ...options.headers }),
    };
  };

  const receive = (
    body: string,
    options: {
      readonly auth?: null | string;
      readonly headers?: Record<string, string>;
      readonly now?: number;
      readonly store?: SyncedLogStoreService;
      readonly stream?: ReadableStream<Uint8Array<ArrayBuffer>>;
    } = {},
  ) =>
    Effect.runPromise(
      Effect.either(
        receiveBattleLog({
          loadProfiles: Effect.succeed([]),
          now: options.now ?? NOW,
          request: request(body, options),
          storeFor: options.store === undefined ? storeFor : () => Layer.succeed(SyncedLogStore, options.store ?? brokenStore),
        }).pipe(Effect.provide(Layer.succeed(TrackerTokenStore, tokens))),
      ),
    );

  const stored = async (key: string) => Option.getOrNull(await Effect.runPromise(logs.get(key)));
  const pending = () => Effect.runPromise(logs.countPending);

  return { logs, pending, receive, record, stored, storeFor, token, tokens };
};

describe("receiveBattleLog", () => {
  it("401 missing: no Authorization header", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: null })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "missing" },
    });
  });

  it("401 malformed: wrong token shape", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: "Bearer pdj_short" })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "malformed" },
    });
  });

  it("401 unknown: well-formed token with no record", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { auth: `Bearer pdj_${"z".repeat(43)}` })).toMatchObject({
      left: { _tag: "TrackerTokenError", reason: "unknown" },
    });
  });

  it("401 unknown: revoked token", async () => {
    const { receive, record, tokens } = await setup();
    await Effect.runPromise(tokens.revoke("alice", record.id));
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "TrackerTokenError", reason: "unknown" } });
  });

  it("413 when Content-Length is over the cap", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { headers: { "content-length": String(MAX_BODY_BYTES + 1) } })).toMatchObject({
      left: { _tag: "PayloadTooLargeError" },
    });
  });

  it("413 when the streamed body is over the cap", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor({ log: "x".repeat(MAX_BODY_BYTES) }))).toMatchObject({
      left: { _tag: "PayloadTooLargeError" },
    });
  });

  it.each([
    ["not-json", "{"],
    ["unsupported-version", envelopeFor({ schemaVersion: 2 })],
    ["empty-log", envelopeFor({ log: " \n " })],
    ["schema", JSON.stringify({ log: LOG, schemaVersion: 1 })],
  ])("422 %s", async (reason, body) => {
    const { pending, receive } = await setup();
    expect(await receive(body)).toMatchObject({ left: { _tag: "EnvelopeError", reason } });
    expect(await pending()).toBe(0);
  });

  it("429 after 120 posts in the hour window, with seconds to the window end", async () => {
    const { receive, record, tokens } = await setup();
    await Effect.runPromise(Effect.repeatN(tokens.consumeRate(record.id, NOW), TRACKER_RATE_LIMIT_PER_HOUR - 1));
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "RateLimitedError", retryAfterSeconds: 1800 } });
  });

  it("429 when the Inbox already holds 500 pending logs", async () => {
    const { logs, pending, receive } = await setup();
    await Effect.runPromise(
      Effect.forEach(Array.from({ length: 500 }, (_, i) => i), (i) =>
        logs.create({
          appVersion: null,
          deckHint: null,
          gameId: null,
          id: `seed-${i}`,
          origin: "tracker",
          parseError: null,
          playerName: null,
          preview: null,
          rawLog: `seed ${i}`,
          receivedAt: NOW,
          savedAt: NOW,
          status: "pending",
          tokenId: null,
        }),
      ),
    );
    expect(await receive(envelopeFor())).toMatchObject({ left: { _tag: "InboxFullError", limit: 500 } });
    expect(await pending()).toBe(500);
  });

  it("503 when the Synced log store fails", async () => {
    const { receive } = await setup();
    expect(await receive(envelopeFor(), { store: brokenStore })).toMatchObject({ left: { _tag: "SyncedLogStoreError" } });
  });

  it("201 on first post, then 200 with the same id on re-post", async () => {
    const { receive, record, stored, storeFor } = await setup();
    const key = battleLogKey(LOG);
    expect(await receive(envelopeFor())).toMatchObject({
      _tag: "Right",
      right: { body: { id: key, status: "pending" }, status: 201 },
    });
    expect(storeFor).toHaveBeenCalledWith("alice");
    const log: null | SyncedLog = await stored(key);
    expect(log).toMatchObject({
      appVersion: "1.4.0",
      gameId: null,
      id: key,
      origin: "tracker",
      parseError: null,
      playerName: "Kingofslowbros",
      preview: { localPlayerName: "Kingofslowbros", opponentName: "cdierkens", winner: "local" },
      rawLog: LOG,
      receivedAt: NOW,
      savedAt: Date.UTC(2026, 9, 12, 14),
      status: "pending",
      tokenId: record.id,
    });
    expect(await receive(envelopeFor())).toMatchObject({
      _tag: "Right",
      right: { body: { id: key, status: "pending" }, status: 200 },
    });
  });

  it("201 stores a valid tracker deck hint", async () => {
    const { receive, stored } = await setup();
    expect(await receive(envelopeFor({ deck: DECK }))).toMatchObject({ right: { status: 201 } });
    expect((await stored(battleLogKey(LOG)))?.deckHint).toEqual(DECK);
  });

  it("201 stores the log without a deck hint when the tracker omitted it", async () => {
    const { receive, stored } = await setup();
    expect(await receive(envelopeFor())).toMatchObject({ right: { status: 201 } });
    expect((await stored(battleLogKey(LOG)))?.deckHint).toBeNull();
  });

  it("201 stores the log and drops a malformed deck hint", async () => {
    const { receive, stored } = await setup();
    expect(await receive(envelopeFor({ deck: { decklist: "only a decklist" } }))).toMatchObject({ right: { status: 201 } });
    expect((await stored(battleLogKey(LOG)))?.deckHint).toBeNull();
  });

  it("does not adopt a deck hint on a re-post", async () => {
    const { receive, stored } = await setup();
    await receive(envelopeFor());
    expect(await receive(envelopeFor({ deck: DECK }))).toMatchObject({ right: { status: 200 } });
    expect((await stored(battleLogKey(LOG)))?.deckHint).toBeNull();
  });

  it("200 with the current status for a log already dismissed", async () => {
    const { logs, receive } = await setup();
    const key = battleLogKey(LOG);
    await Effect.runPromise(
      logs.create({
        appVersion: "1.4.0",
        deckHint: null,
        gameId: null,
        id: key,
        origin: "tracker",
        parseError: null,
        playerName: null,
        preview: null,
        rawLog: LOG,
        receivedAt: NOW,
        savedAt: NOW,
        status: "dismissed",
        tokenId: null,
      }),
    );
    expect(await receive(envelopeFor())).toMatchObject({ right: { body: { id: key, status: "dismissed" }, status: 200 } });
  });

  it("200 for a CRLF variant of an already-received log", async () => {
    const { receive } = await setup();
    await receive(envelopeFor());
    expect(await receive(envelopeFor({ log: LOG.replace(/\n/gu, "\r\n") }))).toMatchObject({
      right: { body: { id: battleLogKey(LOG) }, status: 200 },
    });
  });

  it("200 when the existing synced log no longer decodes", async () => {
    const { logs, pending, receive } = await setup();
    const key = battleLogKey(LOG);
    await receive(envelopeFor());
    const undecodableStore: SyncedLogStoreService = {
      ...logs,
      get: (logKey) =>
        logKey === key
          ? Effect.fail(
              new SyncedLogStoreError({
                cause: new FirestoreDecodeError({
                  collection: "syncedLogs",
                  docId: key,
                  issue: "status is missing",
                  operation: "get",
                }),
                message: "get failed",
              }),
            )
          : logs.get(logKey),
    };
    expect(await receive(envelopeFor(), { store: undecodableStore })).toMatchObject({
      _tag: "Right",
      right: { body: { id: key, status: "pending" }, status: 200 },
    });
    expect(await pending()).toBe(1);
    expect(Option.getOrNull(await Effect.runPromise(logs.get(key)))?.status).toBe("pending");
  });

  it("reads the body when Content-Length claims more bytes than the stream sends", async () => {
    const { receive } = await setup();
    const body = envelopeFor();
    expect(await receive(body, { headers: { "content-length": String(body.length + 100) } })).toMatchObject({
      right: { status: 201 },
    });
  });

  it("422 when the body stream cannot be read", async () => {
    const { pending, receive } = await setup();
    const unreadable = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.error(new Error("connection reset"));
      },
    });
    expect(await receive("", { stream: unreadable })).toMatchObject({
      left: { _tag: "EnvelopeError", reason: "not-json" },
    });
    expect(await pending()).toBe(0);
  });

  it("clamps a future savedAt to the receive time", async () => {
    const { receive, stored } = await setup();
    await receive(envelopeFor({ savedAt: "2027-01-01T00:00:00Z" }));
    expect((await stored(battleLogKey(LOG)))?.savedAt).toBe(NOW);
  });

  it("201 with a parseError for a log the parser can't read", async () => {
    const { receive, stored } = await setup();
    const rawLog = "Setup\nthis is not a battle log line\n";
    expect(await receive(envelopeFor({ log: rawLog, playerName: undefined }))).toMatchObject({ right: { status: 201 } });
    expect(await stored(battleLogKey(rawLog))).toMatchObject({
      parseError: "line 2: this is not a battle log line",
      playerName: null,
      preview: null,
    });
  });

  it("writes nothing for a rejected request", async () => {
    const { pending, receive, storeFor } = await setup();
    await receive(envelopeFor(), { auth: null });
    await receive("{");
    expect(await pending()).toBe(0);
    expect(storeFor).not.toHaveBeenCalled();
  });
});
