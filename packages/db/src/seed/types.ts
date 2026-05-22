import { nanoid } from 'nanoid';

export interface SeedEntry<T> {
  collection: string;
  data: T;
  id?: string;
}

export const PREFIX_MAP: Record<string, string> = {
  gyms: 'gym_',
  scenarios: 'scn_',
  waitlist: 'usr_',
};

export function assertAllIds<T>(entries: SeedEntry<T>[]): string[] {
  const missing = entries
    .filter((e) => !e.id)
    .map((e) => {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- SeedEntry<T> generic, data is unknown
      const dataId = (e.data as Record<string, unknown>).id;
      return dataId ? `${e.collection}:${dataId}` : `${e.collection} (unknown)`;
    });
  return missing;
}

export function generateId(collection: string): string {
  const prefix = PREFIX_MAP[collection] ?? `${collection.slice(0, 3)}_`;
  return `${prefix}${nanoid(21)}`;
}
