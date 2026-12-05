import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

export type HealthStatus = 'UP' | 'DOWN';

export interface HealthResult {
  status: HealthStatus;
  details?: Record<string, unknown>;
}

export interface HealthIndicator {
  name: string;
  check(): Promise<HealthResult>;
}

/** Very small in-process metrics registry (requests and process stats). */
export class MetricsRegistry {
  private readonly startedAt = Date.now();
  private readonly requests = new Map<string, { count: number; totalMs: number; maxMs: number }>();

  record(method: string, status: number, durationMs: number): void {
    const key = `${method} ${Math.floor(status / 100)}xx`;
    const entry = this.requests.get(key) ?? { count: 0, totalMs: 0, maxMs: 0 };
    entry.count += 1;
    entry.totalMs += durationMs;
    entry.maxMs = Math.max(entry.maxMs, durationMs);
    this.requests.set(key, entry);
  }

  snapshot() {
    const memory = process.memoryUsage();
    return {
      'process.uptime.seconds': Math.round((Date.now() - this.startedAt) / 1000),
      'process.memory.rss.bytes': memory.rss,
      'process.memory.heap.used.bytes': memory.heapUsed,
      'http.server.requests': Object.fromEntries(
        [...this.requests.entries()].map(([key, v]) => [
          key,
          { count: v.count, meanMs: Number((v.totalMs / v.count).toFixed(2)), maxMs: v.maxMs },
        ]),
      ),
    };
  }
}

export function metricsMiddleware(registry: MetricsRegistry): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path.startsWith('/actuator')) return;
      registry.record(req.method, res.statusCode, Number(process.hrtime.bigint() - started) / 1e6);
    });
    next();
  };
}

export interface ActuatorOptions {
  serviceName: string;
  version: string;
  description?: string;
  indicators?: HealthIndicator[];
  metrics: MetricsRegistry;
  /** Equivalent of management.endpoint.health.show-details=when-authorized. */
  canShowDetails: (req: Request) => boolean;
}

async function runIndicator(indicator: HealthIndicator): Promise<HealthResult> {
  try {
    return await Promise.race([
      indicator.check(),
      new Promise<HealthResult>((resolve) =>
        setTimeout(() => resolve({ status: 'DOWN', details: { error: 'health check timed out' } }), 2000).unref(),
      ),
    ]);
  } catch (error) {
    return { status: 'DOWN', details: { error: error instanceof Error ? error.message : String(error) } };
  }
}

/** Spring-Actuator-style endpoints: /actuator, /health (+ liveness/readiness), /info, /metrics. */
export function actuatorRouter(options: ActuatorOptions): Router {
  const router = Router();
  const indicators = options.indicators ?? [];

  router.get('/', (req, res) => {
    const base = `${req.protocol}://${req.get('host')}/actuator`;
    res.json({
      _links: {
        self: { href: base },
        health: { href: `${base}/health` },
        info: { href: `${base}/info` },
        metrics: { href: `${base}/metrics` },
      },
    });
  });

  router.get('/health/liveness', (_req, res) => {
    res.json({ status: 'UP' });
  });

  router.get(['/health', '/health/readiness'], async (req, res) => {
    const results = await Promise.all(
      indicators.map(async (indicator) => [indicator.name, await runIndicator(indicator)] as const),
    );
    const status: HealthStatus = results.every(([, result]) => result.status === 'UP') ? 'UP' : 'DOWN';
    const body: Record<string, unknown> = { status };
    if (options.canShowDetails(req)) {
      body.components = Object.fromEntries(results);
    }
    res.status(status === 'UP' ? 200 : 503).json(body);
  });

  router.get('/info', (_req, res) => {
    res.json({
      app: { name: options.serviceName, version: options.version, description: options.description },
      node: { version: process.version },
    });
  });

  router.get('/metrics', (_req, res) => {
    res.json(options.metrics.snapshot());
  });

  return router;
}
