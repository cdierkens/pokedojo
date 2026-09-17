import { resolveLiveAddressableSet } from "@pokedojo/logic";

export type LiveCodeSetResolution =
  | { readonly _tag: "ambiguous"; readonly tcgdexIds: readonly string[] }
  | { readonly _tag: "none" }
  | { readonly _tag: "resolved"; readonly doc: FirebaseFirestore.QueryDocumentSnapshot };

/**
 * Pick the Live-addressable set among `sets` docs sharing one liveCode.
 * Companion sets (tcgdexId prefixed by the parent's) defer to the parent.
 */
export function resolveSetDocForLiveCode(
  docs: readonly FirebaseFirestore.QueryDocumentSnapshot[],
): LiveCodeSetResolution {
  const candidates = docs.map((doc) => {
    const data = doc.data();
    return { doc, tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id };
  });
  const resolution = resolveLiveAddressableSet(candidates);
  if (resolution._tag === "resolved") return { _tag: "resolved", doc: resolution.set.doc };
  return resolution;
}
