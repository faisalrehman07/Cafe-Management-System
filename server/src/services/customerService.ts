import { db, DbExecutor } from '../db/client.js';

export function normalizeIndianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (phone.startsWith('+')) return `+${digits}`;
  return digits;
}

export async function findOrCreateCustomer(
  input: { fullName: string; phone: string; email?: string | null; smsConsent?: boolean },
  executor: DbExecutor = db
) {
  const phone = normalizeIndianPhone(input.phone);
  const existing = await executor.query<{
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    sms_consent: boolean;
  }>('SELECT id, full_name, phone, email, sms_consent FROM customers WHERE phone = $1', [phone]);

  if (existing.rowCount > 0) {
    const row = existing.rows[0];
    if (
      (input.fullName && input.fullName !== row.full_name) ||
      (input.email && !row.email)
    ) {
      const updated = await executor.query<{
        id: string;
        full_name: string;
        phone: string;
        email: string | null;
        sms_consent: boolean;
      }>(
        `UPDATE customers
         SET full_name = COALESCE(NULLIF($2, ''), full_name),
             email = COALESCE(email, NULLIF($3, '')),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, full_name, phone, email, sms_consent`,
        [row.id, input.fullName, input.email || '']
      );
      return updated.rows[0];
    }
    return row;
  }

  const inserted = await executor.query<{
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    sms_consent: boolean;
  }>(
    `INSERT INTO customers (full_name, phone, email, sms_consent)
     VALUES ($1, $2, NULLIF($3, ''), $4)
     RETURNING id, full_name, phone, email, sms_consent`,
    [input.fullName.trim(), phone, input.email || '', input.smsConsent ?? true]
  );
  return inserted.rows[0];
}

export async function getCustomerSummary(customerId: string) {
  const cust = await db.query('SELECT * FROM customers WHERE id = $1', [customerId]);
  if (cust.rowCount === 0) return null;

  const [orders, turf, rc, events, spend] = await Promise.all([
    db.query(
      `SELECT o.*, ds.session_code, t.table_number
       FROM orders o
       JOIN dining_sessions ds ON ds.id = o.dining_session_id
       LEFT JOIN tables t ON t.id = ds.table_id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC LIMIT 50`,
      [customerId]
    ),
    db.query(
      `SELECT tb.*, tf.name AS turf_name
       FROM turf_bookings tb
       JOIN turf_fields tf ON tf.id = tb.turf_field_id
       WHERE tb.customer_id = $1
       ORDER BY tb.start_at DESC LIMIT 50`,
      [customerId]
    ),
    db.query(
      `SELECT rb.*, rt.name AS track_name
       FROM rc_bookings rb
       JOIN rc_tracks rt ON rt.id = rb.rc_track_id
       WHERE rb.customer_id = $1
       ORDER BY rb.start_at DESC LIMIT 50`,
      [customerId]
    ),
    db.query(
      `SELECT eb.*, ep.name AS package_name
       FROM event_bookings eb
       LEFT JOIN event_packages ep ON ep.id = eb.package_id
       WHERE eb.customer_id = $1
       ORDER BY eb.start_at DESC LIMIT 50`,
      [customerId]
    ),
    db.query<{ total_spent: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total_spent
       FROM payments WHERE customer_id = $1 AND status = 'captured'`,
      [customerId]
    )
  ]);

  return {
    customer: cust.rows[0],
    totalSpent: Number(spend.rows[0]?.total_spent || 0),
    orders: orders.rows,
    turfBookings: turf.rows,
    rcBookings: rc.rows,
    eventBookings: events.rows
  };
}
