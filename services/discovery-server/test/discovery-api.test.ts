import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { ServiceRegistry } from '../src/registry';

const body = { name: 'user-service', instanceId: 'u1', host: 'localhost', port: 8080 };

describe('discovery server API', () => {
  it('registers, lists, heart-beats and deregisters an instance', async () => {
    const app = buildApp(new ServiceRegistry());
    await request(app).post('/registry/apps').send(body).expect(201);

    const list = await request(app).get('/registry/apps/user-service').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ host: 'localhost', port: 8080, scheme: 'http' });

    await request(app).put('/registry/apps/user-service/u1/heartbeat').expect(200);
    await request(app).delete('/registry/apps/user-service/u1').expect(204);
    await request(app).put('/registry/apps/user-service/u1/heartbeat').expect(404);
  });

  it('validates registrations', async () => {
    const app = buildApp(new ServiceRegistry());
    const res = await request(app).post('/registry/apps').send({ name: 'x' }).expect(400);
    expect(res.body.message).toContain('instanceId');
  });

  it('serves a dashboard and health', async () => {
    const app = buildApp(new ServiceRegistry());
    await request(app).get('/').expect(200).expect('Content-Type', /html/);
    await request(app).get('/actuator/health').expect(200, { status: 'UP' });
  });
});
