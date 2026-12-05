import mongoose from 'mongoose';
import { z } from 'zod';
import type { HealthIndicator, HealthResult } from '@streambox/common-actuator';
import { RequestLogger } from '@streambox/common-logging';

/** Same settings as streambox.database.* in the Java mongodb module. The database name is per service. */
export const mongoConfigSchema = (defaultDatabase: string) =>
  z.object({
    MONGODB_HOST: z.string().min(1).default('localhost'),
    MONGODB_PORT: z.coerce.number().int().min(1).max(65535).default(27017),
    MONGODB_DATABASE: z.string().min(1).default(defaultDatabase),
    MONGODB_USERNAME: z.string().min(1, 'must be configured'),
    MONGODB_PASSWORD: z.string().min(1, 'must be configured'),
    MONGODB_AUTHENTICATION_DATABASE: z.string().min(1).default('admin'),
  });

export interface MongoSettings {
  MONGODB_HOST: string;
  MONGODB_PORT: number;
  MONGODB_DATABASE: string;
  MONGODB_USERNAME: string;
  MONGODB_PASSWORD: string;
  MONGODB_AUTHENTICATION_DATABASE: string;
}

export function buildMongoUri(settings: MongoSettings): string {
  const user = encodeURIComponent(settings.MONGODB_USERNAME);
  const password = encodeURIComponent(settings.MONGODB_PASSWORD);
  return (
    `mongodb://${user}:${password}@${settings.MONGODB_HOST}:${settings.MONGODB_PORT}/` +
    `${settings.MONGODB_DATABASE}?authSource=${encodeURIComponent(settings.MONGODB_AUTHENTICATION_DATABASE)}`
  );
}

const logger = new RequestLogger('Mongo', 'context');

export async function connectMongo(settings: MongoSettings): Promise<void> {
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(buildMongoUri(settings), { serverSelectionTimeoutMS: 5000 });
  } catch (error) {
    logger.error('mongo', 'Could not connect to MongoDB. Is it running? Try: npm run mongo:up', {
      host: settings.MONGODB_HOST,
      port: settings.MONGODB_PORT,
      err: error,
    });
    throw error;
  }
  logger.info('mongo', 'Connected to MongoDB', { database: settings.MONGODB_DATABASE });
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}

export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export class MongoHealthIndicator implements HealthIndicator {
  readonly name = 'mongo';

  async check(): Promise<HealthResult> {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return { status: 'DOWN', details: { error: 'not connected' } };
    }
    await mongoose.connection.db.admin().ping();
    return { status: 'UP', details: { database: mongoose.connection.name } };
  }
}
