import 'server-only';
import { cookies, headers } from 'next/headers';

/**
 * The site's server talks to the Astrix backend for the browser, so the browser only ever calls its
 * own origin and the sign-in token stays in an httpOnly cookie no script can read.
 */

const API = process.env.ASTRIX_API_URL?.trim().replace(/\/$/, '') || null;
export const SESSION_COOKIE = 'astrix_session';
/** The backend's tokens last 12 hours; the cookie matches. */
export const SESSION_MAX_AGE = 12 * 60 * 60;

const offline = () =>
  Response.json(
    { error: { code: 'BOOKING_OFFLINE', message: 'Booking opens when the Astrix backend is live. Seats here are a preview.' } },
    { status: 503 },
  );

/** Forwards one call to the backend, with the signed-in user's token when there is one. */
export async function forward(path: string, init: { method: string; body?: unknown; headers?: Record<string, string> }) {
  if (!API) return offline();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  // the visitor's own address, so per-address limits (sign-in codes) apply per person, not to this server
  const h = await headers();
  const visitor = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || undefined;
  try {
    const res = await fetch(`${API}/v1${path}`, {
      method: init.method,
      headers: {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(visitor ? { 'x-forwarded-for': visitor } : {}),
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    return Response.json(body, { status: res.status });
  } catch {
    return Response.json({ error: { code: 'BACKEND_UNREACHABLE', message: 'Could not reach Astrix. Try again in a moment.' } }, { status: 502 });
  }
}

export const backendConfigured = () => API !== null;
export const backendUrl = () => API;
