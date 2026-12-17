import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../../config.js';

/** What every gateway adapter (Razorpay, Stripe, PhonePe, ...) must provide. */
export interface PaymentProvider {
  readonly name: string;
  createOrder(input: { bookingId: string; amountPaise: number; currency: string }): Promise<{
    providerRef: string;
    /** Data the client needs to open the gateway's checkout. */
    clientPayload: Record<string, unknown>;
  }>;
  refund(input: { providerRef: string; amountPaise: number }): Promise<{ ok: boolean }>;
  verifyWebhook(rawBody: string, signature: string | undefined): boolean;
}

/** Normalised webhook event, whatever the provider's own format. */
export interface PaymentEvent {
  eventId: string;
  type: 'payment.succeeded' | 'payment.failed';
  providerRef: string;
  amountPaise: number;
  reason?: string;
}

export function hmacHex(body: string): string {
  return createHmac('sha256', config.PAYMENT_WEBHOOK_SECRET).update(body).digest('hex');
}

/** In-process stand-in for a real gateway, used in development and tests. */
export const mockProvider: PaymentProvider & { refunds: Array<{ providerRef: string; amountPaise: number }> } = {
  name: 'mock',
  refunds: [],
  async createOrder({ amountPaise, currency }) {
    const providerRef = `mock_${randomBytes(9).toString('base64url')}`;
    return { providerRef, clientPayload: { providerRef, amountPaise, currency, simulate: `/payments/mock/${providerRef}/complete` } };
  },
  async refund(input) {
    this.refunds.push(input);
    return { ok: true };
  },
  verifyWebhook(rawBody, signature) {
    if (!signature) return false;
    const expected = Buffer.from(hmacHex(rawBody));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  },
};

const providers: Record<string, PaymentProvider> = { mock: mockProvider };

export function getProvider(name: string): PaymentProvider | undefined {
  return providers[name];
}
export const defaultProvider = mockProvider;
