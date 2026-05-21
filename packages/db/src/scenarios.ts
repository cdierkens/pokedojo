import { getDb } from './firestore.js';

export const SCENARIOS_COLLECTION = 'scenarios';
export const USER_PROGRESS_COLLECTION = 'user_progress';

export interface ScenarioDoc {
  _id: string;
  createdAt: Date;
  definition: Record<string, unknown>;
  environment?: 'dev' | 'prod';
  gymSlug: string;
  order: number;
  slug: string;
  version: number;
}

export interface UserProgressDoc {
  completed: boolean;
  completedAt: Date | null;
  environment?: 'dev' | 'prod';
  scenarioSlug: string;
  sessionId: string;
  snapshot: null | Record<string, unknown>;
}

export const scenariosRef = () => getDb().collection(SCENARIOS_COLLECTION);
export const userProgressRef = () => getDb().collection(USER_PROGRESS_COLLECTION);

export const scenarioDocRef = (id: string) => scenariosRef().doc(id);
export const userProgressDocRef = (sessionId: string, scenarioSlug: string) =>
  userProgressRef().doc(`${sessionId}_${scenarioSlug}`);
