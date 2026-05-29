/**
 * TDD tests for VOD title parser.
 * Extracts player names from YouTube video titles of Pokémon TCG tournament VODs.
 *
 * Common title formats from official Pokémon TCG channels:
 * - "Player A vs Player B - Pokémon TCG Top 8 | 2026 Utrecht Regional Championships"
 * - "Tord Reklev vs Andrew Hedrick | NAIC 2024 Finals"
 * - "Isaiah Bradner vs Azul Garcia Griego NAIC 2024"
 * - "Player A Vs. Player B | Event"
 */
import { describe, expect, it } from "vitest";

import { parsePlayersFromTitle } from "../title-parser.js";

describe("parsePlayersFromTitle", () => {
  // ---------------------------------------------------------------------------
  // Standard formats
  // ---------------------------------------------------------------------------

  it("parses 'Player A vs Player B | Event' format", () => {
    const result = parsePlayersFromTitle("Tord Reklev vs Andrew Hedrick | NAIC 2024 Finals");
    expect(result).toEqual({ player1: "Tord Reklev", player2: "Andrew Hedrick" });
  });

  it("parses 'Player A Vs Player B - Context | Event' format", () => {
    const result = parsePlayersFromTitle(
      "Fabio Battistella Vs Joshua Vanoverschelde - Pokémon TCG Top 8 | 2026 Utrecht Regional Championships",
    );
    expect(result).toEqual({ player1: "Fabio Battistella", player2: "Joshua Vanoverschelde" });
  });

  it("parses 'Player A vs Player B Event Year' (no separator)", () => {
    const result = parsePlayersFromTitle("Isaiah Bradner vs Azul Garcia Griego NAIC 2024");
    expect(result).toEqual({ player1: "Isaiah Bradner", player2: "Azul Garcia Griego" });
  });

  it("handles 'vs.' with period", () => {
    const result = parsePlayersFromTitle("John Smith vs. Jane Doe | Worlds 2024 Finals");
    expect(result).toEqual({ player1: "John Smith", player2: "Jane Doe" });
  });

  it("handles 'VS' uppercase", () => {
    const result = parsePlayersFromTitle("John Smith VS Jane Doe | Worlds 2024");
    expect(result).toEqual({ player1: "John Smith", player2: "Jane Doe" });
  });

  // ---------------------------------------------------------------------------
  // Edge cases
  // ---------------------------------------------------------------------------

  it("trims whitespace from player names", () => {
    const result = parsePlayersFromTitle("  Player A   vs   Player B  | Event");
    expect(result).toEqual({ player1: "Player A", player2: "Player B" });
  });

  it("handles hyphenated last names", () => {
    const result = parsePlayersFromTitle("Jean-Pierre Dupont vs Maria Santos-Garcia | Event 2024");
    expect(result).toEqual({ player1: "Jean-Pierre Dupont", player2: "Maria Santos-Garcia" });
  });

  it("strips 'Pokémon TCG' prefix before player names", () => {
    const result = parsePlayersFromTitle("Pokémon TCG - Alex Schemanske vs Ian Robb | 2024 NAIC Day 2");
    expect(result).toEqual({ player1: "Alex Schemanske", player2: "Ian Robb" });
  });

  it("returns null when no 'vs' separator found", () => {
    const result = parsePlayersFromTitle("2024 NAIC Day 1 Stream");
    expect(result).toBeNull();
  });

  it("returns null for empty string", () => {
    const result = parsePlayersFromTitle("");
    expect(result).toBeNull();
  });

  it("handles three-word names (first middle last)", () => {
    const result = parsePlayersFromTitle("Azul Garcia Griego vs Caleb Rogerson | NAIC 2024 Top 4");
    expect(result).toEqual({ player1: "Azul Garcia Griego", player2: "Caleb Rogerson" });
  });

  it("stops player2 name at pipe separator", () => {
    const result = parsePlayersFromTitle("Player A vs Player B | Some Long Event Name 2024 Finals");
    expect(result).toEqual({ player1: "Player A", player2: "Player B" });
  });

  it("stops player2 name at dash separator", () => {
    const result = parsePlayersFromTitle("Player A vs Player B - TCG Masters | Event");
    expect(result).toEqual({ player1: "Player A", player2: "Player B" });
  });
});
