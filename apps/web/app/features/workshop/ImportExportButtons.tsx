import type { DeckVersion, Game } from "@pokedojo/types";

import { migrateDeckVersion, WorkspaceStore } from "@pokedojo/logic";
import { DeckSchema, GameSchema } from "@pokedojo/types";
import { Button, Input } from "@pokedojo/ui";
import { Effect, Either, Schema } from "effect";
import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { runWorkshop } from "~/lib/run-workshop";

const ExportBundle = Schema.Struct({
  decks: Schema.Array(DeckSchema),
  exportedAt: Schema.Number,
  games: Schema.Array(GameSchema),
  version: Schema.Literal(2),
  versions: Schema.Array(Schema.Unknown),
});

type ExportBundleT = Schema.Schema.Type<typeof ExportBundle>;

async function exportBundle(): Promise<ExportBundleT> {
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const decks = yield* store.listDecks;
      const allGames: Game[] = [];
      const allVersions: DeckVersion[] = [];
      for (const deck of decks) {
        const versions = yield* store.listVersionsForDeck(deck.id);
        const games = yield* store.listGamesForDeck(deck.id);
        for (const v of versions) allVersions.push(v);
        for (const g of games) allGames.push(g);
      }
      const bundle: ExportBundleT = {
        decks,
        exportedAt: Date.now(),
        games: allGames,
        version: 2,
        versions: allVersions,
      };
      return bundle;
    }),
  );
}

function importBundleEffect(raw: unknown) {
  return Effect.gen(function* () {
    const bundle = yield* Schema.decodeUnknown(ExportBundle)(raw);
    const versions = yield* Effect.all(
      bundle.versions.map((version) => migrateDeckVersion(version)),
    );
    yield* Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      for (const deck of bundle.decks) {
        yield* store.saveDeck(deck);
      }
      for (const version of versions) {
        yield* store.saveDeckVersion(version);
      }
      for (const game of bundle.games) {
        yield* store.saveGame(game);
      }
    });
    return {
      decks: bundle.decks.length,
      games: bundle.games.length,
      versions: versions.length,
    };
  });
}

function parseJsonEffect(text: string) {
  return Effect.try({
    catch: (cause) =>
      new SyntaxError(cause instanceof Error ? cause.message : "invalid JSON"),
    try: () => JSON.parse(text),
  });
}

// eslint-disable-next-line perfectionist/sort-modules -- Export at bottom; helpers scoped to this component.
export function ImportExportButtons({ onImport }: { onImport?: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<null | string>(null);

  const handleExport = async () => {
    setStatus(null);
    const bundle = await exportBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pokedojo-workshop-${new Date(bundle.exportedAt).toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Exported ${bundle.decks.length} deck(s), ${bundle.games.length} game(s).`);
  };

  const handleFile = async (file: File) => {
    setStatus(null);
    const text = await file.text();
    const program = parseJsonEffect(text).pipe(
      Effect.flatMap((raw) => importBundleEffect(raw)),
    );
    const outcome = await runWorkshop(Effect.either(program));
    if (Either.isRight(outcome)) {
      setStatus(
        `Imported ${outcome.right.decks} deck(s), ${outcome.right.versions} version(s), ${outcome.right.games} game(s).`,
      );
      onImport?.();
    } else {
      const err = outcome.left;
      const msg =
        err instanceof Error ? err.message : JSON.stringify(err, null, 2);
      setStatus(`Import failed: ${msg}`);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button
          onClick={handleExport}
          size="sm"
          type="button"
          variant="secondary"
        >
          <Download className="h-4 w-4" />
          Export
        </Button>
        <Button
          onClick={() => fileRef.current?.click()}
          size="sm"
          type="button"
          variant="secondary"
        >
          <Upload className="h-4 w-4" />
          Import
        </Button>
        <Input
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = "";
          }}
          ref={fileRef}
          type="file"
        />
      </div>
      {status && (
        <p className="text-xs text-content-subtle" role="status">
          {status}
        </p>
      )}
    </div>
  );
}

