import pino, { type Logger, type LoggerOptions } from 'pino';

export type LogData = Record<string, unknown>;

export interface LoggingOptions {
  level?: string;
  service?: string;
  /** Human readable output (needs the pino-pretty dev dependency). */
  pretty?: boolean;
}

let rootLogger: Logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
let generation = 0;

/** Call once at start-up (see startService / bootstrap in common-web). */
export function configureLogging(options: LoggingOptions = {}): Logger {
  const settings: LoggerOptions = {
    level: options.level ?? process.env.LOG_LEVEL ?? 'info',
    base: { service: options.service ?? 'unknown' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  if (options.pretty) {
    settings.transport = {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
    };
  }
  rootLogger = pino(settings);
  generation += 1;
  return rootLogger;
}

/**
 * Logger that stamps every line with the request id, the Node equivalent of the Java
 * RequestLogger. Pass an `err` entry in `data` to log an Error with its stack.
 */
export class RequestLogger {
  private cached?: { generation: number; logger: Logger };

  constructor(
    private readonly name: string,
    private readonly requestIdLabel: string = 'requestId',
  ) {}

  private get log(): Logger {
    if (!this.cached || this.cached.generation !== generation) {
      this.cached = { generation, logger: rootLogger.child({ logger: this.name }) };
    }
    return this.cached.logger;
  }

  trace(requestId: string, message: string, data: LogData = {}): void {
    this.log.trace({ [this.requestIdLabel]: requestId, ...data }, message);
  }
  debug(requestId: string, message: string, data: LogData = {}): void {
    this.log.debug({ [this.requestIdLabel]: requestId, ...data }, message);
  }
  info(requestId: string, message: string, data: LogData = {}): void {
    this.log.info({ [this.requestIdLabel]: requestId, ...data }, message);
  }
  warn(requestId: string, message: string, data: LogData = {}): void {
    this.log.warn({ [this.requestIdLabel]: requestId, ...data }, message);
  }
  error(requestId: string, message: string, data: LogData = {}): void {
    this.log.error({ [this.requestIdLabel]: requestId, ...data }, message);
  }
}

export function createRequestLogger(name: string): RequestLogger {
  return new RequestLogger(name);
}
