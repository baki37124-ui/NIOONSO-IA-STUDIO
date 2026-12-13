import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Database } from 'sql.js';
import { persistDb, runSql } from './db.ts';

export async function sendNotificationEmail(
  db: Database,
  toEmail: string,
  subject: string,
  bodyText: string,
  essential = false
): Promise<{ sent: boolean; mode: 'smtp' | 'outbox' }> {
  const footer = essential
    ? '\n\n—\nNIONSO IA Studio · Un produit de Himara Group'
    : '\n\n—\nNIONSO IA Studio · Un produit de Himara Group\nPour gérer vos préférences e-mail : Paramètres > Notifications (désinscription en un clic).';

  const fullBody = `${bodyText}${footer}`;
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpPort = Number(process.env.SMTP_PORT || '587');
  const fromAddr = process.env.EMAIL_FROM || 'NIONSO IA Studio <no-reply@nionso.ai>';

  let status = 'queued_local_outbox';
  let mode: 'smtp' | 'outbox' = 'outbox';

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: fromAddr,
        to: toEmail,
        subject,
        text: fullBody,
      });
      status = 'sent_smtp';
      mode = 'smtp';
    } catch {
      status = 'smtp_failed_queued';
    }
  }

  runSql(
    db,
    'INSERT INTO email_outbox (id, to_email, subject, body_text, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), toEmail, subject, fullBody, status, new Date().toISOString()]
  );
  persistDb();
  return { sent: mode === 'smtp', mode };
}
