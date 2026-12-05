import { BadRequestError } from '@streambox/common-exception';

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

/** Accepts "1", "1.0" and "1.0.0". */
export function parseSemver(value: string): SemVer | undefined {
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return undefined;
  return { major: Number(match[1]), minor: Number(match[2] ?? 0), patch: Number(match[3] ?? 0) };
}

export function compareSemver(a: SemVer, b: SemVer): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

const format = (v: SemVer): string => `${v.major}.${v.minor}.${v.patch}`;

/**
 * Semantic API versioning (Spring's `@GetMapping(version = "1.0.0")` equivalent).
 * A missing version selects the highest declared one; invalid or unknown versions give HTTP 400.
 */
export function selectVersion<T>(requested: string | undefined, handlers: Record<string, T>): { version: string; handler: T } {
  const declared = Object.entries(handlers)
    .map(([key, handler]) => ({ semver: parseSemver(key), handler }))
    .filter((entry): entry is { semver: SemVer; handler: T } => entry.semver !== undefined)
    .sort((a, b) => compareSemver(a.semver, b.semver));
  const supported = declared.map((entry) => format(entry.semver)).join(', ');

  if (requested === undefined || requested.trim() === '') {
    const highest = declared[declared.length - 1];
    if (!highest) throw new BadRequestError('No API versions are available');
    return { version: format(highest.semver), handler: highest.handler };
  }
  const wanted = parseSemver(requested);
  if (!wanted) throw new BadRequestError(`Invalid API version '${requested}'. Supported versions: ${supported}`);
  const match = declared.find((entry) => compareSemver(entry.semver, wanted) === 0);
  if (!match) throw new BadRequestError(`Unsupported API version '${requested}'. Supported versions: ${supported}`);
  return { version: format(match.semver), handler: match.handler };
}
