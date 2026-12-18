import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const devFallbackJwt = crypto.createHash('sha256').update('tor-dev-jwt-local-fallback').digest('hex');
const devFallbackQr = crypto.createHash('sha256').update('tor-dev-qr-local-fallback').digest('hex');

export const env = {
  PORT: Number(process.env.PORT || 4000),
  NODE_ENV: process.env.NODE_ENV || 'development',
  APP_TIMEZONE: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  APP_CURRENCY: process.env.APP_CURRENCY || 'INR',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  DATABASE_URL: (process.env.DATABASE_URL || '').trim(),
  PGLITE_DATA_DIR: path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR || './data/pgdata'),
  JWT_SECRET: process.env.JWT_SECRET || devFallbackJwt,
  QR_TOKEN_SECRET: process.env.QR_TOKEN_SECRET || devFallbackQr,
  SEED_OWNER_EMAIL: process.env.SEED_OWNER_EMAIL || 'owner@tasteofrebellions.in',
  SEED_OWNER_PASSWORD: process.env.SEED_OWNER_PASSWORD || 'Rebellion@2026',
  MSG91_AUTH_KEY: (process.env.MSG91_AUTH_KEY || '').trim(),
  MSG91_SENDER_ID: (process.env.MSG91_SENDER_ID || '').trim(),
  MSG91_ROUTE: (process.env.MSG91_ROUTE || '4').trim(),
  RAZORPAY_KEY_ID: (process.env.RAZORPAY_KEY_ID || '').trim(),
  RAZORPAY_KEY_SECRET: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
  RAZORPAY_WEBHOOK_SECRET: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
  UPLOADS_DIR: path.resolve(process.cwd(), 'uploads')
};
