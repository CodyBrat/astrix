import 'server-only';
import { cacheLife } from 'next/cache';

/**
 * "Now" for server-rendered pages. Cache Components treats a bare `new Date()` during prerender
 * as dynamic, so the current time is read inside a short-lived cache: labels like "Today" stay
 * correct to within a few minutes, which is as fresh as the show data beside them.
 */
export async function serverNow(): Promise<Date> {
  'use cache';
  cacheLife('minutes');
  return new Date();
}
