import { Router } from 'express';
import { RequestLogger } from '@streambox/common-logging';
import { externalBaseUrl, pathParam, queryString } from '@streambox/common-web';
import { BadRequestError } from '@streambox/common-exception';
import { createUserSchema, emailQuerySchema, statusUpdateSchema, updateUserSchema } from '../dto';
import type { UserService } from '../user.service';

/** /api/v1/users - CRUD style user management. */
export function usersRouter(service: UserService): Router {
  const router = Router();
  const logger = new RequestLogger('UserController');

  router.post('/', async (req, res) => {
    const body = createUserSchema.parse(req.body ?? {});
    logger.info(req.requestId, 'Creating user');
    const user = await service.createUser(body.name, body.email, req.requestId);
    logger.info(req.requestId, 'Created user', { userId: user.userId });
    res.status(201).location(`${externalBaseUrl(req)}${req.baseUrl}/${user.userId}`).json(user);
  });

  router.get('/', async (req, res) => {
    const rawEmail = queryString(req, 'email');
    if (rawEmail === undefined) throw new BadRequestError('email query parameter is required');
    const { email } = emailQuerySchema.parse({ email: rawEmail });
    logger.info(req.requestId, 'Fetching user by email');
    res.json(await service.getUserByEmail(email, req.requestId));
  });

  router.get('/:userId', async (req, res) => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching user', { userId });
    res.json(await service.getUser(userId, req.requestId));
  });

  router.put('/:userId', async (req, res) => {
    const userId = pathParam(req, 'userId');
    const body = updateUserSchema.parse(req.body ?? {});
    logger.info(req.requestId, 'Updating user', { userId });
    res.json(await service.updateUser(userId, body.name, body.email, req.requestId));
  });

  router.patch('/:userId/status', async (req, res) => {
    const userId = pathParam(req, 'userId');
    const body = statusUpdateSchema.parse(req.body ?? {});
    logger.info(req.requestId, 'Updating user status', { userId, active: body.active });
    res.json(await service.updateUserStatus(userId, body.active, req.requestId));
  });

  router.delete('/:userId', async (req, res) => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Deactivating user', { userId });
    await service.deactivateUser(userId, req.requestId);
    res.status(204).end();
  });

  return router;
}
