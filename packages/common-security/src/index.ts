import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '@streambox/common-exception';

declare global {
  namespace Express {
    interface Request {
      /** Username of the authenticated caller (set when valid credentials were supplied). */
      principal?: string;
    }
  }
}

export interface AuthConfig {
  enabled: boolean;
  username: string;
  password: string;
  /** Exact paths, or prefixes ending in `*` (for example `/swagger-ui*`), that do not require credentials. */
  publicPaths?: string[];
}

/** Mirrors StreamboxAuthProperties.validate(): enabled authentication needs credentials. */
export function assertAuthConfig(config: AuthConfig): void {
  if (!config.enabled) return;
  for (const [name, value] of [
    ['STREAMBOX_AUTH_USERNAME', config.username],
    ['STREAMBOX_AUTH_PASSWORD', config.password],
  ] as const) {
    if (!value || value.trim() === '' || (value.startsWith('${') && value.endsWith('}'))) {
      throw new Error(`${name} must be configured when STREAMBOX_AUTH_ENABLED=true`);
    }
  }
}

export function matchesPath(path: string, patterns: string[] = []): boolean {
  return patterns.some((pattern) =>
    pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern,
  );
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();
const safeEqual = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b));

function parseBasic(header: string | undefined): { username: string; password: string } | undefined {
  if (!header || !header.toLowerCase().startsWith('basic ')) return undefined;
  const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator < 0) return undefined;
  return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
}

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

/** HTTP Basic authentication with a single configured account. Public paths skip enforcement. */
export function basicAuth(config: AuthConfig) {
  assertAuthConfig(config);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!config.enabled) {
      next();
      return;
    }
    const credentials = parseBasic(req.header('authorization'));
    const valid =
      credentials !== undefined &&
      safeEqual(credentials.username, config.username) &&
      safeEqual(credentials.password, config.password);
    if (valid) req.principal = config.username;

    if (valid || matchesPath(req.path, config.publicPaths)) {
      next();
      return;
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="streambox"');
    next(new UnauthorizedError());
  };
}

/** Used by actuator "when-authorized" health details. */
export function isAuthorized(config: Pick<AuthConfig, 'enabled'>, req: Request): boolean {
  return !config.enabled || req.principal !== undefined;
}
