import type { NextRequest } from 'next/server';
import { getSeatMap } from '@/lib/api';

/** The live seat map, polled by the seat screen. Never cached: seat states change by the second. */
export async function GET(_req: NextRequest, ctx: RouteContext<'/api/shows/[id]/seats'>) {
  const { id } = await ctx.params;
  const map = await getSeatMap(id);
  if (!map) return Response.json({ error: { code: 'NOT_FOUND', message: 'Show not found' } }, { status: 404 });
  return Response.json(map, { headers: { 'cache-control': 'no-store' } });
}
