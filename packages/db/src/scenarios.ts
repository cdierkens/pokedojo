import { db } from './firestore.js';

export const SCENARIOS_COLLECTION = 'scenarios';
export const USER_PROGRESS_COLLECTION = 'user_progress';

export interface ScenarioDoc {
  gymSlug: string;
  order: number;
  definition: Record<string, unknown>;
  version: number;
  createdAt: Date;
}

export interface UserProgressDoc {
  sessionId: string;
  scenarioSlug: string;
  snapshot: Record<string, unknown> | null;
  completed: boolean;
  completedAt: Date | null;
}

export const scenariosRef = db.collection(SCENARIOS_COLLECTION);
export const userProgressRef = db.collection(USER_PROGRESS_COLLECTION);

export const scenarioDocRef = (slug: string) => scenariosRef.doc(slug);
export const userProgressDocRef = (sessionId: string, scenarioSlug: string) =>
  userProgressRef.doc(`${sessionId}_${scenarioSlug}`);
