/**
 * Content Auditor
 *
 * Audits a collection of resolved cards for ruleset legality.
 * Composes the legality checker and reprint finder to produce
 * an actionable audit report.
 */

import { Effect } from "effect";

import type { ResolvedCard } from "../card-registry/types.js";
import type { AuditedCard, AuditReport, AuditRuleset, ReprintInfo } from "./types.js";

import { CardRepository, type RepositoryError } from "../card-registry/repository.js";
import { checkLegality } from "./checker.js";
import { findReprints } from "./reprint-finder.js";

/**
 * Audit a list of resolved cards against a target ruleset.
 *
 * For each card that is not legal in the target ruleset:
 * - Looks up all reprints to see if a legal alternative exists
 * - Assigns severity: "ok" (legal), "warning" (rotated but has reprint), "error" (fully rotated)
 *
 * @returns AuditReport with overall status and per-card details
 */
export function auditCards(
  cards: readonly ResolvedCard[],
  ruleset: AuditRuleset,
): Effect.Effect<AuditReport, RepositoryError, CardRepository> {
  return Effect.gen(function* () {
    const auditedCards: AuditedCard[] = [];

    for (const card of cards) {
      const result = checkLegality(card);
      const isLegal =
        ruleset === "standard" ? result.isStandardLegal : result.isExpandedLegal;

      if (isLegal) {
        auditedCards.push({
          hasLegalReprint: false,
          isLegal: true,
          legalReprints: [],
          name: card.name,
          ref: card.ref,
          severity: "ok",
        });
      } else {
        // Find reprints to determine severity
        const allReprints = yield* findReprints(card.name);
        const legalReprints: readonly ReprintInfo[] = allReprints.filter((r) =>
          ruleset === "standard" ? r.isStandardLegal : true,
        );
        const hasLegalReprint = legalReprints.length > 0;

        auditedCards.push({
          hasLegalReprint,
          isLegal: false,
          legalReprints,
          name: card.name,
          ref: card.ref,
          severity: hasLegalReprint ? "warning" : "error",
        });
      }
    }

    const issues = auditedCards.filter((c) => c.severity !== "ok");
    const hasErrors = issues.some((c) => c.severity === "error");
    const hasWarnings = issues.some((c) => c.severity === "warning");

    const status = hasErrors ? "errors" : hasWarnings ? "warnings" : "pass";

    const errorCount = issues.filter((c) => c.severity === "error").length;
    const warningCount = issues.filter((c) => c.severity === "warning").length;

    let summary: string;
    if (status === "pass") {
      summary = `All ${cards.length} cards are legal in ${ruleset}.`;
    } else {
      const parts: string[] = [];
      if (errorCount > 0) parts.push(`${errorCount} fully rotated`);
      if (warningCount > 0) parts.push(`${warningCount} with legal reprints`);
      summary = `${issues.length} issue(s) found: ${parts.join(", ")}.`;
    }

    return { cards: auditedCards, issues, ruleset, status, summary };
  });
}
