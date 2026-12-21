import { Button, Input } from "@pokedojo/ui";
import { Download, Upload } from "lucide-react";
import { useRef } from "react";
import { Form, useFetcher } from "react-router";

import type { ActionResult } from "~/lib/workshop.server";

import { track } from "~/lib/analytics";

import type { ImportSummary } from "./import-bundle";

export const EXPORT_PATH = "/toolbelt/workshop/export.json";

/**
 * Backup controls. Export is a plain document request to the resource route
 * so the browser saves the attachment; import posts the file to the index
 * action and reports its outcome inline.
 */
export function ImportExportButtons({ disabled = false }: { readonly disabled?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const fetcher = useFetcher<ActionResult<ImportSummary>>();
  const isImporting = fetcher.state !== "idle";

  const handleFile = (file: File) => {
    const body = new FormData();
    body.set("intent", "import-bundle");
    body.set("bundle", file);
    void fetcher.submit(body, { encType: "multipart/form-data", method: "post" });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Form
          action={EXPORT_PATH}
          method="get"
          onSubmit={() => track("deck-export")}
          reloadDocument
        >
          <Button disabled={disabled} size="sm" type="submit" variant="secondary">
            <Download className="h-4 w-4" />
            Export
          </Button>
        </Form>
        <Button
          disabled={disabled}
          isLoading={isImporting}
          onClick={() => fileRef.current?.click()}
          size="sm"
          type="button"
          variant="secondary"
        >
          {isImporting ? null : <Upload className="h-4 w-4" />}
          {isImporting ? "Importing…" : "Import"}
        </Button>
        <Input
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
            e.target.value = "";
          }}
          ref={fileRef}
          type="file"
        />
      </div>
      <ImportStatus result={fetcher.state === "idle" ? fetcher.data : undefined} />
    </div>
  );
}

export function ImportStatus({ result }: { readonly result: ActionResult<ImportSummary> | undefined }) {
  if (result === undefined) return null;
  if (!result.ok) {
    return (
      <p className="text-xs text-status-critical" role="alert">
        Import failed: {result.error}
      </p>
    );
  }
  const { decks, duplicates, games, orphaned, versions } = result.value;
  return (
    <p className="text-xs text-content-subtle" role="status">
      Imported {decks} deck(s), {versions} version(s), {games} game(s).
      {duplicates > 0 ? ` Skipped ${duplicates} game(s) already in your Workshop.` : null}
      {orphaned > 0 ? ` Skipped ${orphaned} game(s) whose deck isn't in the backup or your Workshop.` : null}
    </p>
  );
}
