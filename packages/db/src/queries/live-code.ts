import { resolveLiveAddressableSet } from "@pokedojo/logic";

export type LiveCodeSetResolution =
  | { readonly _tag: "ambiguous"; readonly tcgdexIds: readonly string[] }
  | { readonly _tag: "none" }
  | { readonly _tag: "resolved"; readonly doc: FirebaseFirestore.QueryDocumentSnapshot };

/**
 * Pick the Live-addressable set among `sets` docs sharing one liveCode.
 * Companion sets (tcgdexId prefixed by the parent's) defer to the parent.
 * While the id migration is mid-flight a set may exist under both its old
 * live-code key and its tcgdexId key; those are one set, and the tcgdexId-keyed
 * doc wins. Docs with a blank tcgdexId are ignored.
 */
export function resolveSetDocForLiveCode(
  docs: readonly FirebaseFirestore.QueryDocumentSnapshot[],
): LiveCodeSetResolution {
  const byTcgdexId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const doc of docs) {
    const data = doc.data();
    const tcgdexId = typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id;
    if (tcgdexId === "") continue;
    const current = byTcgdexId.get(tcgdexId);
    if (current === undefined || doc.id === tcgdexId) byTcgdexId.set(tcgdexId, doc);
  }
  const candidates = [...byTcgdexId].map(([tcgdexId, doc]) => ({ doc, tcgdexId }));
  const resolution = resolveLiveAddressableSet(candidates);
  if (resolution._tag === "resolved") return { _tag: "resolved", doc: resolution.set.doc };
  return resolution;
}
