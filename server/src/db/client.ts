import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

export interface DbQueryResult<T extends QueryResultRow = any> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T extends QueryResultRow = any>(sql: string, params?: unknown[]): Promise<DbQueryResult<T>>;
  exec(sql: string): Promise<void>;
}

let pgPool: Pool | null = null;
let pgliteInstance: PGlite | null = null;
let txMutex: Promise<void> = Promise.resolve();

export function getDbMode(): 'postgres' | 'pglite' {
  return env.DATABASE_URL ? 'postgres' : 'pglite';
}

async function getPglite(): Promise<PGlite> {
  if (!pgliteInstance) {
    const dir = env.PGLITE_DATA_DIR;
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    pgliteInstance = new PGlite(dir);
    await pgliteInstance.waitReady;
  }
  return pgliteInstance;
}

function getPool(): Pool {
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000
    });
  }
  return pgPool;
}

function normalizeResult<T extends QueryResultRow>(res: { rows: any[]; affectedRows?: number | null; rowCount?: number | null }): DbQueryResult<T> {
  return {
    rows: res.rows as T[],
    rowCount: res.rows.length > 0 ? res.rows.length : (res.rowCount ?? res.affectedRows ?? 0)
  };
}

export const db: DbExecutor = {
  async query<T extends QueryResultRow = any>(sql: string, params: unknown[] = []): Promise<DbQueryResult<T>> {
    if (env.DATABASE_URL) {
      const res: QueryResult<T> = await getPool().query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    }
    const lite = await getPglite();
    const res = await lite.query<T>(sql, params);
    return normalizeResult<T>(res);
  },
  async exec(sql: string): Promise<void> {
    if (env.DATABASE_URL) {
      await getPool().query(sql);
      return;
    }
    const lite = await getPglite();
    await lite.exec(sql);
  }
};

/**
 * Executes a callback inside a PostgreSQL database transaction.
 * For embedded PGlite (single connection), transactions are serialized with a mutex
 * so concurrent booking/payment requests execute safely without race conditions.
 */
export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  if (env.DATABASE_URL) {
    const client: PoolClient = await getPool().connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const txExec: DbExecutor = {
        async query<R extends QueryResultRow = any>(sql: string, params: unknown[] = []) {
          const res = await client.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
        },
        async exec(sql: string) {
          await client.query(sql);
        }
      };
      const result = await fn(txExec);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  // Serialize PGlite transactions cleanly across concurrent async callers
  let release!: () => void;
  const prev = txMutex;
  txMutex = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;

  const lite = await getPglite();
  try {
    return await lite.transaction(async (tx) => {
      const txExec: DbExecutor = {
        async query<R extends QueryResultRow = any>(sql: string, params: unknown[] = []) {
          const res = await tx.query<R>(sql, params);
          return normalizeResult<R>(res);
        },
        async exec(sql: string) {
          await tx.exec(sql);
        }
      };
      return await fn(txExec);
    });
  } finally {
    release();
  }
}

export async function closeDb(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
}
