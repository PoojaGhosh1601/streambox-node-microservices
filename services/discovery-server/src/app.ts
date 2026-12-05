import { Router } from 'express';
import { z } from 'zod';
import { NotFoundError } from '@streambox/common-exception';
import { createServiceApp, pathParam, type ServiceMetadata } from '@streambox/common-web';
import { ServiceRegistry } from './registry';

export const SERVICE: ServiceMetadata = {
  name: 'discovery-server',
  version: '1.0.0',
  description: 'StreamBox service registry (Eureka equivalent)',
};

const registrationSchema = z.object({
  name: z.string().trim().min(1),
  instanceId: z.string().trim().min(1),
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  scheme: z.enum(['http', 'https']).default('http'),
  metadata: z.record(z.string()).optional(),
});

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function buildApp(registry: ServiceRegistry) {
  return createServiceApp({
    service: SERVICE,
    auth: { enabled: false, username: '', password: '' },
    routes: (app) => {
      const router = Router();

      router.post('/apps', (req, res) => {
        const instance = registrationSchema.parse(req.body ?? {});
        res.status(201).json(registry.register(instance));
      });

      router.put('/apps/:name/:instanceId/heartbeat', (req, res) => {
        if (!registry.renew(pathParam(req, 'name'), pathParam(req, 'instanceId'))) {
          throw new NotFoundError('Instance is not registered; register again');
        }
        res.status(200).json({ status: 'OK' });
      });

      router.delete('/apps/:name/:instanceId', (req, res) => {
        if (!registry.cancel(pathParam(req, 'name'), pathParam(req, 'instanceId'))) {
          throw new NotFoundError('Instance is not registered');
        }
        res.status(204).end();
      });

      router.get('/apps', (_req, res) => {
        res.json(registry.applications());
      });

      router.get('/apps/:name', (req, res) => {
        res.json(registry.instances(pathParam(req, 'name')));
      });

      app.use('/registry', router);

      app.get('/', (_req, res) => {
        const rows = Object.entries(registry.applications())
          .flatMap(([name, instances]) =>
            instances.map(
              (i) =>
                `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(i.instanceId)}</td>` +
                `<td><a href="${escapeHtml(`${i.scheme}://${i.host}:${i.port}/actuator/health`)}">${escapeHtml(`${i.host}:${i.port}`)}</a></td>` +
                `<td>${escapeHtml(i.lastHeartbeat)}</td></tr>`,
            ),
          )
          .join('');
        res
          .type('html')
          .send(
            `<!doctype html><title>StreamBox Discovery</title>` +
              `<style>body{font-family:sans-serif;margin:2rem}td,th{padding:.4rem .9rem;border-bottom:1px solid #ddd;text-align:left}</style>` +
              `<h1>StreamBox Discovery Server</h1><h2>Registered instances</h2>` +
              `<table><tr><th>Service</th><th>Instance</th><th>Address</th><th>Last heartbeat</th></tr>` +
              `${rows || '<tr><td colspan="4">No instances registered</td></tr>'}</table>`,
          );
      });
    },
  });
}
