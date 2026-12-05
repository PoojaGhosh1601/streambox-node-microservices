import { Router } from 'express';
import { message, SUPPORTED_LOCALES } from '../i18n';

/** Internationalised greeting selected by the Accept-Language header (en, fr, nl). */
export function greetingRouter(): Router {
  const router = Router();
  router.get('/hello-world-internationalized', (req, res) => {
    const locale = req.acceptsLanguages(...SUPPORTED_LOCALES) || 'en';
    res.type('text/plain; charset=utf-8').send(message(locale, 'greeting.message', 'Welcome!'));
  });
  return router;
}
