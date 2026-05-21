import { nanoid } from 'nanoid';

export interface SeedEntry<T> {
  id?: string;
  collection: string;
  data: T;
}

export const PREFIX_MAP: Record<string, string> = {
  scenarios: 'scn_',
  gyms: 'gym_',
  waitlist: 'usr_',
};

export function generateId(collection: string): string {
  const prefix = PREFIX_MAP[collection] ?? `${collection.slice(0, 3)}_`;
  return `${prefix}${nanoid(21)}`;
}

export function assertAllIds<T>(entries: SeedEntry<T>[]): string[] {
  const missing = entries
    .filter((e) => !e.id)
    .map((e) => {
      const dataId = (e.data as Record<string, unknown>).id;
      return dataId ? `${e.collection}:${dataId}` : `${e.collection} (unknown)`;
    });
  return missing;
}
