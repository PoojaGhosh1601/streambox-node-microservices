import { ServiceUnavailableError } from '@streambox/common-exception';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

async function subscribe(app: ReturnType<typeof createTestApp>['app'], plan = 'MONTHLY') {
  const res = await request(app).post('/api/v1/subscriptions').send({ userId: 'u1', plan }).expect(201);
  return res.body as { subscriptionId: string };
}

describe('subscription API', () => {
  it('creates a subscription (201 + Location) including the user', async () => {
    const { app } = createTestApp();
    const res = await request(app).post('/api/v1/subscriptions').send({ userId: 'u1', plan: 'MONTHLY' });
    expect(res.status).toBe(201);
    expect(res.headers.location).toMatch(new RegExp(`/api/v1/subscriptions/${res.body.subscriptionId}$`));
    expect(res.body).toMatchObject({ userId: 'u1', plan: 'MONTHLY', status: 'ACTIVE', cancelledAt: null });
    expect(res.body.user).toMatchObject({ name: 'Ada Lovelace', email: 'ada@example.com' });
  });

  it('validates the request body', async () => {
    const { app } = createTestApp();
    const badPlan = await request(app).post('/api/v1/subscriptions').send({ userId: 'u1', plan: 'WEEKLY' }).expect(400);
    expect(badPlan.body.message).toContain('plan');
    const noUser = await request(app).post('/api/v1/subscriptions').send({ plan: 'MONTHLY' }).expect(400);
    expect(noUser.body.message).toContain('userId is required');
  });

  it('answers 404 for an unknown user and 409 for a second active subscription', async () => {
    const { app } = createTestApp();
    await request(app).post('/api/v1/subscriptions').send({ userId: 'ghost', plan: 'MONTHLY' }).expect(404);
    await subscribe(app);
    await request(app).post('/api/v1/subscriptions').send({ userId: 'u1', plan: 'ANNUAL' }).expect(409);
  });

  it('answers 503 when the user service is unavailable', async () => {
    const { app, context } = createTestApp();
    context.users.failure = new ServiceUnavailableError('User Service is temporarily unavailable');
    const res = await request(app).post('/api/v1/subscriptions').send({ userId: 'u1', plan: 'MONTHLY' }).expect(503);
    expect(res.body.message).toBe('User Service is temporarily unavailable');
  });

  it('lists subscriptions for a user and finds the active one', async () => {
    const { app } = createTestApp();
    const created = await subscribe(app);
    const list = await request(app).get('/api/v1/subscriptions/users/u1').expect(200);
    expect(list.body).toHaveLength(1);
    const active = await request(app).get('/api/v1/subscriptions/users/u1/active').expect(200);
    expect(active.body.subscriptionId).toBe(created.subscriptionId);
  });

  it('cancels and renews', async () => {
    const { app } = createTestApp();
    const { subscriptionId } = await subscribe(app);
    const cancelled = await request(app).patch(`/api/v1/subscriptions/${subscriptionId}/cancel`).expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    const renewed = await request(app).patch(`/api/v1/subscriptions/${subscriptionId}/renew`).expect(200);
    expect(renewed.body.status).toBe('ACTIVE');
    await request(app).get('/api/v1/subscriptions/does-not-exist').expect(404);
  });

  it('summary representation exposes basic fields only', async () => {
    const { app } = createTestApp();
    const { subscriptionId } = await subscribe(app);
    const res = await request(app).get(`/api/v1/subscriptions/${subscriptionId}/representation/summary`).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(['endDate', 'plan', 'startDate', 'status', 'subscriptionId']);
  });

  it('details representation adds user info but never the email', async () => {
    const { app } = createTestApp();
    const { subscriptionId } = await subscribe(app);
    const res = await request(app).get(`/api/v1/subscriptions/${subscriptionId}/representation/details`).expect(200);
    expect(res.body).toMatchObject({ userId: 'u1', userName: 'Ada Lovelace' });
    expect(JSON.stringify(res.body)).not.toContain('ada@example.com');
    expect(res.body.userEmail).toBeUndefined();
  });

  it('documents the API in OpenAPI', async () => {
    const { app } = createTestApp();
    const docs = await request(app).get('/v3/api-docs').expect(200);
    expect(docs.body.paths['/api/v1/subscriptions/{subscriptionId}/cancel'].patch).toBeDefined();
  });
});
