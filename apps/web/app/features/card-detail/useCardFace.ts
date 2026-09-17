import type { CardFace, CardReference } from "@pokedojo/logic";

import { CardFaceSchema } from "@pokedojo/types";
import { Schema } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";

import { cardCacheKey, getCachedCard, setCachedCard } from "./card-cache";

export type CardFaceStatus = "error" | "idle" | "loading" | "success";

export interface UseCardFaceResult {
  card: CardFace | null;
  status: CardFaceStatus;
}

const decodeCardFace = Schema.decodeUnknownSync(CardFaceSchema, { onExcessProperty: "ignore" });

/**
 * Resolves a card face by reference. Returns instantly from the module cache
 * when present; otherwise fetches the JSON resource route. Because this hook is
 * mounted only while a HoverCard preview is open, the fetch is lazy per card.
 * No retry API: each open of the preview remounts the hook and re-fetches.
 */
export function useCardFace(ref: CardReference, path?: string): UseCardFaceResult {
  const pagePath = path ?? `/cards/${ref.setCode}/${ref.collectorNumber}`;
  const key = path === undefined ? cardCacheKey(ref) : pagePath;
  const cached = getCachedCard(key);
  const [card, setCard] = useState<CardFace | null>(cached);
  const [status, setStatus] = useState<CardFaceStatus>(cached ? "success" : "idle");
  const attemptRef = useRef(0);

  const load = useCallback(() => {
    const hit = getCachedCard(key);
    if (hit !== null) {
      setCard(hit);
      setStatus("success");
      return;
    }
    setStatus("loading");
    const attemptId = attemptRef.current + 1;
    attemptRef.current = attemptId;

    fetch(`${pagePath}.json`)
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((raw: unknown) => {
        if (raw === null) {
          if (attemptRef.current === attemptId) setStatus("error");
          return;
        }
        const decoded = decodeCardFace(raw);
        setCachedCard(key, decoded);
        if (attemptRef.current === attemptId) {
          setCard(decoded);
          setStatus("success");
        }
      })
      .catch(() => {
        if (attemptRef.current === attemptId) setStatus("error");
      });
  }, [key, pagePath]);

  useEffect(() => {
    load();
  }, [load]);

  return { card, status };
}
