import { describe, expect, it } from 'vitest';

import { computeGymLeaderProgressUpdate, computeProgressUpdate } from './progress.js';

describe('computeProgressUpdate', () => {
  const baseKata = { order: 2, slug: 'card-weakness' };

  describe('when no existing progress', () => {
    it('records graduation and advances unlock', () => {
      const result = computeProgressUpdate({
        existing: null,
        graduated: true,
        kata: baseKata,
      });

      expect(result.graduatedKatas).toEqual(['card-weakness']);
      expect(result.highestUnlocked).toBe(3);
      expect(result.beltEarned).toBe(false);
      expect(result.gymLeaderPassed).toBe(false);
      expect(result.gymLeaderAttempts).toBe(0);
      expect(result.lastActivityAt).toBeDefined();
    });

    it('does not advance unlock on failure', () => {
      const result = computeProgressUpdate({
        existing: null,
        graduated: false,
        kata: baseKata,
      });

      expect(result.graduatedKatas).toEqual([]);
      expect(result.highestUnlocked).toBe(2);
    });
  });

  describe('when existing progress', () => {
    const existing = {
      beltEarned: false,
      graduatedKatas: ['first-turn-rules'],
      gymLeaderAttempts: 0,
      gymLeaderPassed: false,
      highestUnlocked: 2,
      lastActivityAt: '2025-01-01T00:00:00.000Z',
    };

    it('appends new graduation without duplicating', () => {
      const result = computeProgressUpdate({
        existing,
        graduated: true,
        kata: baseKata,
      });

      expect(result.graduatedKatas).toEqual(['first-turn-rules', 'card-weakness']);
      expect(result.highestUnlocked).toBe(3);
    });

    it('does not duplicate if already graduated', () => {
      const existingWithKata = {
        ...existing,
        graduatedKatas: ['first-turn-rules', 'card-weakness'],
      };

      const result = computeProgressUpdate({
        existing: existingWithKata,
        graduated: true,
        kata: baseKata,
      });

      expect(result.graduatedKatas).toEqual(['first-turn-rules', 'card-weakness']);
    });

    it('preserves gymLeader state from existing', () => {
      const existingWithGym = {
        ...existing,
        beltEarned: true,
        gymLeaderAttempts: 2,
        gymLeaderPassed: true,
      };

      const result = computeProgressUpdate({
        existing: existingWithGym,
        graduated: false,
        kata: baseKata,
      });

      expect(result.gymLeaderAttempts).toBe(2);
      expect(result.gymLeaderPassed).toBe(true);
      expect(result.beltEarned).toBe(true);
    });

    it('never decreases highestUnlocked', () => {
      const existingAhead = {
        ...existing,
        highestUnlocked: 5,
      };

      const result = computeProgressUpdate({
        existing: existingAhead,
        graduated: true,
        kata: baseKata,
      });

      expect(result.highestUnlocked).toBe(5);
    });
  });
});

describe('computeGymLeaderProgressUpdate', () => {
  describe('when gym leader is passed', () => {
    it('marks gymLeaderPassed and beltEarned', () => {
      const existing = {
        beltEarned: false,
        graduatedKatas: ['kata-1', 'kata-2'],
        gymLeaderAttempts: 1,
        gymLeaderPassed: false,
        highestUnlocked: 3,
        lastActivityAt: '2025-01-01T00:00:00.000Z',
      };

      const result = computeGymLeaderProgressUpdate({
        existing,
        passed: true,
      });

      expect(result.gymLeaderPassed).toBe(true);
      expect(result.beltEarned).toBe(true);
      expect(result.gymLeaderAttempts).toBe(2);
      expect(result.graduatedKatas).toEqual(['kata-1', 'kata-2']);
    });
  });

  describe('when gym leader is failed', () => {
    it('increments attempts but does not earn belt', () => {
      const existing = {
        beltEarned: false,
        graduatedKatas: ['kata-1'],
        gymLeaderAttempts: 0,
        gymLeaderPassed: false,
        highestUnlocked: 2,
        lastActivityAt: '2025-01-01T00:00:00.000Z',
      };

      const result = computeGymLeaderProgressUpdate({
        existing,
        passed: false,
      });

      expect(result.gymLeaderPassed).toBe(false);
      expect(result.beltEarned).toBe(false);
      expect(result.gymLeaderAttempts).toBe(1);
    });
  });

  describe('when no existing progress', () => {
    it('starts fresh with attempt count 1', () => {
      const result = computeGymLeaderProgressUpdate({
        existing: null,
        passed: false,
      });

      expect(result.gymLeaderAttempts).toBe(1);
      expect(result.gymLeaderPassed).toBe(false);
      expect(result.beltEarned).toBe(false);
      expect(result.graduatedKatas).toEqual([]);
    });
  });
});
