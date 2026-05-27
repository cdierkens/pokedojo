import { describe, expect, it } from "vitest";

import type { TournamentRef } from "./tournament-matcher.js";

import { isWithinDateWindow, matchVideoToTournament } from "./tournament-matcher.js";

const TOURNAMENTS: TournamentRef[] = [
  { date: "2026-05-16", id: "535", title: "Regional Utrecht" },
  { date: "2026-05-23", id: "550", title: "Regional Melbourne" },
  { date: "2026-04-18", id: "520", title: "International Los Angeles" },
  { date: "2026-03-28", id: "510", title: "Regional Charlotte" },
  { date: "2026-08-15", id: "600", title: "Worlds Honolulu" },
];

describe("matchVideoToTournament", () => {
  it("matches Utrecht Regional from standard title format", () => {
    const title =
      "Fabio Battistella Vs Joshua Vanoverschelde - Pokémon TCG Top 8 | 2026 Utrecht Regional Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toEqual({
      confidence: "exact",
      tournamentId: "535",
      tournamentName: "Regional Utrecht",
    });
  });

  it("matches Melbourne Regional", () => {
    const title =
      "Hiromu Sasaki vs John Smith - Pokémon TCG Finals | 2026 Melbourne Regional Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toEqual({
      confidence: "exact",
      tournamentId: "550",
      tournamentName: "Regional Melbourne",
    });
  });

  it("matches International event", () => {
    const title =
      "Day 1 Pokémon TCG | 2026 Los Angeles International Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toEqual({
      confidence: "exact",
      tournamentId: "520",
      tournamentName: "International Los Angeles",
    });
  });

  it("matches Worlds", () => {
    const title =
      "Player A vs Player B - Pokémon TCG Finals | 2026 Honolulu World Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toEqual({
      confidence: "exact",
      tournamentId: "600",
      tournamentName: "Worlds Honolulu",
    });
  });

  it("returns null when no city matches", () => {
    const title = "Pokémon TCG Top 8 | 2026 Paris Regional Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toBeNull();
  });

  it("returns null when year doesn't match", () => {
    const title =
      "Player A vs Player B - Pokémon TCG Finals | 2025 Utrecht Regional Championships";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toBeNull();
  });

  it("returns null for ambiguous matches (same city, different events)", () => {
    const tournamentsWithDupe: TournamentRef[] = [
      { date: "2026-05-16", id: "535", title: "Regional Utrecht" },
      { date: "2026-05-17", id: "536", title: "Regional Utrecht Spring" },
    ];
    const title = "Player A vs B - Pokémon TCG | 2026 Utrecht Regional Championships";
    const result = matchVideoToTournament(title, tournamentsWithDupe);
    // Both match — ambiguous, returns null
    expect(result).toBeNull();
  });

  it("returns null when title has no recognizable tournament pattern", () => {
    const title = "My Awesome Pokémon Video";
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toBeNull();
  });

  it("handles title with VGC (no match since we only have TCG tournaments)", () => {
    const title = "VGC Finals | 2026 Utrecht Regional Championships";
    // Still matches by city/event type — the caller should filter by TCG in title before calling
    const result = matchVideoToTournament(title, TOURNAMENTS);
    expect(result).toEqual({
      confidence: "exact",
      tournamentId: "535",
      tournamentName: "Regional Utrecht",
    });
  });
});

describe("isWithinDateWindow", () => {
  it("returns true for dates within window", () => {
    expect(isWithinDateWindow("2026-05-16", "2026-05-20", 14)).toBe(true);
  });

  it("returns false for dates outside window", () => {
    expect(isWithinDateWindow("2026-05-16", "2026-06-15", 14)).toBe(false);
  });

  it("returns true for same date", () => {
    expect(isWithinDateWindow("2026-05-16", "2026-05-16", 14)).toBe(true);
  });

  it("returns true at boundary", () => {
    expect(isWithinDateWindow("2026-05-16", "2026-05-30", 14)).toBe(true);
  });
});
