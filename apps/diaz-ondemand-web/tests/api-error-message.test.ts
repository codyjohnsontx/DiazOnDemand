import { describe, expect, it } from 'vitest';
import { ApiError, messageFrom } from '../lib/api-shared';

describe('messageFrom', () => {
  it('reads the sentence out of a refused save, without the status or the JSON around it', () => {
    const detail = '{"message":"Enter a playback ID.","error":"Bad Request","statusCode":400}';

    expect(messageFrom(new ApiError(`400 ${detail}`, 400, detail), 'fallback')).toBe(
      'Enter a playback ID.',
    );
  });

  it('falls back when the answer carries no sentence', () => {
    expect(messageFrom(new ApiError('502 <html>', 502, '<html>'), 'fallback')).toBe('fallback');
    expect(messageFrom(new Error('Failed to fetch'), 'fallback')).toBe('fallback');
  });
});
