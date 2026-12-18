import crypto from 'crypto';
import { env } from '../config/env.js';

export interface PaymentGatewayStatus {
  provider: 'razorpay';
  configured: boolean;
  keyIdConfigured: boolean;
  keySecretConfigured: boolean;
  webhookSecretConfigured: boolean;
  keyIdPreview: string | null;
}

export function getPaymentGatewayStatus(): PaymentGatewayStatus {
  return {
    provider: 'razorpay',
    configured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
    keyIdConfigured: Boolean(env.RAZORPAY_KEY_ID),
    keySecretConfigured: Boolean(env.RAZORPAY_KEY_SECRET),
    webhookSecretConfigured: Boolean(env.RAZORPAY_WEBHOOK_SECRET),
    keyIdPreview: env.RAZORPAY_KEY_ID ? `${env.RAZORPAY_KEY_ID.slice(0, 8)}...` : null
  };
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string>;
}) {
  if (!getPaymentGatewayStatus().configured) {
    return {
      configured: false as const,
      error: 'Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.'
    };
  }

  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const resp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      amount: Math.round(params.amountInr * 100),
      currency: 'INR',
      receipt: params.receipt,
      notes: params.notes || {}
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Razorpay order creation failed: ${errText}`);
  }

  const order = await resp.json();
  return {
    configured: true as const,
    keyId: env.RAZORPAY_KEY_ID,
    order
  };
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  if (!env.RAZORPAY_KEY_SECRET) return false;
  const body = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expected = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(body).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(params.razorpaySignature));
}

export function verifyRazorpayWebhookSignature(rawBody: string, signatureHeader: string): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest('hex');
  if (expected.length !== signatureHeader.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
}
