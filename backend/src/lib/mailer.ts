import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

export async function sendMail(to: string, subject: string, text: string): Promise<{ delivered: boolean; mode: string }> {
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT || 587,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    await transport.sendMail({ from: env.EMAIL_FROM || env.SMTP_USER, to, subject, text });
    return { delivered: true, mode: 'smtp' };
  }
  logger.warn('email_not_configured', { to, subject, text });
  return { delivered: false, mode: 'log_only' };
}
