import mongoose, { Schema, type Model } from 'mongoose';
import type { ErrorRecord, ErrorSink } from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';

export interface AuditEvent {
  /** e.g. USER_CREATED, SUBSCRIPTION_CANCELLED */
  action: string;
  resourceType: string;
  resourceId?: string;
  actor?: string;
  requestId: string;
  metadata?: Record<string, unknown>;
}

export interface AuditSink {
  record(event: AuditEvent & { service: string; timestamp: Date }): Promise<void>;
}

const logger = new RequestLogger('Audit');

export class LogAuditSink implements AuditSink {
  async record(event: AuditEvent & { service: string; timestamp: Date }): Promise<void> {
    logger.info(event.requestId, `AUDIT ${event.action}`, {
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      actor: event.actor,
      metadata: event.metadata,
    });
  }
}

/** Test/in-memory sink. */
export class MemoryAuditSink implements AuditSink {
  readonly events: Array<AuditEvent & { service: string; timestamp: Date }> = [];
  async record(event: AuditEvent & { service: string; timestamp: Date }): Promise<void> {
    this.events.push(event);
  }
}

interface AuditDoc {
  service: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  actor?: string;
  requestId: string;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}

function auditModel(): Model<AuditDoc> {
  const existing = mongoose.models['AuditLog'] as Model<AuditDoc> | undefined;
  if (existing) return existing;
  const schema = new Schema<AuditDoc>(
    {
      service: { type: String, required: true },
      action: { type: String, required: true, index: true },
      resourceType: { type: String, required: true },
      resourceId: String,
      actor: String,
      requestId: { type: String, required: true },
      metadata: Schema.Types.Mixed,
      timestamp: { type: Date, required: true, index: true },
    },
    { collection: 'audit_logs', versionKey: false },
  );
  return mongoose.model<AuditDoc>('AuditLog', schema);
}

/** Persists audit events to the `audit_logs` collection. */
export class MongoAuditSink implements AuditSink {
  async record(event: AuditEvent & { service: string; timestamp: Date }): Promise<void> {
    await auditModel().create(event);
  }
}

interface ErrorLogDoc extends ErrorRecord {
  service: string;
  createdAt: Date;
}

function errorLogModel(): Model<ErrorLogDoc> {
  const existing = mongoose.models['ErrorLog'] as Model<ErrorLogDoc> | undefined;
  if (existing) return existing;
  const schema = new Schema<ErrorLogDoc>(
    {
      service: String,
      timestamp: String,
      status: Number,
      error: String,
      message: String,
      path: String,
      method: String,
      requestId: String,
      stack: String,
      createdAt: { type: Date, default: Date.now },
    },
    { collection: 'error_logs', versionKey: false },
  );
  schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 }); // keep 30 days
  return mongoose.model<ErrorLogDoc>('ErrorLog', schema);
}

/** ErrorSink that stores server errors in the `error_logs` collection (see errorHandler). */
export function createMongoErrorSink(service: string): ErrorSink {
  return async (record) => {
    await errorLogModel().create({ ...record, service });
  };
}

/** Fan-out audit recorder. A failing sink never breaks the business operation. */
export class AuditService {
  constructor(
    private readonly service: string,
    private readonly sinks: AuditSink[] = [new LogAuditSink()],
  ) {}

  async record(event: AuditEvent): Promise<void> {
    const enriched = { ...event, service: this.service, timestamp: new Date() };
    await Promise.all(
      this.sinks.map((sink) =>
        sink.record(enriched).catch((error: unknown) => {
          logger.warn(event.requestId, 'Audit sink failed', { action: event.action, err: error });
        }),
      ),
    );
  }
}
