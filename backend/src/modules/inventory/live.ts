import { redis, createSubscriber } from '../../redis.js';
import type { Redis } from 'ioredis';

export type SeatStatus = 'available' | 'held' | 'booked' | 'blocked';
export interface SeatChange {
  id: number;
  status: SeatStatus;
}

const channel = (showId: string) => `seats:${showId}`;
export const seatMapCacheKey = (showId: string) => `seatmap:${showId}`;

/**
 * Call AFTER the transaction commits. Drops the cached seat map and pushes the delta to every
 * open seat map for this show (across all API instances, via Redis pub/sub).
 * Best effort: if Redis is down the cache TTL and client re-fetches still converge.
 */
export async function publishSeatChanges(showId: string, changes: SeatChange[]): Promise<void> {
  if (changes.length === 0) return;
  try {
    await redis.del(seatMapCacheKey(showId));
    await redis.publish(channel(showId), JSON.stringify({ showId, changes, at: Date.now() }));
  } catch {
    /* non-critical */
  }
}

type Listener = (message: string) => void;

/** One Redis subscriber per process, fanned out in memory to all SSE clients of each show. */
class SeatFeed {
  private sub: Redis | null = null;
  private listeners = new Map<string, Set<Listener>>();

  private ensure(): Redis {
    if (!this.sub) {
      this.sub = createSubscriber();
      this.sub.on('message', (ch: string, msg: string) => {
        const set = this.listeners.get(ch);
        if (set) for (const l of set) l(msg);
      });
    }
    return this.sub;
  }

  async subscribe(showId: string, listener: Listener): Promise<() => void> {
    const ch = channel(showId);
    let set = this.listeners.get(ch);
    if (!set) {
      this.listeners.set(ch, (set = new Set()));
      await this.ensure().subscribe(ch);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(ch);
        void this.sub?.unsubscribe(ch);
      }
    };
  }

  async close(): Promise<void> {
    await this.sub?.quit();
    this.sub = null;
    this.listeners.clear();
  }
}

export const seatFeed = new SeatFeed();
