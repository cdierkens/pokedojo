import { nanoid } from 'nanoid';

export interface SeedEntry<T> {
  collection: string;
  data: T;
  id?: string;
}

export const PREFIX_MAP: Record<string, string> = {
  belts: 'blt_',
  gyms: 'gym_',
  katas: 'kat_',
  scenarios: 'scn_',
  waitlist: 'usr_',
};

export function assertAllIds<T>(entries: SeedEntry<T>[]): string[] {
  return entries
    .filter((entry) => !entry.id)
    .map((entry) => {
      const dataId = getSeedDataId(entry.data);
      return dataId ? `${entry.collection}:${dataId}` : `${entry.collection} (unknown)`;
    });
}

export function generateId(collection: string): string {
  const prefix = PREFIX_MAP[collection] ?? `${collection.slice(0, 3)}_`;
  return `${prefix}${nanoid(21)}`;
}

export function getSeedDataId(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) {
    return undefined;
  }

  const id = Object.getOwnPropertyDescriptor(data, 'id')?.value;
  if (typeof id === 'string') return id;

  // Katas and Belts use `slug` as their business identifier — fall back to it
  // so apply-ids can locate the source file when `data.id` is absent.
  const slug = Object.getOwnPropertyDescriptor(data, 'slug')?.value;
  return typeof slug === 'string' ? slug : undefined;
}
