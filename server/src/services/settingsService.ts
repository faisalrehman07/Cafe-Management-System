import { db, DbExecutor } from '../db/client.js';

export async function getSetting<T = any>(key: string, executor: DbExecutor = db): Promise<T | null> {
  const res = await executor.query<{ value: T }>('SELECT value FROM business_settings WHERE key = $1', [key]);
  return res.rowCount > 0 ? res.rows[0].value : null;
}

export async function getAllSettings(executor: DbExecutor = db): Promise<Record<string, any>> {
  const res = await executor.query<{ key: string; value: any }>('SELECT key, value FROM business_settings');
  const out: Record<string, any> = {};
  for (const row of res.rows) {
    out[row.key] = row.value;
  }
  return out;
}

export async function upsertSetting(
  key: string,
  value: unknown,
  userId?: string | null,
  executor: DbExecutor = db
): Promise<void> {
  await executor.query(
    `INSERT INTO business_settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, JSON.stringify(value), userId || null]
  );
}
