import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AUTH, createTestApp, credentials } from './helpers';

async function createUser(app: ReturnType<typeof createTestApp>['app'], email = 'ada@example.com') {
  const res = await request(app).post('/api/v1/users').send({ name: 'Ada Lovelace', email }).expect(201);
  return res.body as { userId: string; name: string; email: string; active: boolean };
}

describe('POST /api/v1/users', () => {
  it('creates a user, returns 201 with a Location header and writes an audit event', async () => {
    const { app, audit } = createTestApp();
    const res = await request(app).post('/api/v1/users').send({ name: ' Ada ', email: 'ADA@Example.com' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Ada', email: 'ada@example.com', active: true });
    expect(res.headers.location).toMatch(new RegExp(`/api/v1/users/${res.body.userId}$`));
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(audit.events.map((e) => e.action)).toEqual(['USER_CREATED']);
  });

  it('rejects a duplicate email with 409', async () => {
    const { app } = createTestApp();
    await createUser(app);
    const res = await request(app).post('/api/v1/users').send({ name: 'Other', email: 'ada@example.com' }).expect(409);
    expect(res.body).toMatchObject({ status: 409, error: 'Conflict' });
  });

  it.each([
    [{ name: 'Ada', email: 'not-an-email' }, 'email must be a well-formed email address'],
    [{ name: '   ', email: 'ada@example.com' }, 'name must not be blank'],
    [{ email: 'ada@example.com' }, 'name is required'],
    [{}, 'name is required'],
  ])('validates the request body %j', async (payload, message) => {
    const { app } = createTestApp();
    const res = await request(app).post('/api/v1/users').send(payload).expect(400);
    expect(res.body.message).toContain(message);
  });

  it('rejects malformed JSON with 400', async () => {
    const { app } = createTestApp();
    await request(app).post('/api/v1/users').set('Content-Type', 'application/json').send('{oops').expect(400);
  });
});

describe('user lookups and updates', () => {
  it('gets a user by id, 404 when unknown', async () => {
    const { app } = createTestApp();
    const user = await createUser(app);
    await request(app).get(`/api/v1/users/${user.userId}`).expect(200, user);
    const missing = await request(app).get('/api/v1/users/000000000000000000000000').expect(404);
    expect(missing.body.message).toBe('User not found');
  });

  it('finds a user by email and validates the query', async () => {
    const { app } = createTestApp();
    const user = await createUser(app);
    await request(app).get('/api/v1/users').query({ email: 'Ada@Example.com' }).expect(200, user);
    await request(app).get('/api/v1/users').query({ email: 'nope' }).expect(400);
    await request(app).get('/api/v1/users').expect(400);
    await request(app).get('/api/v1/users').query({ email: 'who@example.com' }).expect(404);
  });

  it('updates a user and protects email uniqueness', async () => {
    const { app } = createTestApp();
    const ada = await createUser(app);
    await createUser(app, 'grace@example.com');
    const updated = await request(app)
      .put(`/api/v1/users/${ada.userId}`)
      .send({ name: 'Ada King', email: 'ada@example.com' })
      .expect(200);
    expect(updated.body.name).toBe('Ada King');
    await request(app).put(`/api/v1/users/${ada.userId}`).send({ name: 'Ada', email: 'grace@example.com' }).expect(409);
  });

  it('updates status (active is required) and deactivates on DELETE', async () => {
    const { app } = createTestApp();
    const user = await createUser(app);
    await request(app).patch(`/api/v1/users/${user.userId}/status`).send({}).expect(400);
    const off = await request(app).patch(`/api/v1/users/${user.userId}/status`).send({ active: false }).expect(200);
    expect(off.body.active).toBe(false);
    await request(app).patch(`/api/v1/users/${user.userId}/status`).send({ active: true }).expect(200);
    await request(app).delete(`/api/v1/users/${user.userId}`).expect(204);
    const after = await request(app).get(`/api/v1/users/${user.userId}`).expect(200);
    expect(after.body.active).toBe(false);
  });
});

describe('security', () => {
  const secured = () => createTestApp(AUTH);

  it('requires Basic credentials on API endpoints', async () => {
    const { app } = secured();
    const res = await request(app).get('/api/v1/users/abc').expect(401);
    expect(res.headers['www-authenticate']).toContain('Basic');
    await request(app).get('/api/v1/users/abc').auth('user', 'wrong').expect(401);
    await request(app).get('/api/v1/users/abc').auth(credentials.user, credentials.pass).expect(404);
  });

  it('keeps health and Swagger documentation public', async () => {
    const { app } = secured();
    await request(app).get('/actuator/health').expect(200);
    const docs = await request(app).get('/v3/api-docs').expect(200);
    expect(docs.body.paths['/api/v1/users']).toBeDefined();
    expect(docs.body.components.securitySchemes.basicAuth).toBeDefined();
  });

  it('shows health details only to authenticated callers', async () => {
    const { app } = secured();
    expect((await request(app).get('/actuator/health')).body.components).toBeUndefined();
    const detailed = await request(app).get('/actuator/health').auth('user', 'password');
    expect(detailed.body.status).toBe('UP');
  });
});

describe('platform behaviour', () => {
  it('echoes a supplied X-Request-Id', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/v1/users/abc').set('X-Request-Id', 'trace-42').expect(404);
    expect(res.headers['x-request-id']).toBe('trace-42');
    expect(res.body.requestId).toBe('trace-42');
  });

  it('returns the standard error body for unknown routes', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/nope').expect(404);
    expect(res.body).toMatchObject({ status: 404, error: 'Not Found', path: '/nope' });
  });

  it('exposes actuator info and metrics', async () => {
    const { app } = createTestApp();
    await request(app).get('/actuator/info').expect(200).expect((r) => expect(r.body.app.name).toBe('user-service'));
    await request(app).get('/actuator/metrics').expect(200);
  });
});
