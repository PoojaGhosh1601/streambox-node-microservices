import { Router, type Request } from 'express';
import { BadRequestError, NotAcceptableError } from '@streambox/common-exception';
import { RequestLogger } from '@streambox/common-logging';
import { pathParam, queryString, selectVersion } from '@streambox/common-web';
import { toVersion1, toVersion2 } from '../dto';
import type { User } from '../domain';
import type { UserService } from '../user.service';

export const VERSION_1_MEDIA_TYPE = 'application/vnd.streambox.user-v1+json';
export const VERSION_2_MEDIA_TYPE = 'application/vnd.streambox.user-v2+json';

const present = (version: '1' | '2', user: User) => (version === '1' ? toVersion1(user) : toVersion2(user));

function requireVersion(value: string | undefined, source: string): '1' | '2' {
  if (value === '1' || value === '2') return value;
  throw new BadRequestError(`${source} must be 1 or 2`);
}

/**
 * /api/versioned/users - four response-versioning strategies:
 * URI path, query parameter, custom header and media type (Accept header).
 */
export function versionedUsersRouter(service: UserService): Router {
  const router = Router();
  const logger = new RequestLogger('UserRepresentationController');

  const load = (req: Request, strategy: string, version: string): Promise<User> => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching versioned user', { userId, strategy, version });
    return service.getUser(userId, req.requestId);
  };

  // 1. URI path versioning (register before /:userId so "v1"/"v2" are not read as user ids)
  router.get('/v1/:userId', async (req, res) => {
    res.json(toVersion1(await load(req, 'URI path', '1')));
  });
  router.get('/v2/:userId', async (req, res) => {
    res.json(toVersion2(await load(req, 'URI path', '2')));
  });

  // 3. Custom header versioning: X-API-VERSION: 1|2
  router.get('/:userId/by-header', async (req, res) => {
    const version = requireVersion(req.header('x-api-version'), 'X-API-VERSION header');
    res.json(present(version, await load(req, 'header', version)));
  });

  // 4. Media type versioning: Accept: application/vnd.streambox.user-v1+json
  router.get('/:userId/by-media-type', async (req, res) => {
    const accepted = req.accepts([VERSION_1_MEDIA_TYPE, VERSION_2_MEDIA_TYPE]);
    if (!accepted) {
      throw new NotAcceptableError(`Supported media types: ${VERSION_1_MEDIA_TYPE}, ${VERSION_2_MEDIA_TYPE}`);
    }
    const version = accepted === VERSION_1_MEDIA_TYPE ? '1' : '2';
    const user = await load(req, 'media type', version);
    res.type(accepted).send(JSON.stringify(present(version, user)));
  });

  // 2. Query parameter versioning: ?version=1|2
  router.get('/:userId', async (req, res) => {
    const version = requireVersion(queryString(req, 'version'), 'version query parameter');
    res.json(present(version, await load(req, 'query', version)));
  });

  return router;
}

/**
 * /api/users/:userId?version=1.0.0 - semantic versioning (Spring's built-in API versioning).
 * Omitting the version selects the highest declared one (2.0.0).
 */
export function semanticUsersRouter(service: UserService): Router {
  const router = Router();
  const logger = new RequestLogger('VersionedUserController');

  router.get('/:userId', async (req, res) => {
    const { version, handler } = selectVersion(queryString(req, 'version'), {
      '1.0.0': toVersion1,
      '2.0.0': toVersion2,
    });
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching user using semantic API version', { userId, version });
    res.json(handler(await service.getUser(userId, req.requestId)));
  });

  return router;
}
