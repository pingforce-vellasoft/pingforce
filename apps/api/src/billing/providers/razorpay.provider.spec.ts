import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { RazorpayProvider } from './razorpay.provider';

const body = Buffer.from(
  JSON.stringify({ event: 'subscription.charged', created_at: 1 }),
);
const provider = (secret?: string) =>
  new RazorpayProvider({
    get: (key: string) =>
      key === 'RAZORPAY_WEBHOOK_SECRET' ? secret : undefined,
  } as unknown as ConfigService);
const sign = (secret: string) =>
  createHmac('sha256', secret).update(body).digest('hex');

describe('RazorpayProvider.verifyWebhook', () => {
  it('accepts a payment notice signed with the shared secret', () => {
    expect(provider('s1').verifyWebhook(body, sign('s1')).eventType).toBe(
      'subscription.charged',
    );
  });

  it.each([
    ['a short signature', 'bad'],
    ['one signed with another secret', sign('s2')],
    ['64 characters that are more bytes', 'é'.repeat(64)],
  ])('refuses %s as a bad request', (_name, signature) => {
    expect(() => provider('s1').verifyWebhook(body, signature)).toThrow(
      BadRequestException,
    );
  });

  it('refuses everything while no secret is set', () => {
    expect(() => provider().verifyWebhook(body, sign(''))).toThrow(
      BadRequestException,
    );
  });
});
