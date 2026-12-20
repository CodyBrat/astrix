import type { NextRequest } from 'next/server';
import { forward } from '@/lib/backend';

/** Holds the chosen seats for the signed-in user (backend POST /v1/shows/:id/holds). */
export async function POST(req: NextRequest, ctx: RouteContext<'/api/shows/[id]/holds'>) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { seatIds?: unknown } | null;
  const key = req.headers.get('idempotency-key');
  return forward(`/shows/${encodeURIComponent(id)}/holds`, {
    method: 'POST',
    body: { seatIds: body?.seatIds },
    headers: key ? { 'idempotency-key': key } : {},
  });
}
