import { describe, expect, it } from 'vitest';
import { BadRequestError } from '@streambox/common-exception';
import { compareSemver, parseSemver, selectVersion } from '../src/api-version';

const handlers = { '1.0.0': 'v1', '2.0.0': 'v2' };

describe('semantic API versioning', () => {
  it('parses partial versions', () => {
    expect(parseSemver('1')).toEqual({ major: 1, minor: 0, patch: 0 });
    expect(parseSemver('1.2')).toEqual({ major: 1, minor: 2, patch: 0 });
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(parseSemver('abc')).toBeUndefined();
  });

  it('compares versions', () => {
    expect(compareSemver({ major: 1, minor: 0, patch: 0 }, { major: 2, minor: 0, patch: 0 })).toBeLessThan(0);
  });

  it('selects the requested version', () => {
    expect(selectVersion('1.0.0', handlers)).toEqual({ version: '1.0.0', handler: 'v1' });
    expect(selectVersion('2', handlers)).toEqual({ version: '2.0.0', handler: 'v2' });
  });

  it('defaults to the highest version when none is requested', () => {
    expect(selectVersion(undefined, handlers).handler).toBe('v2');
  });

  it('rejects invalid and unsupported versions with a 400', () => {
    expect(() => selectVersion('9.0.0', handlers)).toThrow(BadRequestError);
    expect(() => selectVersion('nope', handlers)).toThrow(BadRequestError);
  });
});
