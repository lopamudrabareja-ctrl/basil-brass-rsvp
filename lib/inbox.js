// Reads guest replies from the Gmail inbox over IMAP.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { mailConfigured } from './mailer.js';

// Strip quoted history ("On ... wrote:", "> ...") so the AI only sees the new reply.
export function cleanReply(text) {
  if (!text) return '';
  const lines = String(text).replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const l = line.trim();
    // Gmail wraps "On <date>, <name> <email> wrote:" across up to 3 lines.
    if (/^On\s/i.test(l)) {
      const w = (n) => lines.slice(i, i + n).map((x) => x.trim()).join(' ');
      if ([1, 2, 3].some((n) => /wrote:?\s*$/i.test(w(n)))) break;
    }
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(l)) break;
    if (/^From:\s/i.test(l) && out.length) break;
    if (/^_{5,}$/.test(l)) break;
    if (l.startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 2000);
}

// Calls handler(msg) for each unread message, then marks it read. handler gets
// { from, subject, text, date }. Max `limit` messages per call. Never throws.
export async function processInbox(handler, limit = 40, budgetMs = 30000) {
  const stopAt = Date.now() + budgetMs;
  if (!mailConfigured) return { ok: true, skipped: 'mail not configured', count: 0 };
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
    logger: false,
  });
  let count = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = (await client.search({ seen: false }, { uid: true })) || [];
      for (const uid of uids.slice(0, limit)) {
        if (Date.now() > stopAt) break; // leave the rest unread for the next tick
        try {
          const msg = await client.fetchOne(uid, { source: true }, { uid: true });
          const parsed = await simpleParser(msg.source);
          const from = (parsed.from?.value?.[0]?.address || '').toLowerCase();
          const text = parsed.text || (parsed.html ? String(parsed.html).replace(/<[^>]+>/g, ' ') : '');
          const refs = [parsed.inReplyTo, ...(Array.isArray(parsed.references) ? parsed.references : [parsed.references])].filter(Boolean);
          await handler({ from, subject: parsed.subject || '', text: cleanReply(text), date: parsed.date ? parsed.date.getTime() : Date.now(), refs });
          count++;
        } catch (e) {
          console.error('inbox message error', e);
        }
        await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true }).catch(() => {});
      }
    } finally {
      lock.release();
    }
    await client.logout();
    return { ok: true, count };
  } catch (e) {
    try { await client.logout(); } catch {}
    return { ok: false, error: String(e?.message || e), count };
  }
}
