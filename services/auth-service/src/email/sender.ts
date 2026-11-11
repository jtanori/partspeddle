import nodemailer from 'nodemailer';
import { createLogger } from '@partspeddle/logger';

const logger = createLogger('email-sender');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? 'localhost',
  port: Number(process.env.SMTP_PORT ?? 1025),
  secure: false,
  auth: process.env.SMTP_USER
    ? {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      }
    : undefined,
});

export interface EmailInput {
  to: string;
  subject: string;
  body: string;
  html?: string;
}

export async function sendEmail(input: EmailInput) {
  try {
    await transporter.sendMail({
      from: process.env.FROM_EMAIL ?? 'noreply@partspeddle.com',
      to: input.to,
      subject: input.subject,
      text: input.body,
      html: input.html,
    });
    logger.info({ to: input.to, subject: input.subject }, 'Email sent');
  } catch (err) {
    logger.error({ err, to: input.to }, 'Failed to send email');
    throw err;
  }
}
