import { db } from './index.js';

// Collection names
export const SCENARIOS_COLLECTION = 'scenarios';
export const USER_PROGRESS_COLLECTION = 'user_progress';

// Document types
export interface ScenarioDoc {
  gymSlug: string;
  order: number;
  definition: Record<string, unknown>; // XState machine definition as JSON
  version: number;
  createdAt: Date;
}

export interface UserProgressDoc {
  sessionId: string;
  scenarioSlug: string;
  snapshot: Record<string, unknown> | null; // XState getPersistedSnapshot()
  completed: boolean;
  completedAt: Date | null;
}

// Collection references (typed helpers)
export const scenariosRef = db.collection(SCENARIOS_COLLECTION);
export const userProgressRef = db.collection(USER_PROGRESS_COLLECTION);

// Document reference helpers
export const scenarioDocRef = (slug: string) => scenariosRef.doc(slug);
export const userProgressDocRef = (sessionId: string, scenarioSlug: string) =>
  userProgressRef.doc(`${sessionId}_${scenarioSlug}`);
