import { db } from '../db/client.js';
import { env } from '../config/env.js';

export interface SmsConfigStatus {
  provider: 'msg91';
  configured: boolean;
  senderIdConfigured: boolean;
  authKeyConfigured: boolean;
  route: string;
}

export function getSmsConfigStatus(): SmsConfigStatus {
  return {
    provider: 'msg91',
    configured: Boolean(env.MSG91_AUTH_KEY && env.MSG91_SENDER_ID),
    senderIdConfigured: Boolean(env.MSG91_SENDER_ID),
    authKeyConfigured: Boolean(env.MSG91_AUTH_KEY),
    route: env.MSG91_ROUTE
  };
}

function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => String(vars[key] ?? ''));
}

export async function queueAndSendNotification(params: {
  customerId?: string | null;
  recipientPhone?: string | null;
  eventKey: string;
  variables: Record<string, string | number>;
  referenceType?: string;
  referenceId?: string;
}) {
  const tplRes = await db.query<{
    content: string;
    dlt_template_id: string | null;
    is_enabled: boolean;
  }>('SELECT content, dlt_template_id, is_enabled FROM sms_templates WHERE event_key = $1', [params.eventKey]);

  const template = tplRes.rows[0];
  if (!template || !template.is_enabled) {
    return null;
  }

  let consent = true;
  if (params.customerId) {
    const custRes = await db.query<{ sms_consent: boolean }>('SELECT sms_consent FROM customers WHERE id = $1', [
      params.customerId
    ]);
    if (custRes.rowCount > 0) {
      consent = custRes.rows[0].sms_consent;
    }
  }

  const messageBody = renderTemplate(template.content, params.variables);
  const statusConfig = getSmsConfigStatus();

  let initialStatus: string = 'pending';
  let lastError: string | null = null;
  if (!params.recipientPhone) {
    initialStatus = 'failed';
    lastError = 'No recipient mobile number provided';
  } else if (!consent) {
    initialStatus = 'skipped_no_consent';
    lastError = 'Customer has opted out of SMS notifications';
  } else if (!statusConfig.configured) {
    initialStatus = 'unconfigured';
    lastError = 'MSG91 credentials (MSG91_AUTH_KEY / MSG91_SENDER_ID) are not configured on the server.';
  } else if (!template.dlt_template_id) {
    initialStatus = 'failed';
    lastError = 'DLT Template ID is required for Indian SMS delivery via MSG91.';
  }

  const notifRes = await db.query<{ id: string }>(
    `INSERT INTO notifications (
      customer_id, recipient_phone, channel, event_key, message_body,
      status, provider, last_error, reference_type, reference_id
    ) VALUES ($1, $2, 'sms', $3, $4, $5, 'msg91', $6, $7, $8)
    RETURNING id`,
    [
      params.customerId || null,
      params.recipientPhone || null,
      params.eventKey,
      messageBody,
      initialStatus,
      lastError,
      params.referenceType || null,
      params.referenceId || null
    ]
  );

  const notificationId = notifRes.rows[0].id;

  if (initialStatus === 'pending' && params.recipientPhone && template.dlt_template_id) {
    await attemptMsg91Dispatch(notificationId, params.recipientPhone, messageBody, template.dlt_template_id, 1);
  } else {
    await db.query(
      `INSERT INTO notification_logs (notification_id, attempt_number, status, error_message)
       VALUES ($1, 1, $2, $3)`,
      [notificationId, initialStatus, lastError]
    );
  }

  return notificationId;
}

export async function attemptMsg91Dispatch(
  notificationId: string,
  phone: string,
  messageBody: string,
  dltTemplateId: string,
  attemptNumber: number
) {
  if (!getSmsConfigStatus().configured) {
    await db.query(
      `UPDATE notifications SET status = 'unconfigured', last_error = 'MSG91 not configured', updated_at = NOW() WHERE id = $1`,
      [notificationId]
    );
    await db.query(
      `INSERT INTO notification_logs (notification_id, attempt_number, status, error_message)
       VALUES ($1, $2, 'unconfigured', 'MSG91 credentials missing')`,
      [notificationId, attemptNumber]
    );
    return { status: 'unconfigured' };
  }

  try {
    const mobile = phone.replace(/\D/g, '');
    const resp = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: env.MSG91_AUTH_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        template_id: dltTemplateId,
        sender: env.MSG91_SENDER_ID,
        short_url: '0',
        mobiles: mobile,
        message: messageBody
      })
    });
    const data = (await resp.json().catch(() => ({}))) as { type?: string; message?: string; request_id?: string };
    const accepted = resp.ok && data.type === 'success';
    const nextStatus = accepted ? 'submitted' : 'failed';
    await db.query(
      `UPDATE notifications
       SET status = $2, provider_message_id = $3, retry_count = $4,
           last_error = $5, updated_at = NOW()
       WHERE id = $1`,
      [
        notificationId,
        nextStatus,
        data.request_id || null,
        attemptNumber - 1,
        accepted ? null : data.message || `HTTP ${resp.status}`
      ]
    );
    await db.query(
      `INSERT INTO notification_logs (notification_id, attempt_number, status, provider_response, error_message)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [notificationId, attemptNumber, nextStatus, JSON.stringify(data), accepted ? null : data.message || null]
    );
    return { status: nextStatus, providerResponse: data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error sending SMS';
    await db.query(
      `UPDATE notifications SET status = 'failed', retry_count = $2, last_error = $3, updated_at = NOW() WHERE id = $1`,
      [notificationId, attemptNumber - 1, msg]
    );
    await db.query(
      `INSERT INTO notification_logs (notification_id, attempt_number, status, error_message)
       VALUES ($1, $2, 'failed', $3)`,
      [notificationId, attemptNumber, msg]
    );
    return { status: 'failed', error: msg };
  }
}
