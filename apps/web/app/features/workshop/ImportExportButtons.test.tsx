import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ImportStatus } from "./ImportExportButtons";

const summary = (duplicates: number, orphaned = 0) =>
  ({ ok: true, value: { decks: 1, duplicates, games: 2, orphaned, versions: 3 } }) as const;

describe("ImportStatus", () => {
  it("reports the imported counts", () => {
    render(<ImportStatus result={summary(0)} />);
    expect(screen.getByRole("status")).toHaveTextContent("Imported 1 deck(s), 3 version(s), 2 game(s).");
    expect(screen.queryByText(/already in your Workshop/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/deck isn't in the backup/u)).not.toBeInTheDocument();
  });

  it("reports games skipped as duplicates", () => {
    render(<ImportStatus result={summary(4)} />);
    expect(screen.getByRole("status")).toHaveTextContent("Skipped 4 game(s) already in your Workshop.");
  });

  it("reports games skipped because their deck is missing", () => {
    render(<ImportStatus result={summary(0, 2)} />);
    expect(screen.getByRole("status")).toHaveTextContent("Skipped 2 game(s) whose deck isn't in the backup or your Workshop.");
  });
});
