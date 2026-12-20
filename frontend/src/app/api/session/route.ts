import { cookies } from 'next/headers';
import { SESSION_COOKIE, backendConfigured, forward } from '@/lib/backend';

/** Whether this browser is signed in (and whether booking is available at all). */
export async function GET() {
  if (!backendConfigured()) return Response.json({ booking: false, signedIn: false });
  if (!(await cookies()).get(SESSION_COOKIE)) return Response.json({ booking: true, signedIn: false });
  const me = await forward('/me', { method: 'GET' });
  if (!me.ok) {
    (await cookies()).delete(SESSION_COOKIE); // expired or revoked token
    return Response.json({ booking: true, signedIn: false });
  }
  const user = (await me.json()) as { name: string | null; phone: string };
  return Response.json({ booking: true, signedIn: true, user: { name: user.name, phone: user.phone } });
}

/** Signs this browser out. */
export async function DELETE() {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ signedIn: false });
}
