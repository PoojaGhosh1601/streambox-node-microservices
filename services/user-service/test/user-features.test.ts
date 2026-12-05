import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

async function seed() {
  const { app } = createTestApp();
  const res = await request(app).post('/api/v1/users').send({ name: 'Ada', email: 'ada@example.com' }).expect(201);
  return { app, id: res.body.userId as string };
}

describe('HATEOAS user resource', () => {
  it('returns HAL links for the available actions', async () => {
    const { app, id } = await seed();
    const res = await request(app).get(`/api/v1/user-resources/${id}`).set('Host', 'example.test').expect(200);
    expect(res.headers['content-type']).toContain('application/hal+json');
    expect(res.body).toMatchObject({ userId: id, name: 'Ada' });
    expect(res.body._links.self.href).toBe(`http://example.test/api/v1/user-resources/${id}`);
    expect(res.body._links['update-status'].href).toBe(`http://example.test/api/v1/users/${id}/status`);
    expect(Object.keys(res.body._links)).toEqual(['self', 'user', 'update-user', 'update-status', 'deactivate-user']);
  });

  it('honours X-Forwarded-* headers set by the gateway', async () => {
    const { app, id } = await seed();
    const res = await request(app)
      .get(`/api/v1/user-resources/${id}`)
      .set('X-Forwarded-Host', 'api.streambox.test')
      .set('X-Forwarded-Proto', 'https')
      .expect(200);
    expect(res.body._links.self.href).toBe(`https://api.streambox.test/api/v1/user-resources/${id}`);
  });
});

describe('API versioning strategies (/api/versioned/users)', () => {
  it('URI path: v1 hides active, v2 includes it', async () => {
    const { app, id } = await seed();
    const v1 = await request(app).get(`/api/versioned/users/v1/${id}`).expect(200);
    const v2 = await request(app).get(`/api/versioned/users/v2/${id}`).expect(200);
    expect(v1.body).toEqual({ userId: id, name: 'Ada', email: 'ada@example.com' });
    expect(v2.body).toEqual({ userId: id, name: 'Ada', email: 'ada@example.com', active: true });
  });

  it('query parameter', async () => {
    const { app, id } = await seed();
    expect((await request(app).get(`/api/versioned/users/${id}`).query({ version: '1' }).expect(200)).body.active).toBeUndefined();
    expect((await request(app).get(`/api/versioned/users/${id}`).query({ version: '2' }).expect(200)).body.active).toBe(true);
    await request(app).get(`/api/versioned/users/${id}`).query({ version: '9' }).expect(400);
    await request(app).get(`/api/versioned/users/${id}`).expect(400);
  });

  it('custom header', async () => {
    const { app, id } = await seed();
    const v2 = await request(app).get(`/api/versioned/users/${id}/by-header`).set('X-API-VERSION', '2').expect(200);
    expect(v2.body.active).toBe(true);
    await request(app).get(`/api/versioned/users/${id}/by-header`).expect(400);
  });

  it('media type (Accept header)', async () => {
    const { app, id } = await seed();
    const v1 = await request(app)
      .get(`/api/versioned/users/${id}/by-media-type`)
      .set('Accept', 'application/vnd.streambox.user-v1+json')
      .expect(200);
    expect(v1.headers['content-type']).toContain('application/vnd.streambox.user-v1+json');
    expect(JSON.parse(v1.text).active).toBeUndefined();
    const v2 = await request(app)
      .get(`/api/versioned/users/${id}/by-media-type`)
      .set('Accept', 'application/vnd.streambox.user-v2+json')
      .expect(200);
    expect(JSON.parse(v2.text).active).toBe(true);
    await request(app).get(`/api/versioned/users/${id}/by-media-type`).set('Accept', 'text/plain').expect(406);
  });
});

describe('semantic versioning (/api/users)', () => {
  it('selects versions and defaults to the highest', async () => {
    const { app, id } = await seed();
    const v1 = await request(app).get(`/api/users/${id}`).query({ version: '1.0.0' }).expect(200);
    expect(v1.body.active).toBeUndefined();
    const latest = await request(app).get(`/api/users/${id}`).expect(200);
    expect(latest.body.active).toBe(true);
    await request(app).get(`/api/users/${id}`).query({ version: '3.0.0' }).expect(400);
  });
});

describe('internationalised greeting', () => {
  it.each([
    ['fr', 'Bonjour ! Je vous souhaite une excellente journée.'],
    ['nl', 'Goedemorgen! Ik wens je een fijne dag.'],
    ['en', 'Good morning! Have a wonderful day.'],
    ['de', 'Good morning! Have a wonderful day.'],
  ])('Accept-Language %s', async (language, expected) => {
    const { app } = createTestApp();
    const res = await request(app).get('/hello-world-internationalized').set('Accept-Language', language).expect(200);
    expect(res.text).toBe(expected);
  });
});
