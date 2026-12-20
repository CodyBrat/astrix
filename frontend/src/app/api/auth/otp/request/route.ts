import type { NextRequest } from 'next/server';
import { forward } from '@/lib/backend';

/** Sends a sign-in code to a phone number. Outside production the backend also returns the code. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { phone?: unknown } | null;
  return forward('/auth/otp/request', { method: 'POST', body: { phone: body?.phone } });
}
