import type { NewsletterEditionDoc } from "@pokedojo/db";
import type { MailerSendClientInterface, SendBulkOptions } from "@pokedojo/email";

import {
  EditionNotFoundError,
  EditionStatusConflictError,
  NewsletterQueries,
  ScopedDb,
} from "@pokedojo/db";
import {
  EmailRenderError,
  MailerSendApiError,
  MailerSendClient,
  MailerSendRateLimitError,
} from "@pokedojo/email";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  formatNewsletterSendResult,
  formatResolveResult,
  NewsletterSendError,
  RESOLVE_WARNING,
  resolveNewsletter,
  runSendNewsletterScript,
  sendNewsletter,
} from "./newsletter-send.js";

const ENV = {
  MAILERSEND_API_KEY: "test-api-key",
  MAILERSEND_FROM_EMAIL: "newsletter@example.com",
  NEWSLETTER_UNSUBSCRIBE_SECRET: "fixture-unsubscribe-secret",
};

const NOW = new Date("2026-12-20T15:00:00.000Z");

type Harness = ReturnType<typeof makeHarness>;

function makeEdition(overrides: Partial<NewsletterEditionDoc> = {}): NewsletterEditionDoc {
  return {
    generatedAt: "2026-12-19T05:00:00.000Z",
    id: "2026-12-19",
    intro: "Week in review.",
    publishedAt: "2026-12-19T06:00:00.000Z",
    sections: [
      {
        category: "meta",
        emoji: "📈",
        stories: [
          {
            blurb: "Meta blurb.",
            headline: "Meta headline",
            sources: [{ label: "Limitless", title: "Meta", url: "https://example.com/meta" }],
          },
        ],
      },
    ],
    status: "approved",
    ...overrides,
  };
}

function makeHarness(options: {
  buildMessages?: Parameters<typeof sendNewsletter>[0]["buildMessages"];
  claimConflict?: boolean;
  edition?: NewsletterEditionDoc | null;
  emails?: readonly string[];
  sendOutcomes?: readonly Effect.Effect<
    { bulkEmailId: string },
    MailerSendApiError | MailerSendRateLimitError
  >[];
} = {}) {
  const edition = options.edition === undefined ? makeEdition() : options.edition;
  const emails = options.emails ?? ["a@example.com", "b@example.com"];
  const statusUpdates: { id: string; sentAt?: string; status: string }[] = [];
  const getEditionCalls: string[] = [];
  const sendBulkCalls: SendBulkOptions[] = [];
  const outcomes = [...(options.sendOutcomes ?? [])];
  let outcomeIndex = 0;

  const queries: NewsletterQueries = {
    getEdition: (id) => {
      getEditionCalls.push(id);
      if (edition === null) return Effect.fail(new EditionNotFoundError(id));
      return Effect.succeed(edition);
    },
    listEditions: () => Effect.succeed([]),
    publishEdition: () => Effect.void,
    setPublishedAt: () => Effect.void,
    transitionEditionStatus: (id, expectedStatus, nextStatus, sentAt) => {
      if (options.claimConflict === true) {
        return Effect.fail(
          new EditionStatusConflictError({
            actualStatus: "sending",
            editionId: id,
            expectedStatus,
          }),
        );
      }
      if (edition?.id !== id) {
        return Effect.fail(
          new EditionStatusConflictError({
            actualStatus: "missing",
            editionId: id,
            expectedStatus,
          }),
        );
      }
      if (edition.status !== expectedStatus) {
        return Effect.fail(
          new EditionStatusConflictError({
            actualStatus: edition.status,
            editionId: id,
            expectedStatus,
          }),
        );
      }
      statusUpdates.push({ id, sentAt, status: nextStatus });
      Object.assign(edition, { status: nextStatus });
      if (sentAt !== undefined) Object.assign(edition, { sentAt });
      return Effect.void;
    },
    updateEditionStatus: (id, status, sentAt) => {
      statusUpdates.push({ id, sentAt, status });
      if (edition !== null && edition.id === id) {
        Object.assign(edition, { status });
        if (sentAt !== undefined) Object.assign(edition, { sentAt });
      }
      return Effect.void;
    },
  };

  const scopedDb = Object.assign(Object.create(null), {
    db: Object.create(null),
    environment: "dev" as const,
    scopedCollection: (_name: string) =>
      Object.assign(Object.create(null), {
        doc: () => Object.assign(Object.create(null), {}),
        where: () =>
          Object.assign(Object.create(null), {
            get: () =>
              Promise.resolve({
                docs: emails.map((email, index) => ({
                  get: (field: string) => (field === "email" ? email : undefined),
                  id: `subscriber-${String(index)}`,
                })),
              }),
          }),
      }),
  });

  const mailerSend: MailerSendClientInterface = {
    sendBulk: (opts) => {
      sendBulkCalls.push(opts);
      const outcome = outcomes[outcomeIndex];
      outcomeIndex += 1;
      return outcome ?? Effect.succeed({ bulkEmailId: `bulk-${String(outcomeIndex)}` });
    },
    sendEmail: () => Effect.succeed({ messageId: "unused" }),
  };

  return {
    buildMessages: options.buildMessages,
    edition,
    getEditionCalls,
    mailerSend,
    queries,
    scopedDb,
    sendBulkCalls,
    statusUpdates,
  };
}

function provideSendServices<A, E>(
  effect: Effect.Effect<A, E, MailerSendClient | NewsletterQueries | ScopedDb>,
  harness: Harness,
) {
  return effect.pipe(
    Effect.provideService(NewsletterQueries, harness.queries),
    Effect.provideService(ScopedDb, harness.scopedDb),
    Effect.provideService(MailerSendClient, harness.mailerSend),
  );
}

async function sendFailure(
  harness: Harness,
  overrides: Partial<Parameters<typeof sendNewsletter>[0]> = {},
): Promise<NewsletterSendError> {
  return Effect.runPromise(
    Effect.flip(
      provideSendServices(
        sendNewsletter({
          buildMessages: harness.buildMessages,
          confirm: true,
          editionId: "2026-12-19",
          env: ENV,
          now: NOW,
          ...overrides,
        }),
        harness,
      ),
    ),
  );
}

describe("ops newsletter send", () => {
  it("dry-runs without confirm, rendering the batch and changing no status", async () => {
    const harness = makeHarness({ emails: ["a@example.com", "b@example.com"] });

    const result = await Effect.runPromise(
      provideSendServices(
        sendNewsletter({
          confirm: false,
          editionId: "2026-12-19",
          env: ENV,
          now: NOW,
        }),
        harness,
      ),
    );

    expect(result).toMatchObject({
      batchCount: 1,
      editionId: "2026-12-19",
      kind: "dry-run",
      recipientCount: 2,
      subject: "⚡ Dojo Dispatch: 2026-12-19",
    });
    if (result.kind !== "dry-run") return;
    expect(result.htmlLength).toBeGreaterThan(0);
    expect(result.textLength).toBeGreaterThan(0);
    expect(harness.sendBulkCalls).toEqual([]);
    expect(harness.statusUpdates).toEqual([]);

    const output = formatNewsletterSendResult(result);
    expect(output).toContain("[dry-run]");
    expect(output).toContain("2026-12-19");
    expect(output).toContain("⚡ Dojo Dispatch: 2026-12-19");
    expect(output).toContain("2");
  });

  it("refuses missing configuration for dry-run and confirmed paths without calls", async () => {
    const missing = [
      ["MAILERSEND_API_KEY", "MAILERSEND_API_KEY"],
      ["MAILERSEND_FROM_EMAIL", "MAILERSEND_FROM_EMAIL"],
      ["NEWSLETTER_UNSUBSCRIBE_SECRET", "NEWSLETTER_UNSUBSCRIBE_SECRET"],
    ] as const;

    for (const [key, message] of missing) {
      for (const confirm of [false, true]) {
        const harness = makeHarness();
        const env = { ...ENV, [key]: "" };
        const error = await sendFailure(harness, { confirm, env });

        expect(error.kind).toBe("config");
        expect(error.message).toContain(message);
        expect(harness.getEditionCalls).toEqual([]);
        expect(harness.sendBulkCalls).toEqual([]);
        expect(harness.statusUpdates).toEqual([]);
      }
    }
  });

  it("refuses missing, unpublished, and unapproved editions without sending or writes", async () => {
    const cases = [
      {
        edition: null,
        expected: "not found",
      },
      {
        edition: makeEdition({ publishedAt: undefined }),
        expected: "not published",
      },
      {
        edition: makeEdition({ status: "draft" }),
        expected: "must be approved",
      },
      {
        edition: makeEdition({ status: "sent" }),
        expected: "must be approved",
      },
    ];

    for (const testCase of cases) {
      for (const confirm of [false, true]) {
        const harness = makeHarness({ edition: testCase.edition });
        const error = await sendFailure(harness, { confirm });

        expect(error.kind).toBe("prerequisite");
        expect(error.message).toContain(testCase.expected);
        expect(harness.sendBulkCalls).toEqual([]);
        expect(harness.statusUpdates).toEqual([]);
      }
    }
  });

  it("refuses render failures on dry-run and confirmed paths without calls or writes", async () => {
    for (const confirm of [false, true]) {
      const harness = makeHarness({
        buildMessages: () => Effect.fail(new EmailRenderError({ message: "render exploded" })),
      });
      const error = await sendFailure(harness, { confirm });

      expect(error.kind).toBe("render");
      expect(error.message).toContain("render exploded");
      expect(harness.sendBulkCalls).toEqual([]);
      expect(harness.statusUpdates).toEqual([]);
    }
  });

  it("refuses zero subscribed recipients on dry-run and confirmed paths", async () => {
    for (const confirm of [false, true]) {
      const harness = makeHarness({ emails: [] });
      const error = await sendFailure(harness, { confirm });

      expect(error.kind).toBe("prerequisite");
      expect(error.message).toContain("No subscribed recipients");
      expect(harness.sendBulkCalls).toEqual([]);
      expect(harness.statusUpdates).toEqual([]);
    }
  });

  it("fails before provider calls when the atomic send claim loses", async () => {
    const harness = makeHarness({ claimConflict: true });

    const error = await sendFailure(harness);

    expect(error.kind).toBe("prerequisite");
    expect(error.message).toContain("Could not claim edition");
    expect(harness.sendBulkCalls).toEqual([]);
    expect(harness.statusUpdates).toEqual([]);
  });

  it("wrapper --dry-run maps to no provider calls and no status writes with injected layers", async () => {
    const harness = makeHarness({ emails: ["a@example.com", "b@example.com"] });
    const seenOptions: Parameters<typeof sendNewsletter>[0][] = [];

    const program = runSendNewsletterScript(
      ["2026-12-19", "--dry-run"],
      ENV,
      (options) => {
        seenOptions.push(options);
        return provideSendServices(sendNewsletter(options), harness);
      },
    );

    expect(program).not.toBeNull();
    if (program === null) return;
    const result = await Effect.runPromise(program);

    expect(seenOptions[0]).toMatchObject({
      confirm: false,
      editionId: "2026-12-19",
      env: ENV,
    });
    expect(result.kind).toBe("dry-run");
    expect(harness.sendBulkCalls).toEqual([]);
    expect(harness.statusUpdates).toEqual([]);
  });

  it("wrapper returns null for missing edition args", () => {
    expect(runSendNewsletterScript([], ENV)).toBeNull();
  });

  it("marks sending, sends per-recipient batches, then marks sent with sentAt", async () => {
    const harness = makeHarness({ emails: ["a@example.com", "b@example.com", "c@example.com"] });

    const result = await Effect.runPromise(
      provideSendServices(
        sendNewsletter({
          batchSize: 2,
          confirm: true,
          editionId: "2026-12-19",
          env: ENV,
          now: NOW,
        }),
        harness,
      ),
    );

    expect(result).toEqual({
      batchCount: 2,
      batchEmailIds: ["bulk-1", "bulk-2"],
      editionId: "2026-12-19",
      kind: "sent",
      recipientCount: 3,
      sentAt: NOW.toISOString(),
      subject: "⚡ Dojo Dispatch: 2026-12-19",
    });
    expect(harness.sendBulkCalls.map((call) => call.recipients.length)).toEqual([2, 1]);
    expect(harness.sendBulkCalls[0]?.recipients[0]?.html).not.toBe(
      harness.sendBulkCalls[0]?.recipients[1]?.html,
    );
    expect(harness.statusUpdates).toEqual([
      { id: "2026-12-19", sentAt: undefined, status: "sending" },
      { id: "2026-12-19", sentAt: NOW.toISOString(), status: "sent" },
    ]);
    expect(formatNewsletterSendResult(result)).toContain("3 recipient(s)");
  });

  it("resets to approved on definitive pre-accept rejection", async () => {
    const harness = makeHarness({
      sendOutcomes: [
        Effect.fail(new MailerSendApiError({ message: "bad request", statusCode: 400 })),
      ],
    });

    const error = await sendFailure(harness);

    expect(error.kind).toBe("definitive-rejection");
    expect(error.acceptedBatches).toBe(0);
    expect(error.acceptedRecipients).toBe(0);
    expect(error.recipientCount).toBe(2);
    expect(error.message).toContain("bad request");
    expect(error.message).toContain("HTTP 400");
    expect(error.message).toContain("0 accepted batches");
    expect(error.message).toContain("0 accepted recipients");
    expect(error.message).toContain("2 recipients");
    expect(harness.statusUpdates).toEqual([
      { id: "2026-12-19", sentAt: undefined, status: "sending" },
      { id: "2026-12-19", sentAt: undefined, status: "approved" },
    ]);
  });

  it("leaves status sending on ambiguous first-batch failures", async () => {
    const cases = [
      {
        error: new MailerSendApiError({ message: "network down" }),
        expected: "network down",
      },
      {
        error: new MailerSendApiError({ message: "timeout", statusCode: 408 }),
        expected: "timeout",
      },
      {
        error: new MailerSendApiError({ message: "too early", statusCode: 425 }),
        expected: "too early",
      },
      {
        error: new MailerSendRateLimitError({ retryAfter: 30 }),
        expected: "rate limited",
      },
      {
        error: new MailerSendApiError({ message: "server error", statusCode: 500 }),
        expected: "server error",
      },
      {
        error: new MailerSendApiError({ message: "unexpected response", statusCode: 200 }),
        expected: "unexpected response",
      },
    ];

    for (const testCase of cases) {
      const harness = makeHarness({
        sendOutcomes: [Effect.fail(testCase.error)],
      });
      const error = await sendFailure(harness);

      expect(error.kind).toBe("ambiguous");
      expect(error.acceptedBatches).toBe(0);
      expect(error.acceptedRecipients).toBe(0);
      expect(error.recipientCount).toBe(2);
      expect(error.message).toContain(testCase.expected);
      expect(error.message).toContain("0 accepted batches");
      expect(error.message).toContain("0 accepted recipients");
      expect(error.message).toContain("2 recipients");
      expect(harness.statusUpdates).toEqual([
        { id: "2026-12-19", sentAt: undefined, status: "sending" },
      ]);
    }
  });

  it("leaves status sending and reports counts after a partial failure", async () => {
    const harness = makeHarness({
      emails: ["a@example.com", "b@example.com", "c@example.com"],
      sendOutcomes: [
        Effect.succeed({ bulkEmailId: "bulk-1" }),
        Effect.fail(new MailerSendApiError({ message: "server down", statusCode: 500 })),
      ],
    });

    const error = await sendFailure(harness, { batchSize: 2 });

    expect(error.kind).toBe("partial");
    expect(error.acceptedBatches).toBe(1);
    expect(error.acceptedRecipients).toBe(2);
    expect(error.recipientCount).toBe(3);
    expect(error.message).toContain("1 accepted batch");
    expect(error.message).toContain("2 accepted recipient");
    expect(error.message).toContain("3 recipients");
    expect(error.message).toContain("server down");
    expect(harness.statusUpdates).toEqual([
      { id: "2026-12-19", sentAt: undefined, status: "sending" },
    ]);
  });
});

describe("ops newsletter resolve", () => {
  it("requires confirmation without reading or writing", async () => {
    const harness = makeHarness({ edition: makeEdition({ status: "sending" }) });
    const error = await Effect.runPromise(
      Effect.flip(
        resolveNewsletter({
          confirm: false,
          editionId: "2026-12-19",
          status: "approved",
        }).pipe(Effect.provideService(NewsletterQueries, harness.queries)),
      ),
    );

    expect(error.kind).toBe("prerequisite");
    expect(error.message).toContain("--confirm");
    expect(harness.getEditionCalls).toEqual([]);
    expect(harness.statusUpdates).toEqual([]);
  });

  it("only resolves editions currently in sending", async () => {
    for (const status of ["approved", "draft", "sent"] as const) {
      const harness = makeHarness({ edition: makeEdition({ status }) });
      const error = await Effect.runPromise(
        Effect.flip(
          resolveNewsletter({
            confirm: true,
            editionId: "2026-12-19",
            status: "approved",
          }).pipe(Effect.provideService(NewsletterQueries, harness.queries)),
        ),
      );

      expect(error.kind).toBe("prerequisite");
      expect(error.message).toContain("sending");
      expect(error.message).toContain(status);
      expect(harness.statusUpdates).toEqual([]);
    }
  });

  it("resolves a sending edition to approved with warning and no email", async () => {
    const harness = makeHarness({ edition: makeEdition({ status: "sending" }) });

    const result = await Effect.runPromise(
      resolveNewsletter({
        confirm: true,
        editionId: "2026-12-19",
        status: "approved",
      }).pipe(Effect.provideService(NewsletterQueries, harness.queries)),
    );

    expect(result).toEqual({
      editionId: "2026-12-19",
      kind: "resolved",
      sentAt: undefined,
      status: "approved",
      warning: RESOLVE_WARNING,
    });
    expect(result.warning).toContain("MailerSend");
    expect(harness.statusUpdates).toEqual([
      { id: "2026-12-19", sentAt: undefined, status: "approved" },
    ]);
    expect(harness.sendBulkCalls).toEqual([]);
    expect(formatResolveResult(result)).toContain("No email was sent");
    expect(formatResolveResult(result)).toContain(RESOLVE_WARNING);
  });

  it("resolves a sending edition to sent and sets sentAt", async () => {
    const harness = makeHarness({ edition: makeEdition({ status: "sending" }) });

    const result = await Effect.runPromise(
      resolveNewsletter({
        confirm: true,
        editionId: "2026-12-19",
        now: NOW,
        status: "sent",
      }).pipe(Effect.provideService(NewsletterQueries, harness.queries)),
    );

    expect(result.sentAt).toBe(NOW.toISOString());
    expect(harness.statusUpdates).toEqual([
      { id: "2026-12-19", sentAt: NOW.toISOString(), status: "sent" },
    ]);
    expect(formatResolveResult(result)).toContain(NOW.toISOString());
  });
});
