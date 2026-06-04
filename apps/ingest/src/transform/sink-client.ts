/**
 * Shared Firestore client tag for all pipeline sinks.
 *
 * Replaces per-transformer tags (CardNormalizerFirestoreClient,
 * NewsletterFirestoreClient, DecisionTrainerFirestoreClient) with a single
 * unified dependency. Each sink still owns its serialization logic.
 */
import { Context } from "effect";

export interface SinkFirestoreClient {
  readonly db: FirebaseFirestore.Firestore;
}

export const SinkFirestoreClient = Context.GenericTag<SinkFirestoreClient>(
  "@pokedojo/SinkFirestoreClient",
);
