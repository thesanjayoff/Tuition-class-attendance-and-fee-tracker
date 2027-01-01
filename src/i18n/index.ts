import { en } from './en';
import { ta } from './ta';
import type { Locale } from '../types/domain';

export type { TranslationDict } from './en';

export function getTranslations(locale: Locale) {
  return locale === 'ta' ? ta : en;
}
