import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';

export type JsonSchema = Record<string, unknown>;
export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface ParameterSpec {
  name: string;
  in: 'path' | 'query' | 'header';
  description?: string;
  required?: boolean;
  schema?: JsonSchema;
  example?: unknown;
}

export interface ResponseSpec {
  description: string;
  schema?: JsonSchema;
  mediaType?: string;
}

export interface OperationSpec {
  method: HttpMethod;
  /** OpenAPI path template, e.g. /api/v1/users/{userId} */
  path: string;
  tag: string;
  summary: string;
  description?: string;
  parameters?: ParameterSpec[];
  requestBody?: { description: string; schema: JsonSchema };
  responses: Record<number, ResponseSpec>;
}

export interface OpenApiInfo {
  title: string;
  description: string;
  version: string;
}

export const ref = (schemaName: string): JsonSchema => ({ $ref: `#/components/schemas/${schemaName}` });

export const ERROR_RESPONSE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    timestamp: { type: 'string', format: 'date-time' },
    status: { type: 'integer', example: 404 },
    error: { type: 'string', example: 'Not Found' },
    message: { type: 'string' },
    path: { type: 'string' },
    requestId: { type: 'string' },
  },
};

export const REQUEST_ID_PARAMETER: ParameterSpec = {
  name: 'X-Request-Id',
  in: 'header',
  description: 'Optional request correlation ID',
  required: false,
  schema: { type: 'string' },
};

export interface BuildOptions {
  authEnabled: boolean;
  schemas?: Record<string, JsonSchema>;
}

/** Assembles an OpenAPI 3 document from operation specs (the springdoc equivalent). */
export function buildOpenApi(info: OpenApiInfo, operations: OperationSpec[], options: BuildOptions) {
  const paths: Record<string, Record<string, unknown>> = {};
  const tags = new Set<string>();

  for (const op of operations) {
    tags.add(op.tag);
    const pathParams = [...op.path.matchAll(/\{(\w+)\}/g)]
      .map((match) => match[1] as string)
      .filter((name) => !op.parameters?.some((p) => p.in === 'path' && p.name === name))
      .map<ParameterSpec>((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));

    const responses = Object.fromEntries(
      Object.entries(op.responses).map(([status, response]) => [
        status,
        {
          description: response.description,
          ...(response.schema
            ? { content: { [response.mediaType ?? 'application/json']: { schema: response.schema } } }
            : {}),
        },
      ]),
    );

    (paths[op.path] ??= {})[op.method] = {
      tags: [op.tag],
      summary: op.summary,
      description: op.description,
      parameters: [...pathParams, ...(op.parameters ?? [])].map((p) => ({
        ...p,
        required: p.in === 'path' ? true : (p.required ?? false),
        schema: p.schema ?? { type: 'string' },
      })),
      requestBody: op.requestBody
        ? {
            description: op.requestBody.description,
            required: true,
            content: { 'application/json': { schema: op.requestBody.schema } },
          }
        : undefined,
      responses,
    };
  }

  return {
    openapi: '3.0.3',
    info,
    tags: [...tags].map((name) => ({ name })),
    paths,
    components: {
      schemas: { ErrorResponse: ERROR_RESPONSE_SCHEMA, ...(options.schemas ?? {}) },
      ...(options.authEnabled ? { securitySchemes: { basicAuth: { type: 'http', scheme: 'basic' } } } : {}),
    },
    ...(options.authEnabled ? { security: [{ basicAuth: [] }] } : {}),
  };
}

/** Serves /v3/api-docs and Swagger UI at /swagger-ui.html (same URLs as springdoc). */
export function mountSwagger(app: Express, document: object): void {
  app.get('/v3/api-docs', (_req, res) => {
    res.json(document);
  });
  app.get('/swagger-ui.html', (_req, res) => {
    res.redirect('/swagger-ui/');
  });
  app.use('/swagger-ui', swaggerUi.serve, swaggerUi.setup(document, { swaggerOptions: { persistAuthorization: true } }));
}
