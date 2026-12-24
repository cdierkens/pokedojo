import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  NEWSLETTER_CONTENT_TYPES,
  NEWSLETTER_SCHEDULE,
  newsletterInputQuery,
  newsletterPipeline,
} from "../pipeline.js";

const NOW = new Date("2026-09-10T06:00:00.000Z");
const INFRA_INGEST = fileURLToPath(new URL("../../../../../../infra/ingest.ts", import.meta.url));

interface ParsedCron {
  readonly dayOfMonth: string;
  readonly dayOfWeek: string;
  readonly hour: number;
  readonly minute: number;
  readonly month: string;
}

function dailyScheduleScan(source: string): {
  readonly invalidDaily: readonly string[];
  readonly schedules: readonly ParsedCron[];
} {
  const invalidDaily: string[] = [];
  const schedules: ParsedCron[] = [];
  const matches = source.matchAll(/schedule:\s*"([^"]+)"/g);
  for (const match of matches) {
    const expression = match[1];
    if (!expression) continue;
    const fields = expression.trim().split(/\s+/);
    if (fields.length !== 5) continue;
    const [, hourField, dayOfMonth, month, dayOfWeek] = fields;
    const isDaily = dayOfMonth === "*" && month === "*" && dayOfWeek === "*";
    if (!isDaily) continue;
    if (hourField === "*") continue;
    const cron = parseNumericCron(expression);
    if (!cron) {
      invalidDaily.push(expression);
      continue;
    }
    schedules.push(cron);
  }
  return { invalidDaily, schedules };
}

function jobSchedule(source: string, jobName: string): string | undefined {
  const match = new RegExp(`name: "${jobName}"[\\s\\S]*?schedule: "([^"]+)"`).exec(source);
  return match?.[1];
}

function jobTimeZone(source: string, jobName: string): string | undefined {
  const match = new RegExp(`name: "${jobName}"[\\s\\S]*?timeZone: "([^"]+)"`).exec(source);
  return match?.[1];
}

function minutesOfDay(cron: ParsedCron): number {
  return cron.hour * 60 + cron.minute;
}

function parseNumericCron(expression: string): null | ParsedCron {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minuteField, hourField, dayOfMonth, month, dayOfWeek] = fields;
  if (!minuteField || !hourField || !dayOfMonth || !month || !dayOfWeek) return null;
  if (!/^\d+$/.test(minuteField) || !/^\d+$/.test(hourField)) return null;
  return {
    dayOfMonth,
    dayOfWeek,
    hour: Number(hourField),
    minute: Number(minuteField),
    month,
  };
}

describe("newsletterPipeline input", () => {
  it("does not use the ingest watermark", () => {
    expect(newsletterPipeline.useWatermark).toBe(false);
  });

  it("windows on published_at over the trailing 7 days", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.publishedSince).toBe("2026-09-03T06:00:00.000Z");
  });

  it("honours a since override as the published_at floor", () => {
    const query = newsletterInputQuery({ since: "2026-08-01T00:00:00Z" }, NOW);
    expect(query.publishedSince).toBe("2026-08-01T00:00:00Z");
  });

  it("reads the full week (not the default 100)", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.limit).toBe(1000);
  });

  it("uses the same content-type allowlist as the manual curate job", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.includeContentTypes).toEqual(NEWSLETTER_CONTENT_TYPES);
    expect(query.excludeContentTypes).toBeUndefined();
    expect(NEWSLETTER_CONTENT_TYPES).toEqual([
      "article",
      "community_video",
      "post",
      "tournament_result",
      "tweet",
      "vod_transcript",
    ]);
  });
});

describe("newsletter schedule regression", () => {
  const infraSource = readFileSync(INFRA_INGEST, "utf8");

  it("runs Thursday 14:00 UTC after every daily source scrape", () => {
    expect(NEWSLETTER_SCHEDULE).toBe("0 14 * * 4");
    expect(newsletterPipeline.schedule).toBe(NEWSLETTER_SCHEDULE);
    expect(jobSchedule(infraSource, "pokedojo-newsletter-weekly")).toBe(NEWSLETTER_SCHEDULE);
    expect(jobTimeZone(infraSource, "pokedojo-newsletter-weekly")).toBe("Etc/UTC");

    const newsletterCron = parseNumericCron(NEWSLETTER_SCHEDULE);
    expect(newsletterCron).not.toBeNull();
    if (!newsletterCron) return;
    expect(newsletterCron.dayOfWeek).toBe("4");

    const scan = dailyScheduleScan(infraSource);
    expect(scan.invalidDaily).toEqual([]);
    expect(scan.schedules.length).toBeGreaterThanOrEqual(15);
    const latestDaily = Math.max(...scan.schedules.map(minutesOfDay));
    expect(latestDaily).toBe(13 * 60);
    expect(minutesOfDay(newsletterCron)).toBeGreaterThan(latestDaily);
  });

  it("windows the trailing 7 days from a Thursday 14:00 UTC run", () => {
    const now = new Date("2026-12-17T14:00:00.000Z");
    const query = newsletterInputQuery({}, now);

    expect(query.publishedSince).toBe("2026-12-10T14:00:00.000Z");
    const publishedSince = query.publishedSince ?? "";

    const boundaries = [
      "2026-12-16T13:00:00.000Z",
      "2026-12-17T13:00:00.000Z",
    ];
    for (const boundary of boundaries) {
      expect(publishedSince <= boundary).toBe(true);
      expect(boundary <= now.toISOString()).toBe(true);
    }
    expect("2026-12-10T13:59:59.999Z" < publishedSince).toBe(true);
  });
});

describe("newsletter approval notification infrastructure", () => {
  const infraSource = readFileSync(INFRA_INGEST, "utf8");
  const webPackage = readFileSync(
    fileURLToPath(new URL("../../../../../../apps/web/package.json", import.meta.url)),
    "utf8",
  );
  const infraWeb = readFileSync(
    fileURLToPath(new URL("../../../../../../infra/web.ts", import.meta.url)),
    "utf8",
  );

  it("wires MailerSend and approval recipient secrets into the ingest service", () => {
    expect(infraSource).toContain(
      '{ name: "MAILERSEND_API_KEY", value: config.requireSecret("mailerSendApiKey") }',
    );
    expect(infraSource).toContain(
      '{ name: "MAILERSEND_FROM_EMAIL", value: config.requireSecret("mailerSendFromEmail") }',
    );
    expect(infraSource).toContain(
      '{ name: "NEWSLETTER_APPROVAL_EMAIL", value: config.requireSecret("alertEmail") }',
    );
  });

  it("keeps web free of MailerSend secrets and the email package", () => {
    expect(webPackage).not.toContain("@pokedojo/email");
    expect(infraWeb).not.toContain("MAILERSEND_API_KEY");
    expect(infraWeb).not.toContain("MAILERSEND_FROM_EMAIL");
    expect(infraWeb).not.toContain("NEWSLETTER_APPROVAL_EMAIL");
  });
});
