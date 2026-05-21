import { Timestamp } from "@google-cloud/firestore";
import { getDb } from './firestore.js';

export { getDb, Timestamp };
export { WAITLIST_COLLECTION } from './firestore.js';
export type { UserDoc } from './firestore.js';
export { addToWaitlist } from './firestore.js';

export {
  SCENARIOS_COLLECTION,
  USER_PROGRESS_COLLECTION,
  scenariosRef,
  userProgressRef,
  scenarioDocRef,
  userProgressDocRef,
} from './scenarios.js';
export type { ScenarioDoc, UserProgressDoc } from './scenarios.js';

export { ScenarioQueries, ScenarioNotFoundError, FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError, classifyFirestoreError } from './queries/scenarios.js';
export { ScenarioQueriesLive } from './queries/scenarios-firestore.js';

export { ScopedDb, ScopedDbLive } from './scoped-db.js';
export { isScoped, COLLECTION_SCOPES } from './collections.js';
