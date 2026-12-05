import http from 'node:http';
import https from 'node:https';
import type { Request, Response } from 'express';

export interface ProxyTarget {
  protocol: 'http' | 'https';
  host: string;
  port: number;
}

/** The upstream could not be reached or timed out before answering. */
export class GatewayUpstreamError extends Error {
  constructor(cause: unknown) {
    super('Upstream service could not be reached', { cause });
    this.name = 'GatewayUpstreamError';
  }
}

/**
 * Streams the request to the target and the response back. Resolves once the upstream response
 * headers have arrived (the body is then piped); rejects with GatewayUpstreamError on connection
 * failures or timeouts so that circuit breaking can count them.
 */
export function forward(req: Request, res: Response, target: ProxyTarget, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.connection;
    headers['x-request-id'] = req.requestId;
    headers['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', ');
    headers['x-forwarded-host'] = req.headers['x-forwarded-host'] ?? req.headers.host;
    headers['x-forwarded-proto'] = req.headers['x-forwarded-proto'] ?? req.protocol;

    const transport = target.protocol === 'https' ? https : http;
    const upstream = transport.request(
      { host: target.host, port: target.port, method: req.method, path: req.originalUrl, headers, timeout: timeoutMs },
      (upstreamRes) => {
        const outgoing = { ...upstreamRes.headers };
        delete outgoing.connection;
        delete outgoing['keep-alive'];
        res.writeHead(upstreamRes.statusCode ?? 502, outgoing);
        upstreamRes.pipe(res);
        resolve();
      },
    );
    upstream.on('timeout', () => upstream.destroy(new Error(`upstream did not answer within ${timeoutMs}ms`)));
    upstream.on('error', (error) => {
      if (res.headersSent) res.destroy();
      else reject(new GatewayUpstreamError(error));
    });
    req.pipe(upstream);
  });
}
