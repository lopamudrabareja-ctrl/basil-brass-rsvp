// Sends email through Gmail SMTP. If no credentials are set, runs in "dry run" mode (logs only).
import nodemailer from 'nodemailer';

let transporter = null;
export const mailConfigured = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

function getTransporter() {
  if (!mailConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: true,
      pool: true,
      maxConnections: 5,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
    });
  }
  return transporter;
}

// Returns { ok, error? } and never throws.
export async function sendEmail({ to, subject, text }) {
  const t = getTransporter();
  if (!t) return { ok: true, dryRun: true };
  try {
    const info = await t.sendMail({
      from: `"Basil & Brass Events" <${process.env.GMAIL_USER}>`,
      to,
      subject,
      text,
    });
    return { ok: true, messageId: info?.messageId };
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 300) };
  }
}
