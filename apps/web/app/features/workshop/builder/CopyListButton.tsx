import { Button, Callout } from "@pokedojo/ui";
import { Effect } from "effect";
import { useEffect, useRef, useState } from "react";

import { writeDecklistToClipboard } from "~/features/decklist/clipboard";

type CopyState = "copied" | "copying" | "error" | "idle";

export function CopyListButton({ copyText }: { readonly copyText: string }) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const copiedTimeoutRef = useRef<null | ReturnType<typeof setTimeout>>(null);

  useEffect(
    () => () => {
      if (copiedTimeoutRef.current !== null) clearTimeout(copiedTimeoutRef.current);
    },
    [],
  );

  const handleCopy = () => {
    if (copiedTimeoutRef.current !== null) clearTimeout(copiedTimeoutRef.current);
    setCopyState("copying");
    void Effect.runPromise(
      writeDecklistToClipboard(copyText).pipe(
        Effect.match({
          onFailure: () => setCopyState("error"),
          onSuccess: () => {
            setCopyState("copied");
            copiedTimeoutRef.current = setTimeout(() => setCopyState("idle"), 2_000);
          },
        }),
      ),
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {copyState === "copied" ? (
          <span aria-live="polite" className="text-sm font-semibold text-status-positive">
            Copied
          </span>
        ) : null}
        <Button isLoading={copyState === "copying"} onClick={handleCopy} size="sm" type="button" variant="outline">
          Copy list
        </Button>
      </div>
      {copyState === "error" ? (
        <Callout title="Couldn't copy decklist" variant="critical">
          Your browser blocked clipboard access.
        </Callout>
      ) : null}
    </div>
  );
}
