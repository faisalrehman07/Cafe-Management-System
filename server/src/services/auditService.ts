import { db, DbExecutor } from '../db/client.js';

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  metadata?: unknown;
  ipAddress?: string | null;
}

export async function recordAuditLog(entry: AuditEntryInput, executor: DbExecutor = db): Promise<void> {
  await executor.query(
    `INSERT INTO audit_logs (
      actor_user_id, actor_email, action, entity_type, entity_id,
      before_data, after_data, metadata, ip_address
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9)`,
    [
      entry.actorUserId || null,
      entry.actorEmail || null,
      entry.action,
      entry.entityType,
      entry.entityId || null,
      entry.beforeData !== undefined ? JSON.stringify(entry.beforeData) : null,
      entry.afterData !== undefined ? JSON.stringify(entry.afterData) : null,
      entry.metadata !== undefined ? JSON.stringify(entry.metadata) : null,
      entry.ipAddress || null
    ]
  );
}
