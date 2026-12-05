export interface GatewayRoute {
  /** Path prefix that is forwarded, e.g. /api/v1/users */
  prefix: string;
  /** Logical service name in the discovery registry. */
  service: string;
}

export const DEFAULT_ROUTES: GatewayRoute[] = [
  { prefix: '/api/v1/users', service: 'user-service' },
  { prefix: '/api/v1/user-resources', service: 'user-service' },
  { prefix: '/api/versioned/users', service: 'user-service' },
  { prefix: '/api/users', service: 'user-service' },
  { prefix: '/hello-world-internationalized', service: 'user-service' },
  { prefix: '/api/v1/subscriptions', service: 'subscription' },
];

/** Longest matching prefix wins; a prefix matches itself and anything below it. */
export function matchRoute(path: string, routes: GatewayRoute[] = DEFAULT_ROUTES): GatewayRoute | undefined {
  return routes
    .filter((route) => path === route.prefix || path.startsWith(`${route.prefix}/`))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
}
