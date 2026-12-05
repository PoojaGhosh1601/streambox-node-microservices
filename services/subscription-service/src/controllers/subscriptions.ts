import { Router } from 'express';
import { RequestLogger } from '@streambox/common-logging';
import { externalBaseUrl, pathParam } from '@streambox/common-web';
import { createSubscriptionSchema, toDetailsRepresentation, toSummaryRepresentation } from '../dto';
import type { SubscriptionService } from '../subscription.service';

/** /api/v1/subscriptions */
export function subscriptionsRouter(service: SubscriptionService): Router {
  const router = Router();
  const logger = new RequestLogger('SubscriptionController');

  router.post('/', async (req, res) => {
    const body = createSubscriptionSchema.parse(req.body ?? {});
    logger.info(req.requestId, 'Creating subscription', { userId: body.userId, plan: body.plan });
    const subscription = await service.createSubscription(body.userId, body.plan, req.requestId);
    res
      .status(201)
      .location(`${externalBaseUrl(req)}${req.baseUrl}/${subscription.subscriptionId}`)
      .json(subscription);
  });

  // Registered before "/:subscriptionId" routes so "users" is never read as a subscription id.
  router.get('/users/:userId', async (req, res) => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching subscriptions for user', { userId });
    res.json(await service.getSubscriptionsForUser(userId, req.requestId));
  });

  router.get('/users/:userId/active', async (req, res) => {
    const userId = pathParam(req, 'userId');
    logger.info(req.requestId, 'Fetching active subscription for user', { userId });
    res.json(await service.getActiveSubscriptionForUser(userId, req.requestId));
  });

  router.get('/:subscriptionId', async (req, res) => {
    const subscriptionId = pathParam(req, 'subscriptionId');
    logger.info(req.requestId, 'Fetching subscription', { subscriptionId });
    res.json(await service.getSubscription(subscriptionId, req.requestId));
  });

  router.get('/:subscriptionId/representation/summary', async (req, res) => {
    const subscriptionId = pathParam(req, 'subscriptionId');
    logger.info(req.requestId, 'Fetching summary subscription representation', { subscriptionId });
    res.json(toSummaryRepresentation(await service.getSubscription(subscriptionId, req.requestId)));
  });

  router.get('/:subscriptionId/representation/details', async (req, res) => {
    const subscriptionId = pathParam(req, 'subscriptionId');
    logger.info(req.requestId, 'Fetching detailed subscription representation', { subscriptionId });
    res.json(toDetailsRepresentation(await service.getSubscription(subscriptionId, req.requestId)));
  });

  router.patch('/:subscriptionId/cancel', async (req, res) => {
    const subscriptionId = pathParam(req, 'subscriptionId');
    logger.info(req.requestId, 'Cancelling subscription', { subscriptionId });
    res.json(await service.cancelSubscription(subscriptionId, req.requestId));
  });

  router.patch('/:subscriptionId/renew', async (req, res) => {
    const subscriptionId = pathParam(req, 'subscriptionId');
    logger.info(req.requestId, 'Renewing subscription', { subscriptionId });
    res.json(await service.renewSubscription(subscriptionId, req.requestId));
  });

  return router;
}
