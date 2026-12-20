import type { NextRequest } from 'next/server';
import { forward } from '@/lib/backend';

/** Releases a hold before it expires (backend DELETE /v1/bookings/:id/hold). */
export async function DELETE(_req: NextRequest, ctx: RouteContext<'/api/bookings/[id]/hold'>) {
  const { id } = await ctx.params;
  return forward(`/bookings/${encodeURIComponent(id)}/hold`, { method: 'DELETE' });
}
