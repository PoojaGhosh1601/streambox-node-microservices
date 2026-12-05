import { REQUEST_ID_PARAMETER, ref, type JsonSchema, type OperationSpec } from '@streambox/common-swagger';
import { VERSION_1_MEDIA_TYPE, VERSION_2_MEDIA_TYPE } from './controllers/versioned-users';

const err = (description: string) => ({ description, schema: ref('ErrorResponse') });
const userId = { name: 'userId', in: 'path' as const, description: 'ID of the user', required: true };
const version = (description: string, example: string) => ({ name: 'version', in: 'query' as const, description, example });

export const schemas: Record<string, JsonSchema> = {
  User: {
    type: 'object',
    properties: {
      userId: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      active: { type: 'boolean' },
    },
  },
  CreateUserRequest: {
    type: 'object',
    required: ['name', 'email'],
    properties: { name: { type: 'string', example: 'Ada Lovelace' }, email: { type: 'string', example: 'ada@example.com' } },
  },
  StatusUpdateRequest: { type: 'object', required: ['active'], properties: { active: { type: 'boolean' } } },
  UserV1Response: {
    type: 'object',
    properties: { userId: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' } },
  },
  UserV2Response: {
    type: 'object',
    properties: { userId: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, active: { type: 'boolean' } },
  },
  UserResource: {
    type: 'object',
    description: 'User with HAL links',
    properties: { userId: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, active: { type: 'boolean' }, _links: { type: 'object' } },
  },
};

export const operations: OperationSpec[] = [
  {
    method: 'post', path: '/api/v1/users', tag: 'Users', summary: 'Create a user',
    description: 'Create a user account using a name and email address.',
    parameters: [REQUEST_ID_PARAMETER],
    requestBody: { description: 'User name and email address', schema: ref('CreateUserRequest') },
    responses: { 201: { description: 'User created', schema: ref('User') }, 400: err('Invalid user details'), 401: err('Authentication required'), 409: err('A user with this email already exists') },
  },
  {
    method: 'get', path: '/api/v1/users', tag: 'Users', summary: 'Get a user by email',
    parameters: [{ name: 'email', in: 'query', description: 'Email address to look up', required: true }, REQUEST_ID_PARAMETER],
    responses: { 200: { description: 'User found', schema: ref('User') }, 400: err('Email is missing or invalid'), 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/v1/users/{userId}', tag: 'Users', summary: 'Get a user',
    parameters: [userId, REQUEST_ID_PARAMETER],
    responses: { 200: { description: 'User found', schema: ref('User') }, 404: err('User not found') },
  },
  {
    method: 'put', path: '/api/v1/users/{userId}', tag: 'Users', summary: 'Update a user',
    description: "Replace a user's name and email address.",
    parameters: [userId, REQUEST_ID_PARAMETER],
    requestBody: { description: 'Updated user name and email address', schema: ref('CreateUserRequest') },
    responses: { 200: { description: 'User updated', schema: ref('User') }, 400: err('Invalid user details'), 404: err('User not found'), 409: err('Email is already registered to another user') },
  },
  {
    method: 'patch', path: '/api/v1/users/{userId}/status', tag: 'Users', summary: 'Update user status',
    parameters: [userId, REQUEST_ID_PARAMETER],
    requestBody: { description: "The user's active status", schema: ref('StatusUpdateRequest') },
    responses: { 200: { description: 'Status updated', schema: ref('User') }, 400: err('The active field is required'), 404: err('User not found') },
  },
  {
    method: 'delete', path: '/api/v1/users/{userId}', tag: 'Users', summary: 'Deactivate a user',
    description: 'Mark a user account as inactive.',
    parameters: [userId, REQUEST_ID_PARAMETER],
    responses: { 204: { description: 'User deactivated' }, 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/v1/user-resources/{userId}', tag: 'User Resources', summary: 'Get a user resource with available actions',
    description: 'Returns the user with HAL links to retrieve, update, change status, or deactivate it.',
    parameters: [userId],
    responses: { 200: { description: 'User resource found', mediaType: 'application/hal+json', schema: ref('UserResource') }, 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/versioned/users/v1/{userId}', tag: 'User API Versioning', summary: 'URI-path versioning (v1)',
    parameters: [userId], responses: { 200: { description: 'User found', schema: ref('UserV1Response') }, 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/versioned/users/v2/{userId}', tag: 'User API Versioning', summary: 'URI-path versioning (v2)',
    parameters: [userId], responses: { 200: { description: 'User found', schema: ref('UserV2Response') }, 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/versioned/users/{userId}', tag: 'User API Versioning', summary: 'Query-parameter versioning',
    parameters: [userId, { name: 'version', in: 'query', description: 'Response version (1 or 2)', required: true, example: '1' }],
    responses: { 200: { description: 'User found', schema: { oneOf: [ref('UserV1Response'), ref('UserV2Response')] } }, 400: err('Missing or unsupported version'), 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/versioned/users/{userId}/by-header', tag: 'User API Versioning', summary: 'Custom-header versioning',
    parameters: [userId, { name: 'X-API-VERSION', in: 'header', description: 'Response version (1 or 2)', required: true, example: '1' }],
    responses: { 200: { description: 'User found', schema: { oneOf: [ref('UserV1Response'), ref('UserV2Response')] } }, 400: err('Missing or unsupported version'), 404: err('User not found') },
  },
  {
    method: 'get', path: '/api/versioned/users/{userId}/by-media-type', tag: 'User API Versioning', summary: 'Media-type versioning',
    parameters: [userId, { name: 'Accept', in: 'header', description: `${VERSION_1_MEDIA_TYPE} or ${VERSION_2_MEDIA_TYPE}`, required: true }],
    responses: { 200: { description: 'User found', mediaType: VERSION_1_MEDIA_TYPE, schema: ref('UserV1Response') }, 404: err('User not found'), 406: err('Unsupported Accept media type') },
  },
  {
    method: 'get', path: '/api/users/{userId}', tag: 'Semantically Versioned Users', summary: 'Get a user using semantic API versioning',
    description: 'Omitting the version selects the highest declared version (2.0.0).',
    parameters: [userId, version('Optional semantic API version (1.0.0 or 2.0.0)', '2.0.0')],
    responses: { 200: { description: 'User found', schema: { oneOf: [ref('UserV1Response'), ref('UserV2Response')] } }, 400: err('Unsupported API version'), 404: err('User not found') },
  },
  {
    method: 'get', path: '/hello-world-internationalized', tag: 'Greeting', summary: 'Localized greeting',
    description: 'Language is chosen from the Accept-Language header (en, fr, nl).',
    parameters: [{ name: 'Accept-Language', in: 'header', description: 'en, fr or nl', example: 'fr' }],
    responses: { 200: { description: 'Greeting', mediaType: 'text/plain', schema: { type: 'string' } } },
  },
];
