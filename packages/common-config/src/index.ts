import path from 'node:path';
import { z } from 'zod';

/**
 * Loads `.env` files without overriding variables that are already set:
 * the service directory first, then the repository root.
 */
export function loadEnvFiles(serviceDir: string = process.cwd()): void {
  const candidates = [path.join(serviceDir, '.env'), path.resolve(serviceDir, '../../.env')];
  for (const file of candidates) {
    try {
      process.loadEnvFile(file);
    } catch {
      // file not present - fine
    }
  }
}

/** Validates configuration and fails fast with a readable message (like requireValue(...) in the Java library). */
export function parseConfig<S extends z.ZodTypeAny>(schema: S, source: NodeJS.ProcessEnv = process.env): z.output<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ');
    throw new Error(`Invalid configuration: ${problems}`);
  }
  return result.data;
}

export const envBoolean = (defaultValue: boolean) =>
  z
    .enum(['true', 'false'])
    .default(defaultValue ? 'true' : 'false')
    .transform((value) => value === 'true');

export const envPort = (defaultPort: number) => z.coerce.number().int().min(1).max(65535).default(defaultPort);

/** Settings every service shares. Services extend this schema with their own variables. */
export const baseConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: envBoolean(false),
  SERVICE_HOST: z.string().min(1).default('localhost'),
  DISCOVERY_ENABLED: envBoolean(true),
  DISCOVERY_SERVER_URL: z.string().url().default('http://localhost:8761'),
  STREAMBOX_AUTH_ENABLED: envBoolean(true),
  STREAMBOX_AUTH_USERNAME: z.string().default(''),
  STREAMBOX_AUTH_PASSWORD: z.string().default(''),
});

export type BaseConfig = z.output<typeof baseConfigSchema>;
