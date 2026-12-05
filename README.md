# StreamBox – Node.js / Express / TypeScript microservices

The same architecture as the Spring Boot StreamBox project, rebuilt with **Node.js 20+/22, Express 5 and TypeScript**
as an npm-workspaces monorepo: a reusable "common library" (one package per concern, like the multi-module Maven
project) consumed by independently runnable services.

```
streambox-node-microservices/
├── packages/                      ← streambox-common-library (shared, versioned workspace packages)
│   ├── common-config              env loading + zod validation (fail fast)
│   ├── common-logging             pino based RequestLogger (requestId on every line)
│   ├── common-correlation         X-Request-Id / X-Correlation-Id middleware
│   ├── common-exception           error classes, global error handler, standard error body
│   ├── common-security            HTTP Basic auth (streambox.auth.*), public paths
│   ├── common-actuator            /actuator health, liveness, readiness, info, metrics
│   ├── common-swagger             OpenAPI builder + Swagger UI (/swagger-ui.html, /v3/api-docs)
│   ├── common-resilience          CircuitBreaker, Retry, RateLimiter, Bulkhead (Resilience4j style)
│   ├── common-discovery           discovery client: register, heartbeat, round-robin resolve
│   ├── common-mongodb             Mongo settings, connection, health indicator
│   ├── common-audit               audit events + error log (MongoDB sinks)
│   ├── common-util                small shared helpers
│   └── common-web                 "starter": createServiceApp() + startService(), API versioning helper
└── services/
    ├── discovery-server  :8761    service registry (Eureka equivalent)
    ├── api-gateway       :9000    routing, load balancing, circuit breaker, rate limit
    ├── user-service      :8080    users, validation, HATEOAS, 5 versioning styles, i18n
    └── subscription-service :8081 subscriptions, calls user-service with full resilience, JSON views
```

## Java → Node mapping

| Spring Boot project | Here |
| --- | --- |
| Multi-module Maven common library | npm workspaces `packages/common-*` |
| `streambox-common-exception` (`@RestControllerAdvice`) | `errorHandler()` + `StreamboxError` subclasses |
| `streambox-common-logging` `RequestLogger` | `RequestLogger` (pino), `logger.info(requestId, msg, data)` |
| `streambox-common-mongodb` | `common-mongodb` + Mongoose |
| `streambox-common-audit` | `common-audit` (`audit_logs`, `error_logs` collections) |
| `streambox-common-swagger` (springdoc + basic auth) | `common-swagger` + `common-security` |
| `streambox-common-resilience` (Resilience4j) | `common-resilience` (same defaults & composition order) |
| Eureka client / `@LoadBalanced RestTemplate` | `common-discovery`, `http://user-service` resolved to an instance |
| Bean Validation (`@Valid`, `@NotBlank`, `@Email`) | zod schemas, errors → HTTP 400 |
| Spring Data repositories | repository interface + Mongo adapter + in-memory adapter (used by tests) |
| Actuator + HAL | `/actuator/*`, HAL JSON from `/api/v1/user-resources/:id` |
| `application.properties` + profiles | environment variables / `.env` validated by zod |
| `MessageSource` i18n | `Accept-Language` → en / fr / nl |
| Jackson `@JsonIgnore` / `@JsonView` | explicit field projections (summary / details) |
| Spring MVC API versioning | `selectVersion()` semantic versions |

## Prerequisites

* Node.js **20.12+** (22 recommended) and npm
* Docker (for MongoDB; or any MongoDB 6+/8 you configure in `.env`)

## Run it locally

```bash
npm install
npm run mongo:up        # MongoDB on :27017 (user streambox / streambox-dev-password)
npm run dev:all         # builds the packages, then starts all 4 services with auto-reload
```

`.env` (included, copied from `.env.example`) already holds working local values. Startup order does not
matter: services keep retrying discovery registration and the gateway has static fallback targets.

Open:

* Discovery dashboard – http://localhost:8761
* User Swagger UI – http://localhost:8080/swagger-ui.html
* Subscription Swagger UI – http://localhost:8081/swagger-ui.html
* Everything through the gateway – http://localhost:9000 (e.g. `/api/v1/users`)

Basic auth is on by default: **user / password** (Swagger UI → *Authorize*). Set `STREAMBOX_AUTH_ENABLED=false`
in `.env` to turn it off (like the Java `local` profile).

Everything in containers instead:

```bash
npm run docker:up       # builds one image per service + MongoDB, gateway on :9000
```

Other scripts: `npm run build`, `npm test`, `npm run lint`, `npm run build:watch`, `npm run start:all` (compiled JS).

## Try it

```bash
# create a user through the gateway
curl -u user:password -H 'Content-Type: application/json' \
  -d '{"name":"Ada Lovelace","email":"ada@example.com"}' http://localhost:9000/api/v1/users

# subscribe (subscription-service → user-service lookup with retry/circuit breaker/bulkhead/rate limit)
curl -u user:password -H 'Content-Type: application/json' \
  -d '{"userId":"<userId>","plan":"MONTHLY"}' http://localhost:9000/api/v1/subscriptions

curl -u user:password "http://localhost:8080/api/users/<userId>?version=1.0.0"
curl -u user:password -H 'Accept-Language: fr' http://localhost:8080/hello-world-internationalized
```

`requests.http` contains ready-made requests for every endpoint (VS Code REST Client / IntelliJ).

## Endpoints

**user-service** (`:8080`)

| Method & path | Notes |
| --- | --- |
| `POST /api/v1/users` | 201 + `Location`; 400 invalid; 409 duplicate email |
| `GET /api/v1/users?email=` · `GET /api/v1/users/:userId` | 404 `User not found` |
| `PUT /api/v1/users/:userId` · `PATCH /api/v1/users/:userId/status` · `DELETE /api/v1/users/:userId` | DELETE = deactivate, 204 |
| `GET /api/v1/user-resources/:userId` | `application/hal+json` with `_links` (self, user, update-user, update-status, deactivate-user) |
| `GET /api/versioned/users/v1\|v2/:userId` | URI-path versioning |
| `GET /api/versioned/users/:userId?version=1\|2` | query-parameter versioning |
| `GET /api/versioned/users/:userId/by-header` + `X-API-VERSION: 1\|2` | custom header |
| `GET /api/versioned/users/:userId/by-media-type` + `Accept: application/vnd.streambox.user-v1+json` | media type; 406 otherwise |
| `GET /api/users/:userId?version=1.0.0\|2.0.0` | semantic versioning, default = highest, 400 if unsupported |
| `GET /hello-world-internationalized` | `Accept-Language: en\|fr\|nl` |

**subscription-service** (`:8081`)

| Method & path | Notes |
| --- | --- |
| `POST /api/v1/subscriptions` | `{userId, plan: MONTHLY\|ANNUAL}` → 201; 404 unknown user; 409 already active; 503 user-service unavailable |
| `GET /api/v1/subscriptions/:id` · `/users/:userId` · `/users/:userId/active` | expired subscriptions are flagged lazily |
| `GET /api/v1/subscriptions/:id/representation/summary\|details` | field filtering, email never exposed |
| `PATCH /api/v1/subscriptions/:id/cancel\|renew` | 409 for invalid transitions |

**All services**: `/actuator` (`health`, `health/liveness`, `health/readiness`, `info`, `metrics`), `/swagger-ui.html`,
`/v3/api-docs`. Health and Swagger are public; health *details* need credentials (`when-authorized`).

**discovery-server**: `POST /registry/apps`, `PUT /registry/apps/:name/:id/heartbeat`, `DELETE /registry/apps/:name/:id`,
`GET /registry/apps[/:name]`; leases expire after 30 s without heartbeat.

**api-gateway**: forwards by path prefix (`GET /gateway/routes` shows the table) using discovery + round robin, adds
`X-Request-Id`/`X-Forwarded-*`, one circuit breaker per downstream service, 429 above `GATEWAY_RATE_LIMIT_PER_SECOND`.
Authentication is enforced by the services; the gateway passes `Authorization` through.

## Concepts in more detail

* **Standard error body** (every service): `{ timestamp, status, error, message, path, requestId }`. Unexpected 500s never
  leak internals and are written to the `error_logs` Mongo collection (30 day TTL).
* **Correlation**: `X-Request-Id` (or `X-Correlation-Id`) is accepted/generated, echoed on the response, logged on every
  line, and forwarded to downstream calls (gateway and subscription → user).
* **Resilience** (subscription → user-service), same defaults as the Java service and tunable with
  `STREAMBOX_RESILIENCE_*` (see `.env.example`): retry 3× / 200 ms on connection errors and 5xx (not 404); circuit breaker
  opens at ≥ 50 % failures over 10 calls for 10 s (404 ignored); 50 calls/s rate limit; 20 concurrent calls bulkhead;
  composed as Bulkhead → RateLimiter → CircuitBreaker → Retry. When the user service is unavailable the API answers
  **503** instead of inventing user data (a deliberate, documented choice carried over from the Java version).
  Differences from Resilience4j: `fetch` has a single timeout (`USER_SERVICE_TIMEOUT`, default 3000 ms) rather than
  separate connect/read timeouts, and the half-open state admits one probe call.
* **Validation**: zod schemas next to the DTOs, body/query errors become `400` with messages such as
  `email must be a well-formed email address`.
* **Persistence**: repositories are interfaces (`UserRepository`, `SubscriptionRepository`); Mongo adapters use Mongoose
  (collections `users`, `subscriptions` with the `userId + createdAt` index), in-memory adapters power the tests.
* **Audit**: `USER_CREATED/UPDATED/DEACTIVATED`, `SUBSCRIPTION_CREATED/CANCELLED/RENEWED` go to logs and `audit_logs`.

## Adding a new service

1. Copy `services/user-service`, rename it in its `package.json`, add a reference in the root `tsconfig.json`.
2. Build the app with `createServiceApp({ service, auth, routes, openApi })` and start it with `startService(...)`.
3. Add the route prefix to `services/api-gateway/src/routes.ts` and a service block to `docker-compose.yml`.

## Tests

`npm test` runs vitest across all packages and services (no MongoDB needed – in-memory repositories, fake user
directory, stubbed `fetch` for the HTTP client, supertest for the APIs). The packages are imported from source, so no
build is required first.

## Troubleshooting

* *"Could not connect to MongoDB"* → `npm run mongo:up`, check `MONGODB_*` in `.env`.
* *401 everywhere* → send `-u user:password` or set `STREAMBOX_AUTH_ENABLED=false`.
* *Edited a file in `packages/`* → `npm run build` (or keep `npm run build:watch` running).
* *Port already used* → `SERVER_PORT=9091 npm run dev -w @streambox/user-service`.
* Logs are pretty-printed locally (`LOG_PRETTY=true`); set it to `false` for JSON logs.
