import { REQUEST_ID_PARAMETER, ref, type JsonSchema, type OperationSpec } from '@streambox/common-swagger';

const err = (description: string) => ({ description, schema: ref('ErrorResponse') });
const subscriptionId = { name: 'subscriptionId', in: 'path' as const, description: 'Subscription identifier', required: true };
const userId = { name: 'userId', in: 'path' as const, description: 'User identifier', required: true };
const subscription = (description: string) => ({ description, schema: ref('SubscriptionResponse') });

export const schemas: Record<string, JsonSchema> = {
  CreateSubscriptionRequest: {
    type: 'object',
    required: ['userId', 'plan'],
    properties: { userId: { type: 'string' }, plan: { type: 'string', enum: ['MONTHLY', 'ANNUAL'] } },
  },
  UserResponse: {
    type: 'object',
    properties: { userId: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, active: { type: 'boolean' } },
  },
  SubscriptionResponse: {
    type: 'object',
    properties: {
      subscriptionId: { type: 'string' },
      userId: { type: 'string' },
      user: ref('UserResponse'),
      plan: { type: 'string', enum: ['MONTHLY', 'ANNUAL'] },
      status: { type: 'string', enum: ['ACTIVE', 'CANCELLED', 'EXPIRED'] },
      startDate: { type: 'string', format: 'date-time' },
      endDate: { type: 'string', format: 'date-time' },
      createdAt: { type: 'string', format: 'date-time' },
      cancelledAt: { type: 'string', format: 'date-time', nullable: true },
    },
  },
  SubscriptionSummary: {
    type: 'object',
    properties: {
      subscriptionId: { type: 'string' },
      plan: { type: 'string' },
      status: { type: 'string' },
      startDate: { type: 'string', format: 'date-time' },
      endDate: { type: 'string', format: 'date-time' },
    },
  },
  SubscriptionDetails: {
    type: 'object',
    description: 'Summary plus userId, userName, createdAt, cancelledAt. The email is never included.',
    properties: { subscriptionId: { type: 'string' }, userId: { type: 'string' }, userName: { type: 'string' } },
  },
};

export const operations: OperationSpec[] = [
  {
    method: 'post', path: '/api/v1/subscriptions', tag: 'Subscriptions', summary: 'Create a subscription',
    description: 'Creates a subscription for an existing user.',
    parameters: [REQUEST_ID_PARAMETER],
    requestBody: { description: 'User and plan', schema: ref('CreateSubscriptionRequest') },
    responses: { 201: subscription('Subscription created'), 400: err('Invalid request'), 401: err('Authentication required'), 404: err('User not found'), 409: err('User already has an active subscription'), 503: err('User Service unavailable') },
  },
  {
    method: 'get', path: '/api/v1/subscriptions/{subscriptionId}', tag: 'Subscriptions', summary: 'Get a subscription',
    description: 'Retrieves a subscription and its associated user.',
    parameters: [subscriptionId, REQUEST_ID_PARAMETER],
    responses: { 200: subscription('Subscription found'), 404: err('Subscription or user not found'), 503: err('User Service unavailable') },
  },
  {
    method: 'get', path: '/api/v1/subscriptions/{subscriptionId}/representation/summary', tag: 'Subscriptions',
    summary: 'Get a summary subscription representation', description: 'Basic fields only. The email is never included.',
    parameters: [subscriptionId, REQUEST_ID_PARAMETER],
    responses: { 200: { description: 'Filtered representation', schema: ref('SubscriptionSummary') }, 404: err('Subscription or user not found') },
  },
  {
    method: 'get', path: '/api/v1/subscriptions/{subscriptionId}/representation/details', tag: 'Subscriptions',
    summary: 'Get a detailed subscription representation', description: 'Includes user details. The email is never included.',
    parameters: [subscriptionId, REQUEST_ID_PARAMETER],
    responses: { 200: { description: 'Filtered representation', schema: ref('SubscriptionDetails') }, 404: err('Subscription or user not found') },
  },
  {
    method: 'get', path: '/api/v1/subscriptions/users/{userId}', tag: 'Subscriptions', summary: 'List subscriptions for a user',
    description: "Retrieves the user's subscriptions, newest first.",
    parameters: [userId, REQUEST_ID_PARAMETER],
    responses: { 200: { description: 'Subscriptions retrieved', schema: { type: 'array', items: ref('SubscriptionResponse') } }, 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/v1/subscriptions/users/{userId}/active', tag: 'Subscriptions', summary: "Get a user's active subscription",
    parameters: [userId, REQUEST_ID_PARAMETER],
    responses: { 200: subscription('Active subscription found'), 404: err('User or active subscription not found') },
  },
  {
    method: 'patch', path: '/api/v1/subscriptions/{subscriptionId}/cancel', tag: 'Subscriptions', summary: 'Cancel a subscription',
    description: 'Immediately cancels an active subscription.',
    parameters: [subscriptionId, REQUEST_ID_PARAMETER],
    responses: { 200: subscription('Subscription cancelled'), 404: err('Subscription not found'), 409: err('Subscription cannot be cancelled') },
  },
  {
    method: 'patch', path: '/api/v1/subscriptions/{subscriptionId}/renew', tag: 'Subscriptions', summary: 'Renew a subscription',
    description: 'Renews the subscription for another term of its current plan.',
    parameters: [subscriptionId, REQUEST_ID_PARAMETER],
    responses: { 200: subscription('Subscription renewed'), 404: err('Subscription not found'), 409: err('User already has another active subscription') },
  },
];
