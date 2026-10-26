/**
 * Legality Types
 *
 * Types for legality checking, reprint analysis, and content auditing.
 */

import type { CardReference, LegalityStatus, ResolvedCard } from "../card-registry/types.js";

/** A card that has been audited for content validity */
export interface AuditedCard {
  /** If rotated: are there any Standard-legal reprints? */
  readonly hasLegalReprint: boolean;
  /** Whether this card is legal in the target ruleset */
  readonly isLegal: boolean;
  /** Legal reprints (if any) */
  readonly legalReprints: readonly ReprintInfo[];
  /** Card name */
  readonly name: string;
  /** The card reference */
  readonly ref: CardReference;
  /** Severity: "ok" | "warning" (has reprint) | "error" (fully rotated) */
  readonly severity: "error" | "ok" | "warning";
}

/** Input to the content auditor: a resolved card with its legality */
export type AuditInput = ResolvedCard;

/** Full audit report for a piece of content */
export interface AuditReport {
  /** All audited cards */
  readonly cards: readonly AuditedCard[];
  /** Cards that have issues (warning or error) */
  readonly issues: readonly AuditedCard[];
  /** Target ruleset for the audit */
  readonly ruleset: AuditRuleset;
  /** Overall status */
  readonly status: "errors" | "pass" | "warnings";
  /** Human-readable summary */
  readonly summary: string;
}

/** Audit target ruleset */
export type AuditRuleset = "expanded" | "standard";

/** Result of checking a single card's legality */
export interface LegalityResult {
  /** Whether this specific print is Expanded-legal */
  readonly isExpandedLegal: boolean;
  /** Whether this specific print is Standard-legal */
  readonly isStandardLegal: boolean;
  /** Current legality status */
  readonly legality: LegalityStatus;
  /** Card name */
  readonly name: string;
  /** The card that was checked */
  readonly ref: CardReference;
}

/** Information about a reprint of a card */
export interface ReprintInfo {
  /** Whether this reprint is Standard-legal */
  readonly isStandardLegal: boolean;
  /** Reference to the reprint */
  readonly ref: CardReference;
  /** Set this reprint is from */
  readonly setName: string;
}
