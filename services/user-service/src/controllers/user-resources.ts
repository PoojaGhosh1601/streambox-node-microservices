import { Router } from 'express';
import { RequestLogger } from '@streambox/common-logging';
import { externalBaseUrl, pathParam } from '@streambox/common-web';
import type { UserService } from '../user.service';

/** /api/v1/user-resources - HATEOAS: user data plus HAL links to the actions that are available. */
export function userResourcesRouter(service: UserService): Router {
  const router = Router();
  const logger = new RequestLogger('UserResourceController');

  router.get('/:userId', async (req, res) => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching hypermedia user resource', { userId });
    const user = await service.getUser(userId, req.requestId);

    const base = externalBaseUrl(req);
    const userUrl = `${base}/api/v1/users/${encodeURIComponent(user.userId)}`;
    res.type('application/hal+json').json({
      ...user,
      _links: {
        self: { href: `${base}${req.baseUrl}/${encodeURIComponent(user.userId)}` },
        user: { href: userUrl },
        'update-user': { href: userUrl },
        'update-status': { href: `${userUrl}/status` },
        'deactivate-user': { href: userUrl },
      },
    });
  });

  return router;
}
