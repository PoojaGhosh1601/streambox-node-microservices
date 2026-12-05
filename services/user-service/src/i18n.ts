/** Message bundles (messages.properties / _fr / _nl in the Java project). */
export const MESSAGES: Record<string, Record<string, string>> = {
  en: { 'greeting.message': 'Good morning! Have a wonderful day.' },
  fr: { 'greeting.message': 'Bonjour ! Je vous souhaite une excellente journée.' },
  nl: { 'greeting.message': 'Goedemorgen! Ik wens je een fijne dag.' },
};

export const SUPPORTED_LOCALES = Object.keys(MESSAGES);

export function message(locale: string, key: string, fallback: string): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES['en']?.[key] ?? fallback;
}
