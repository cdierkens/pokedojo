import type { UserBeltProgress } from '@pokedojo/types';

interface ComputeGymLeaderInput {
  readonly existing: null | UserBeltProgress;
  readonly passed: boolean;
}

interface ComputeProgressInput {
  readonly existing: null | UserBeltProgress;
  readonly graduated: boolean;
  readonly kata: { readonly order: number; readonly slug: string };
}

export function computeGymLeaderProgressUpdate(input: ComputeGymLeaderInput): UserBeltProgress {
  const { existing, passed } = input;
  const attempts = (existing?.gymLeaderAttempts ?? 0) + 1;

  return {
    beltEarned: passed || (existing?.beltEarned ?? false),
    graduatedKatas: existing?.graduatedKatas ? [...existing.graduatedKatas] : [],
    gymLeaderAttempts: attempts,
    gymLeaderPassed: passed || (existing?.gymLeaderPassed ?? false),
    highestUnlocked: existing?.highestUnlocked ?? 0,
    lastActivityAt: new Date().toISOString(),
  };
}

export function computeProgressUpdate(input: ComputeProgressInput): UserBeltProgress {
  const { existing, graduated, kata } = input;

  const graduatedKatas = existing?.graduatedKatas
    ? [...existing.graduatedKatas]
    : [];

  if (graduated && !graduatedKatas.includes(kata.slug)) {
    graduatedKatas.push(kata.slug);
  }

  const nextUnlocked = graduated ? kata.order + 1 : kata.order;
  const highestUnlocked = Math.max(existing?.highestUnlocked ?? 0, nextUnlocked);

  return {
    beltEarned: existing?.beltEarned ?? false,
    graduatedKatas,
    gymLeaderAttempts: existing?.gymLeaderAttempts ?? 0,
    gymLeaderPassed: existing?.gymLeaderPassed ?? false,
    highestUnlocked,
    lastActivityAt: new Date().toISOString(),
  };
}
