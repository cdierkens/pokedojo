/** `{tcgdexSetId}-{localId}`, localId verbatim. */
export function cardDocId(tcgdexSetId: string, localId: string): string {
  return `${tcgdexSetId}-${localId}`;
}

/** Split a card doc id on the last dash; set ids may contain dashes. */
export function splitCardDocId(
  docId: string,
): null | { readonly localId: string; readonly tcgdexSetId: string } {
  const idx = docId.lastIndexOf("-");
  if (idx <= 0 || idx === docId.length - 1) return null;
  return {
    localId: docId.slice(idx + 1),
    tcgdexSetId: docId.slice(0, idx),
  };
}
