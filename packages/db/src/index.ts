import { Timestamp } from "@google-cloud/firestore";

import { getDb } from './firestore.js';

export { getDb, Timestamp };
export { COLLECTION_SCOPES, isScoped } from './collections.js';
export { WAITLIST_COLLECTION } from './firestore.js';
export type { UserDoc } from './firestore.js';

export { addToWaitlist } from './firestore.js';
export { ScenarioQueriesLive } from './queries/scenarios-firestore.js';

export { classifyFirestoreError, FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError, ScenarioNotFoundError, ScenarioQueries } from './queries/scenarios.js';
export {
  scenarioDocRef,
  SCENARIOS_COLLECTION,
  scenariosRef,
  USER_PROGRESS_COLLECTION,
  userProgressDocRef,
  userProgressRef,
} from './scenarios.js';

export type { ScenarioDoc, UserProgressDoc } from './schemas.js';
export { decodeScenarioDoc, decodeUserProgressDoc, ScenarioDocSchema, UserProgressDocSchema } from './schemas.js';
export { ScopedDb, ScopedDbLive } from './scoped-db.js';
