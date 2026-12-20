import type { NextRequest } from 'next/server';
import { forward } from '@/lib/backend';

/** One of the signed-in user's bookings (backend GET /v1/bookings/:id). */
export async function GET(_req: NextRequest, ctx: RouteContext<'/api/bookings/[id]'>) {
  const { id } = await ctx.params;
  return forward(`/bookings/${encodeURIComponent(id)}`, { method: 'GET' });
}
