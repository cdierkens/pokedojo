/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mocks require type assertions */
import { describe, expect, it } from 'vitest';

import {
  classifyFirestoreError,
  FirestoreConnectionError,
  FirestorePermissionError,
  FirestoreUnknownError,
} from './scenarios.js';

function makeFirestoreError(codeName: string, message: string): Error {
  const err = new Error(message) as Error & { code: number; codeName: string };
  err.code = 1;
  err.codeName = codeName;
  return err;
}

describe('classifyFirestoreError', () => {
  it('classifies UNAVAILABLE as FirestoreConnectionError', () => {
    const err = makeFirestoreError('UNAVAILABLE', 'Connection lost');
    const result = classifyFirestoreError('loadBySlug', err);
    expect(result._tag).toBe('FirestoreConnectionError');
    expect((result as FirestoreConnectionError).operation).toBe('loadBySlug');
  });

  it('classifies DEADLINE_EXCEEDED as FirestoreConnectionError', () => {
    const err = makeFirestoreError('DEADLINE_EXCEEDED', 'Deadline exceeded');
    const result = classifyFirestoreError('saveProgress', err);
    expect(result._tag).toBe('FirestoreConnectionError');
    expect((result as FirestoreConnectionError).operation).toBe('saveProgress');
  });

  it('classifies CANCELLED as FirestoreConnectionError', () => {
    const err = makeFirestoreError('CANCELLED', 'Request cancelled');
    const result = classifyFirestoreError('loadProgress', err);
    expect(result._tag).toBe('FirestoreConnectionError');
  });

  it('classifies PERMISSION_DENIED as FirestorePermissionError', () => {
    const err = makeFirestoreError('PERMISSION_DENIED', 'Missing permissions');
    const result = classifyFirestoreError('loadByGym', err);
    expect(result._tag).toBe('FirestorePermissionError');
    expect((result as FirestorePermissionError).operation).toBe('loadByGym');
  });

  it('classifies UNAUTHENTICATED as FirestorePermissionError', () => {
    const err = makeFirestoreError('UNAUTHENTICATED', 'Not authenticated');
    const result = classifyFirestoreError('saveProgress', err);
    expect(result._tag).toBe('FirestorePermissionError');
  });

  it('classifies NOT_FOUND as FirestoreUnknownError', () => {
    const err = makeFirestoreError('NOT_FOUND', 'Resource not found');
    const result = classifyFirestoreError('loadBySlug', err);
    expect(result._tag).toBe('FirestoreUnknownError');
    expect((result as FirestoreUnknownError).operation).toBe('loadBySlug');
  });

  it('classifies UNKNOWN as FirestoreUnknownError', () => {
    const err = makeFirestoreError('UNKNOWN', 'Something went wrong');
    const result = classifyFirestoreError('loadBySlug', err);
    expect(result._tag).toBe('FirestoreUnknownError');
  });

  it('classifies non-Error objects as FirestoreUnknownError', () => {
    const result = classifyFirestoreError('loadBySlug', 'string error');
    expect(result._tag).toBe('FirestoreUnknownError');
    expect((result as FirestoreUnknownError).cause.message).toBe('string error');
  });

  it('includes database context in all error types', () => {
    const err = makeFirestoreError('PERMISSION_DENIED', 'No access');
    const result = classifyFirestoreError('loadBySlug', err);
    expect(result).toHaveProperty('context');
    expect(result).toHaveProperty('context.project', 'pokemon-496719');
    expect(result).toHaveProperty('context.database', '(default)');
    expect(result).toHaveProperty('context.environment', 'dev');
  });

  it('respects POKEDOJO_ENV for environment context', () => {
    const original = process.env.POKEDOJO_ENV;
    process.env.POKEDOJO_ENV = 'prod';
    const err = makeFirestoreError('UNAVAILABLE', 'Down');
    const result = classifyFirestoreError('loadBySlug', err);
    expect((result as FirestoreConnectionError).context?.environment).toBe('prod');
    process.env.POKEDOJO_ENV = original;
  });

  it('includes original error message in toString()', () => {
    const err = makeFirestoreError('PERMISSION_DENIED', 'Access denied for collection');
    const result = classifyFirestoreError('loadBySlug', err);
    expect(result.toString()).toContain('Access denied for collection');
    expect(result.toString()).toContain('loadBySlug');
  });
});
