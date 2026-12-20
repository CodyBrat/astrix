import type { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, SESSION_MAX_AGE, forward } from '@/lib/backend';

/**
 * Checks the code and signs the browser in: the backend's token goes into an httpOnly cookie and is
 * never returned to the page.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { phone?: unknown; code?: unknown; remember?: unknown } | null;
  const res = await forward('/auth/otp/verify', { method: 'POST', body: { phone: body?.phone, code: body?.code } });
  if (!res.ok) return res;
  const data = (await res.json()) as { token: string; user: { id: string; name: string | null; phone: string } };
  (await cookies()).set(SESSION_COOKIE, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    // "Keep me signed in" unticked: a session cookie, gone when the browser closes (the token itself
    // still expires after 12 hours either way)
    ...(body?.remember === false ? {} : { maxAge: SESSION_MAX_AGE }),
  });
  return Response.json({ signedIn: true, user: { name: data.user.name, phone: data.user.phone } });
}
