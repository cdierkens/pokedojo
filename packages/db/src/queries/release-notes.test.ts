import { describe, expect, it } from 'vitest';

import {
  ReleaseNoteAlreadyPublishedError,
  ReleaseNoteNotFoundError,
  ReleaseNotePublishConflictError,
} from './release-notes.js';

describe('release notes errors', () => {
  it('formats ReleaseNoteNotFoundError', () => {
    const error = new ReleaseNoteNotFoundError('v0.19.3');

    expect(error.toString()).toBe('ReleaseNoteNotFoundError: release note "v0.19.3" not found');
    expect(error._tag).toBe('ReleaseNoteNotFoundError');
    expect(error.tag).toBe('v0.19.3');
    expect(error).toBeInstanceOf(ReleaseNoteNotFoundError);
    expect(error).toBeInstanceOf(Error);
  });

  it('formats ReleaseNoteAlreadyPublishedError', () => {
    const error = new ReleaseNoteAlreadyPublishedError('v0.19.3');

    expect(error.toString()).toBe('Release note "v0.19.3" is already published.');
    expect(error._tag).toBe('ReleaseNoteAlreadyPublishedError');
    expect(error.tag).toBe('v0.19.3');
    expect(error).toBeInstanceOf(ReleaseNoteAlreadyPublishedError);
    expect(error).toBeInstanceOf(Error);
  });

  it('keeps ReleaseNotePublishConflictError message in toString', () => {
    const error = new ReleaseNotePublishConflictError({
      message: 'Release note "v0.19.3" is already published.',
      tag: 'v0.19.3',
    });

    expect(error.toString()).toBe('Release note "v0.19.3" is already published.');
    expect(error._tag).toBe('ReleaseNotePublishConflictError');
    expect(error.tag).toBe('v0.19.3');
    expect(error.message).toBe('Release note "v0.19.3" is already published.');
    expect(error).toBeInstanceOf(ReleaseNotePublishConflictError);
    expect(error).toBeInstanceOf(Error);
  });
});
